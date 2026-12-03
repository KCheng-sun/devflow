# devflow v2 服务端实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现设计文档的 v2 服务端——Go 单二进制 API：注册登录、项目/成员/角色、邀请链接、按项目隔离的状态与任务、事件日志、提醒接口。

**Architecture:** 服务端在**独立仓库同级目录 `D:/work/my-projects/devflow-server/`**（独立 git + go.mod，与客户端零耦合，唯一交点是 tygo 生成的 `../devflow/src/shared/api-types.ts`）。分层：`internal/store`（SQLite 持久化，modernc 纯 Go 驱动）→ `internal/server`（chi 路由 + 权限中间件 + JSON 处理器）→ `cmd/devflow`（main）。测试两层：store 层临时库直测，HTTP 层 `httptest` 全流程测。

**Tech Stack:** Go ≥1.27、chi、modernc.org/sqlite、golang.org/x/crypto（scrypt）、tygo（类型生成）、net/smtp。

**Spec:** `docs/superpowers/specs/2026-12-02-devflow-v2-team-design.md`（注意：spec 在 devflow 仓库内，相对本仓库路径为 `../devflow/docs/...`）

**执行方式（用户指定）：** Native 内联执行；**全部任务实现完成后再统一跑测试**（各任务的 RED→GREEN 步骤集中到收尾阶段统一执行、修复、提交；过程中仅做编译检查保证可连续构建）

## Global Constraints

- **隔离（硬约束）**：服务端在独立仓库 `D:/work/my-projects/devflow-server/`（module `devflow/server`）；不 import 客户端任何代码，客户端 tsconfig/vite/forge 不感知 server；devflow 仓库除生成文件 api-types.ts 外无任何改动
- tygo 生成目标：`../devflow/src/shared/api-types.ts`（新文件，GENERATED 头；**不覆盖** v1 的 `src/shared/types.ts`）
- 角色：`owner` / `admin` / `member`（members.role 文本列）
- 密码：scrypt N=16384, r=8, p=1，随机 16 字节盐，存 `scrypt$N$r$p$salthex$hashhex`
- 会话：32 字节 `crypto/rand` token，库存 SHA-256 hex，30 天过期；`Authorization: Bearer <token>`
- 邮箱验证码：32 字节，24 小时，一次性（used_at 置位）
- 邀请 token：32 字节，7 天，一次性；格式 `https://<host>/join/<token>`
- 限流：每 IP 每分钟 5 次，作用于注册/登录/重发/验证码消费，超出 429（内存实现）
- 任务必填 assignee；成员建卡自动指派自己；`scope=all` 仅 owner/admin，member 强制降为 `mine`
- `allowed_next` JSON 文本列存 `int64[]`；时间一律 ISO8601 字符串；错误响应统一 `{"code":"机器码","message":"中文文案"}`
- 默认状态 seed（新项目自动播种，同 v1）：待办(1)→进行中(2)→待验证(3)→完成(4, is_done, 可回退进行中)
- `reminder_lead_minutes` 默认 1440，按 user 存
- DB 文件路径与端口走环境变量：`DB_PATH`（默认 `./devflow-server.db`）、`PORT`（默认 8080）、`SMTP_HOST/PORT/USER/PASS/FROM`
- 测试：`cd D:/work/my-projects/devflow-server && go test ./...`；命令别名 `go vet ./...` 零告警
- 提交信息英文 conventional commits；代码标识符英文，注释与错误文案可中文

## Review Focus

1. 未验证邮箱登录 → 403 `email_unverified`（Task 6 测试）
2. 邀请 token 复用或过期 → 410（Task 9 测试）
3. member 请求 `scope=all` → 服务端强制降为 `mine`，不报错（Task 11 测试）
4. move 目标状态不在 `allowed_next` 或已删除 → 400（Task 11 测试）
5. `due_at` 修改后该任务 reminders 行未清零 → 会重复提醒（Task 11 测试）
6. admin 任免 admin / 移除 owner → 403（Task 8 测试）

---

### Task 1: Go 模块脚手架 + /api/health

**Files:**

- Create: `D:/work/my-projects/devflow-server/`（git init + go.mod）、`cmd/devflow/main.go`、`internal/server/server.go`

**Interfaces:**

- Produces: `server.New(cfg server.Config) *chi.Mux`；`Config{Store *store.Store, Mailer mail.Mailer, BaseURL string}`（本任务 Store/Mailer 传 nil 也可编译——见 Task 6 起接入）
- Produces: `GET /api/health` → `200 {"status":"ok"}`

- [ ] **Step 1: 初始化独立仓库**。`cd D:/work/my-projects && mkdir devflow-server && cd devflow-server && git init && go mod init devflow/server && go get github.com/go-chi/chi/v5`
- [ ] **Step 2: 冒烟测试**（先写）。`internal/server/server_test.go`：

```go
func TestHealth(t *testing.T) {
    r := New(Config{})
    req := httptest.NewRequest("GET", "/api/health", nil)
    w := httptest.NewRecorder()
    r.ServeHTTP(w, req)
    assert w.Code == 200 && strings.Contains(w.Body.String(), `"ok"`)
}
```

- [ ] **Step 3: 跑测试确认失败**（`go test ./...`：未定义 New）
- [ ] **Step 4: 实现**。main.go 读 env（PORT/DB_PATH），signal 处理优雅退出；server.go 组 chi 路由挂 /api/health
- [ ] **Step 5: `go test ./...` PASS；`go run ./cmd/devflow` 起服务 curl /api/health 返回 ok；devflow 仓库 `npx tsc --noEmit` 仍 PASS（证明隔离）**
- [ ] **Step 6: Commit**（devflow-server 仓库内）`feat: go module scaffold + health endpoint`

### Task 2: store 骨架 + 全量 schema

**Files:**

- Create: `internal/store/db.go`、`internal/store/schema.sql`、`internal/store/store_test.go`

**Interfaces:**

- Produces: `store.Open(path string) (*Store, error)`——exec 内嵌 schema.sql（全部 11 张表：users/sessions/verify_codes/projects/members/invites/statuses/tasks/reminders/task_events/user_settings，列定义照抄设计文档「数据模型」节），`PRAGMA foreign_keys=ON`、`busy_timeout=5000`
- Produces: `Store.Close()`；后续任务按域文件挂方法

- [ ] **Step 1: 失败测试**：Open 后查 `sqlite_master` 断言 11 张表存在；重复 Open 同一路径幂等；开外键后插入 `tasks.status_id=99999` 报错
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现** schema.sql 照抄设计文档；db.go 用 `embed` 引入；`db.SetMaxOpenConns(1)`（SQLite 写串行化，modernc 下避免 database is locked）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: store open + schema`

### Task 3: API 契约类型 + tygo 生成

**Files:**

- Create: `internal/types/types.go`、`tygo.conf`（devflow-server 仓库根）、`../devflow/src/shared/api-types.ts`（生成产物，提交在 devflow 仓库）
- Test: devflow 仓库 `npx tsc --noEmit`（生成文件可编译即通过）

**Interfaces:**

- Produces（json tag 即 API 字段名，Task 5-12 的请求/响应全用这些）：

```go
type User struct{ ID int64 `json:"id"`; Username string `json:"username"`; Email string `json:"email"`; EmailVerified bool `json:"email_verified"` }
type Project struct{ ID int64 `json:"id"`; Name string `json:"name"`; Role string `json:"role"`; CreatedAt string `json:"created_at"` }
type Member struct{ UserID int64 `json:"user_id"`; Username string `json:"username"`; Role string `json:"role"`; JoinedAt string `json:"joined_at"` }
type Status struct{ ID int64 `json:"id"`; Name string `json:"name"`; Position int64 `json:"position"`; Color *string `json:"color"`; IsDone bool `json:"is_done"`; ProgressEnabled bool `json:"progress_enabled"`; AllowedNext []int64 `json:"allowed_next"` }
type StatusInput struct{ Key string `json:"key"`; ID *int64 `json:"id"`; Name string `json:"name"`; Color *string `json:"color"`; IsDone bool `json:"is_done"`; ProgressEnabled bool `json:"progress_enabled"`; AllowedNext []string `json:"allowed_next"` }
type Task struct{ ID int64 `json:"id"`; ProjectID int64 `json:"project_id"`; StatusID int64 `json:"status_id"`; AssigneeID int64 `json:"assignee_id"`; AssigneeUsername string `json:"assignee_username"`; CreatedBy int64 `json:"created_by"`; Title string `json:"title"`; Description string `json:"description"`; Position int64 `json:"position"`; Progress int64 `json:"progress"`; ArchivedAt *string `json:"archived_at"`; StartAt *string `json:"start_at"`; DueAt *string `json:"due_at"`; CreatedAt string `json:"created_at"`; UpdatedAt string `json:"updated_at"`; CompletedAt *string `json:"completed_at"` }
type TaskCreate struct{ Title string `json:"title"`; Description string `json:"description"`; StatusID int64 `json:"status_id"`; AssigneeID int64 `json:"assignee_id"`; StartAt *string `json:"start_at"`; DueAt *string `json:"due_at"` }
type TaskPatch struct{ Title *string `json:"title"`; Description *string `json:"description"`; AssigneeID *int64 `json:"assignee_id"`; StartAt *string `json:"start_at"`; DueAt *string `json:"due_at"` }
type TaskMove struct{ StatusID int64 `json:"status_id"`; ColumnIDs []int64 `json:"column_ids"` }
type MyTask struct{ Task Task `json:"task"`; RemindedUpcoming bool `json:"reminded_upcoming"`; RemindedDue bool `json:"reminded_due"` }
type TaskEvent struct{ ID int64 `json:"id"`; ProjectID int64 `json:"project_id"`; TaskID int64 `json:"task_id"`; ActorID int64 `json:"actor_id"`; ActorUsername string `json:"actor_username"`; TaskTitle string `json:"task_title"`; Type string `json:"type"`; Detail string `json:"detail"`; CreatedAt string `json:"created_at"` }
type Invite struct{ URL string `json:"url"`; ExpiresAt string `json:"expires_at"` }
type ErrorBody struct{ Code string `json:"code"`; Message string `json:"message"` }
```

- [ ] **Step 1: `go get github.com/gzuidhof/tygo`（版本钉进 go.mod）**；写 tygo.conf（package types → 输出 `../devflow/src/shared/api-types.ts`，头部注释 `// GENERATED by tygo — DO NOT EDIT`）
- [ ] **Step 2: types.go 按上述原文写**；`//go:generate go run github.com/gzuidhof/tygo`（在 types 包）
- [ ] **Step 3: `go generate ./internal/types` 产出 api-types.ts；devflow 仓库 `npx tsc --noEmit` PASS（新文件未被引用，仅验证可编译）；`src/shared/types.ts` 无改动（`git -C ../devflow status` 确认）**
- [ ] **Step 4: Commit** devflow-server：`feat: api contract types + tygo generation`；devflow 仓库单独提交 api-types.ts

### Task 4: 密码与令牌（纯函数）

**Files:**

- Create: `internal/auth/password.go`、`internal/auth/token.go`、`internal/auth/auth_test.go`

**Interfaces:**

- Produces: `auth.HashPassword(pw string) (string, error)`、`auth.VerifyPassword(hash, pw string) bool`、`auth.NewToken() (token, sha string)`（token=64 hex，sha=sha256 hex）

- [ ] **Step 1: 失败测试**：Hash→Verify 往返 true；错误密码 false；两次 Hash 同密码盐不同；NewToken 两次不等长 64 hex
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**（scrypt 参数照 Global Constraints；hash 格式 `scrypt$N$r$p$salt$hash`）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: scrypt password + session token`

### Task 5: store 用户/会话/验证码

**Files:**

- Create: `internal/store/users.go`、`internal/store/sessions.go`、`internal/store/verify.go`（方法测试并入各文件 \_test.go）

**Interfaces:**

- Produces:
  - `CreateUser(username, email, passwordHash string) (int64, error)`（唯一冲突返 `ErrDuplicate`）
  - `UserByEmailOrAccount(account string) (*UserRow, error)`、`UserByID(id int64) (*UserRow, error)`、`SetEmailVerified(userID int64)`
  - `CreateSession(userID int64) (token string, err)`、`SessionUser(tokenSha string) (*UserRow, error)`（过期/不存在返 nil, nil）、`RevokeSession(tokenSha string)`
  - `CreateVerifyCode(userID int64) (code string, err)`、`ConsumeVerifyCode(code string) (userID int64, err)`（过期或已用返 ErrNotFound）
- `UserRow` 含 ID/Username/Email/EmailVerified/PasswordHash（内部行，不进 types.go）

- [ ] **Step 1: 失败测试**：建用户→按账号查回；重名/重邮箱 ErrDuplicate；会话往返、过期（插入已过期行）查不到、吊销后查不到；验证码消费成功置 used_at、二次消费 ErrNotFound、过期 ErrNotFound
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**（时间 ISO8601 `time.Now().Format(time.RFC3339)`）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: users/sessions/verify-codes store`

### Task 6: 注册/登录/登出/me + 鉴权中间件 + 限流

**Files:**

- Create: `internal/server/auth_handlers.go`、`internal/server/middleware.go`、`internal/server/ratelimit.go`、`internal/mail/mailer.go`（`Mailer` 接口 + `SMTPMailer`）
- Test: `internal/server/auth_handlers_test.go`（httptest 全流程）

**Interfaces:**

- Consumes: Task 3 types、Task 4 auth 函数、Task 5 store 方法、Task 2 `store.Open`
- Produces:
  - `POST /api/auth/register` {username, email, password, invite_token?} → 201 `{user}`（**不返回 token**，验证前拿不到会话）；发验证邮件；带 invite_token 则同时入项目（member）
  - `POST /api/auth/login` {account, password} → 200 `{token, user}`；未验证邮箱 → 403 `email_unverified`；错密码 → 401
  - `POST /api/auth/logout` → 204（吊销 token）
  - `GET /api/me` → 200 User
  - 中间件 `RequireAuth`：无/坏 token → 401；`ctx` 注入 `*UserRow`
  - 限流中间件：`/api/auth/*`、resend、verify POST 共享，每 IP 5 次/分钟 → 429 `rate_limited`
- `Mailer` 接口：`SendVerification(email, link string) error`；测试用 `FakeMailer`（记录调用）

- [ ] **Step 1: 失败测试**（httptest + t.TempDir 真库 + FakeMailer）：注册成功回 201 与用户信息、无 token 字段、邮件已发出；重名 409；登录未验证 403 email_unverified；手动 SetEmailVerified 后登录 200；错密码 401；连续 6 次注册触发 429；logout 后原 token 调 /api/me 401；无 token /api/me 401
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：用户名 3-32 位 `[A-Za-z0-9_]`、密码 ≥8、email 含 `@`；invite_token 有效则入 members（member 角色）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: auth endpoints + rate limiting`

### Task 7: 邮件发送 + 验证落地页 + 重发

**Files:**

- Create: `internal/mail/smtp.go`、`internal/server/landing.go`
- Test: `internal/server/landing_test.go`

**Interfaces:**

- Consumes: Task 5 CreateVerifyCode/ConsumeVerifyCode、Task 6 Mailer
- Produces: `GET /verify/:code` → HTML 页（成功「验证成功，请回客户端登录」/ 失败「链接已失效」）；`POST /api/auth/resend`（登录态，重发验证邮件）→ 204；`SMTPMailer`（env 配置，StartTLS）

- [ ] **Step 1: 失败测试**：FakeMailer 收到 link 后 `GET /verify/<code>` 200 且页面含「验证成功」；再 GET 一次（已消费）含「失效」；未知 code 含「失效」；resend 触发新邮件
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**（HTML 内嵌 Go 常量模板，无模板引擎）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: email verification flow`

### Task 8: 项目 + 成员 + 角色权限

**Files:**

- Create: `internal/store/projects.go`、`internal/store/members.go`、`internal/server/project_handlers.go`
- Test: 对应 `_test.go`（store 层 + HTTP 层权限矩阵）

**Interfaces:**

- Consumes: RequireAuth
- Produces:
  - `POST /api/projects` {name} → 201 Project（创建人 role=owner；**播种 4 个默认状态**）
  - `GET /api/projects` → Project[]（我参与的 + 我的角色）
  - `PATCH /api/projects/:id`（owner 改名）、`DELETE /api/projects/:id`（owner，连带删 members/statuses/tasks/events/reminders——事务）
  - `GET /api/projects/:id/members` → Member[]
  - `PUT /api/projects/:id/members/:uid` {role}（仅 owner；admin 任免 admin → 403；不能动 owner）
  - `DELETE /api/projects/:id/members/:uid`（admin 仅能移 member；owner 除自己外全能移）
  - 中间件 `RequireProjectRole(minRole)`：member<admin<owner 比较；非成员 → 404（不暴露项目存在性）
- store：`CreateProject(ownerID, name)`、`ListMyProjects(userID)`、`RenameProject`、`DeleteProject`、`ListMembers(projectID)`、`SetMemberRole`、`RemoveMember`、`MemberRole(projectID, userID) (role string, ok bool)`

- [ ] **Step 1: 失败测试**：建项目→owner 角色正确→默认状态 4 条；成员（用第二个注册用户）PATCH 改名 403；admin PUT 任 admin 403；owner PUT 成 admin 后该 admin 可 PATCH 改名；admin DELETE member-role 成员成功、DELETE owner 403、DELETE 自己 403；非成员 GET members 404
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: projects, members, role permissions`

### Task 9: 邀请链接

**Files:**

- Create: `internal/store/invites.go`、`internal/server/invite_handlers.go`
- Test: 对应 `_test.go`

**Interfaces:**

- Consumes: Task 8 RequireProjectRole("admin")、Task 6 注册流程
- Produces:
  - `POST /api/projects/:id/invites`（owner/admin）→ 201 Invite{URL, ExpiresAt}（URL=`<BaseURL>/join/<token>`）
  - `GET /join/:token` → HTML 落地页（项目名 + 「注册并加入」表单提示 + 已注册用户「复制此链接到客户端加入」）
  - `POST /api/join/:token`（登录态）→ 204 入项目（member）；失效/已用 → 410 `invite_invalid`
  - store：`CreateInvite(projectID, createdBy) (token, err)`、`InviteProject(token) (projectID int64, err)`（校验未用未过期）、`ConsumeInvite(token, userID)`

- [ ] **Step 1: 失败测试**：owner 生成邀请→第二用户 POST join 204→出现在 members（member）；**同 token 再 join → 410**；过期 token（插旧行）→ 410；member 生成邀请 → 403；落地页含项目名
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: invite links`

### Task 10: 按项目状态管理（整表保存）

**Files:**

- Create: `internal/store/statuses.go`、`internal/server/status_handlers.go`
- Test: 对应 `_test.go`（**移植 v1 的 tests 状态用例语义**，参考 `tests/store.statuses.test.ts` 的场景名）

**Interfaces:**

- Consumes: RequireProjectRole("admin")（GET 仅需成员）
- Produces:
  - `GET /api/projects/:id/statuses` → Status[]
  - `PUT /api/projects/:id/statuses`（admin/owner）`StatusInput[]` → 200 Status[]（整表替换：事务删除+重建，id 重新分配）
  - 校验（v1 规则）：至少 1 个状态、至少 1 个 is_done、trim 后名字不重复、`allowed_next` 只能引用本批次 key、删除的状态仍挂任务 → 400 `status_in_use`；保存后 `allowed_next` 换算成新 id
- store：`ListStatuses(projectID)`、`SaveStatuses(projectID, inputs)`、`SeedDefaultStatuses(tx, projectID)`（Task 8 已用，挪到这里导出）

- [ ] **Step 1: 失败测试**：空列表 400；无 is_done 400；重名 400；正常保存后列表与输入一致且 allowed_next 指向正确；删除挂任务的状态 400；member PUT 403
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**（整表保存在一个事务里；任务表外键 ON DELETE 限制兜底 status_in_use 检查）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: per-project status workflow`

### Task 11: 任务 CRUD + 流转 + 列重排 + 事件

**Files:**

- Create: `internal/store/tasks.go`、`internal/store/events.go`、`internal/server/task_handlers.go`
- Test: 对应 `_test.go`

**Interfaces:**

- Consumes: RequireProjectRole("member")、Task 10 状态查询、types.TaskCreate/TaskPatch/TaskMove
- Produces:
  - `GET /api/projects/:id/tasks?scope=mine|all` → Task[]（**member 强制 mine**；mine=assignee=自己；all=全部含未指派；带 assignee_username）
  - `POST /api/projects/:id/tasks`（member 建 → assignee 强制自己；owner/admin 可指派任意成员，assignee 必须是本项目成员 → 400）
  - `PATCH /api/tasks/:id`（被指派人可改 title/desc/时间；assignee 只有 owner/admin 能改 → 403；**due_at 变更 → 删除该任务全部 reminders 行**）
  - `POST /api/tasks/:id/move` {status_id, column_ids}：校验 allowed_next（同状态也走通，用于纯重排）；目标列重写 position（column_ids 顺序，**最后一次写入为准**）；流入 is_done → completed_at 置位、progress 清零；流出 is_done → completed_at 清空（v1 规则）
  - `DELETE /api/tasks/:id`、`POST /api/tasks/:id/archive|unarchive`
  - 每次变更写 task_events（type: created/updated/moved/progress/archived/deleted，detail JSON，actor=当前用户）
  - store：`CreateTask`、`GetTask`、`UpdateTask`、`MoveTask`、`DeleteTask`、`ArchiveTask`、`ListTasks(projectID, userID *int64)`、`InsertEvent`

- [ ] **Step 1: 失败测试**（关键断言照 Review Focus）：member `scope=all` 返回的列表 == `scope=mine`；move 违反 allowed_next 400；move 到已删除状态 400；move 后 column_ids 重排生效；is_done 流转置 completed_at、progress 清零；PATCH due_at 后 reminders 行为空；member 改 assignee 403；admin 改 assignee 成功；member 建卡 assignee 强制自己；assignee 传非成员 400；created/moved 事件已写
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**（权限判断：task 的 projectID → MemberRole + assignee 判断，服务端不信客户端）
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: tasks, moves, column reorder, events`

### Task 12: 事件查询 + 用户设置 + 提醒接口

**Files:**

- Create: `internal/store/reminders.go`、`internal/store/settings.go`、`internal/server/misc_handlers.go`
- Test: 对应 `_test.go`

**Interfaces:**

- Consumes: Task 11 store
- Produces:
  - `GET /api/projects/:id/events?from&to`（RFC3339 过滤，member 只看自己 actor 的事件？——**不做**：member 看不到他人任务，事件同样只返回自己 actor 的）→ TaskEvent[]
  - `GET /api/me/tasks` → MyTask[]（所有项目、assignee=我、未归档、含提醒标志）
  - `POST /api/tasks/:id/remind/:kind`（upcoming|due，仅被指派人）→ 204 upsert 置位（幂等）
  - `GET /api/me/settings` → `{"reminder_lead_minutes":1440,...}`；`PUT /api/me/settings` 部分更新
- store：`ListEvents(projectID, actorID *int64, from, to)`、`ListMyTasks(userID)`、`AckReminder(taskID, userID, kind)`、`GetSetting/SetSetting`

- [ ] **Step 1: 失败测试**：两个用户各自建卡 → /api/me/tasks 只见自己的；AckReminder 后 MyTask 标志位变 true、重复 Ack 幂等；非被指派人 Ack 403；events from/to 过滤正确；member 的 events 不含他人 actor 事件；settings 读写默认 1440
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: `go test ./...` PASS**
- [ ] **Step 5: Commit** `feat: events query, user settings, reminder ack`

### Task 13: 部署工件与收尾

**Files:**

- Create: `server/README.md`（构建/部署/备份文档）、`server/deploy/Caddyfile`、`server/deploy/devflow.service`（systemd 单元）

**Interfaces:**

- Consumes: 全部
- Produces: 可交付部署说明

- [ ] **Step 1: `go vet ./...` 零告警；`go test ./...` 全绿**
- [ ] **Step 2: `go build -o devflow-server ./cmd/devflow` 单二进制**；本机起服务（不设 SMTP_HOST，验证链接打进日志）跑一遍手工链路：curl 注册→从服务日志取验证链接 curl 完成→登录→建项目→生成邀请→第二账号 join→建任务→move（无客户端前用 curl 验收全部 happy path）
- [ ] **Step 3: 写 README**（systemd 安装、Caddy 反代配置、每日 `cp` 备份 cron、SMTP env 清单）；Caddyfile 含自动 HTTPS 与 `/api`、`/join`、`/verify` 路由透传
- [ ] **Step 4: devflow 仓库 `npx tsc --noEmit` 与 `npm test` 仍 PASS（隔离终验）；`git -C ../devflow status` 确认仅新增 api-types.ts（及文档）**
- [ ] **Step 5: Commit** `chore: deploy artifacts + docs`

---

## 计划外说明

- 客户端改造是**第二份计划**，等本计划落地后基于真实 API 行为编写（届时 `src/shared/api-types.ts` 已存在且被验证）
- tygo 若与 modernc/chi 版本冲突或输出不可用，退路：删除 Task 3 的生成步骤，改由客户端计划手写 api-types.ts（类型面 13 个结构体，成本可控）——此时隔离约束依旧成立
- SMTP 真发信只在部署环境配置，测试全程 FakeMailer；`SMTP_HOST` 为空时注册流程降级为「验证链接直接打进服务端日志」（本地联调可继续）
