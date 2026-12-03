# devflow v2 — 团队协作版设计文档（用户 / 项目 / 邀请 / 权限）

日期：2026-12-02
状态：待批准

## 意图与动机

v1 是单机个人工具。v2 把它变成面向团队的 SaaS：注册登录、以项目划分数据、邀请链接拉人、按角色控制任务可见性。**后续将发给外部用户使用**，所以架构从第一天就是「公网中心服务 + 客户端走 API」，而非内网工具的松散做法。

核心价值不变：看板 + 状态流转 + 临期提醒 + LLM 汇报。v2 加的是「多人各管各的任务，管理者看得全局」。

## 已定的大方向（对话中拍板）

| 分叉     | 决定                                                              | 理由                                                                                        |
| -------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 数据放哪 | **中心服务端**（A）                                               | "管理员看到所有人的任务"要求数据集中，纯本地做不到                                          |
| 交付形态 | **A1 SaaS 公网托管**（云服务器 + 域名，所有客户注册到同一服务端） | 部署一次、版本统一、迭代最快；登录页保留"服务器地址"字段，将来卖私有部署版零成本            |
| 客户端   | **v2 只做 Electron**                                              | 看板/托盘/弹窗/提醒全部保留；渲染层已是"视图 + api 适配层"，数据层是局部手术；Web 端留给 v3 |

被否的备选：主管端模式（一台机器当 host，必须常开机）；纯 Web 端（丢托盘常驻和本地提醒，砍产品灵魂）。

## 目标（v2 全部实现）

1. **注册登录**：用户名 + 邮箱 + 密码注册，邮箱验证后可用；登录后 token 持久化（Electron safeStorage），下次启动免登录。
2. **项目管理**：任意注册用户可创建项目；项目是数据边界（状态、任务、事件全部按项目隔离，每个项目独立一套状态流转）。
3. **成员管理**：创建人可生成邀请链接（复制发给对方）、移除成员、任命管理员；管理员可邀请/移除普通成员。
4. **邀请流程**：链接形如 `https://<server>/join/<token>`，未注册者打开是「注册 + 加入项目」一页表单；已注册用户在客户端粘贴链接加入。token 一次性、7 天过期。
5. **权限与可见性**：普通成员只看到指派给自己的任务，可在自己的任务上使用完整流程（建卡、编辑、流转、归档）；创建人/管理员看到全部，可指派任务给成员，可切换"仅看自己"视图。
6. **提醒不变**：临期/逾期 toast + 右下角弹窗 + 托盘 tooltip，**只对自己被指派的任务**提醒，提前量是每用户个人设置。
7. **v1 数据迁移**：v2 首次登录后提示把 v1 本地数据导入为「个人项目」（自己为创建人，全部任务指派给自己），一次性导入。
8. **LLM 汇报**：逻辑保持在客户端（用户自己配 key），数据从服务端拉取。

## 非目标（v2 明确不做）

- Web 客户端（v3 再做，API 中立，纯增量）
- 实时协作 / WebSocket / 多端冲突解决（轮询够用）
- 离线模式（断网显示"无法连接"横幅即可）
- OAuth/SSO、企业组织架构、部门树、多级角色
- 评论、@人、附件、通知中心、服务端邮件/IM 推送
- 客户端自动更新机制（发布渠道问题，单列后续任务）
- 验证码（先靠限流 + 邮箱验证，被滥用再加）

## 反目标

- 权限做成 Jira 式矩阵：角色就三种（创建人/管理员/成员），够用即止
- 嵌套组织、项目分组之类的层级概念
- 引入实时同步基础设施（复杂度大坑，看板类产品轮询完全够）

## 约束

- 公网安全基线：全站 TLS、密码 scrypt 哈希、登录/注册限流、邀请 token 一次性
- 客户端不再持有业务数据库，本地仅存 v1 迁移源文件与 token
- 界面中文；服务端为 Go 单二进制，内存 ~20MB 量级
- 部署前提：一台云服务器 + 域名 + TLS（Caddy 自动证书）+ 一个 SMTP 发信账号（验证邮件用）

## 方案选型（服务端，已定：Go）

| 方案                 | 优点                                                                                                                                      | 缺点                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **Go + chi（选定）** | 单二进制 ~20MB；scp + systemd 即部署；将来私有部署版白送（客户拿一个 exe）；纯 Go SQLite 驱动交叉编译自由；开发机已装 Go 1.27，无学习成本 | 类型与客户端 TS 双份（tygo 生成对冲，见下）         |
| Node + Fastify + TS  | `shared/types` 前后端直接复用                                                                                                             | 内存 ~100MB；私有部署要背运行时；单二进制要额外打包 |

决定过程：Node 的唯一决定性优势是类型共享与同语言；开发者会写 Go 后此优势只剩类型一项，而内存、部署、私有部署期权三头都是 Go 赢。类型税用 tygo 对冲后约等于零，故选 Go。

## 技术栈（已定）

- **服务端**：Go（≥1.27，开发机已装 go 1.27.4），HTTP 路由 `chi`；**独立仓库，代码放同级目录 `../devflow-server/`**（独立 Go module + 独立 git 仓库，与客户端仓库完全分离，发版节奏人工协调）
- **服务端存储**：SQLite，驱动 **`modernc.org/sqlite`**（纯 Go、无 cgo，交叉编译不被锁死；单文件备份 = 拷贝一个文件）。量大或并发写成为瓶颈时迁移 Postgres，schema 不依赖 SQLite 特性
- **类型共享**：**tygo** 从 Go 结构体生成 `../devflow/src/shared/api-types.ts`（新文件，不覆盖 v1 的 types.ts；生成产物提交在客户端仓库；客户端改用生成类型的工作在客户端计划里做，之前双方互不感知）
- **认证**：不透明 session token（`crypto/rand` 32 字节，库存 SHA-256 哈希，30 天过期，可吊销）+ 密码 `golang.org/x/crypto` scrypt
- **邮件**：`net/smtp`（StartTLS）够用
- **反代/证书**：Caddy（自动 HTTPS），部署文档随交付；部署产物 = `go build` 单文件 + systemd
- **客户端**：不变（Electron + 原生 TS 渲染层）。HTTP 全部走**主进程** fetch（无 CORS 问题），preload 的 IPC 接口形状基本不动，渲染层代码改动最小化

## 数据模型（服务端 SQLite）

```sql
CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,          -- scrypt
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,          -- sha256(token)
  user_id    INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE verify_codes (
  code      TEXT PRIMARY KEY,           -- 随机 32 字节，邮箱验证链接用
  user_id   INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,             -- 24 小时
  used_at   TEXT
);

CREATE TABLE projects (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  owner_id   INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE members (
  project_id INTEGER NOT NULL REFERENCES projects(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  role       TEXT NOT NULL,             -- 'owner' | 'admin' | 'member'
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE invites (
  token      TEXT PRIMARY KEY,          -- 随机 32 字节
  project_id INTEGER NOT NULL REFERENCES projects(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,             -- 7 天
  used_at    TEXT                       -- 非空 = 已用（一次性）
);

-- statuses/tasks 与 v1 同构，加 project_id；tasks 加人
CREATE TABLE statuses (
  id        INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  name      TEXT NOT NULL,
  position  INTEGER NOT NULL,
  color     TEXT,
  is_done   INTEGER NOT NULL DEFAULT 0,
  progress_enabled INTEGER NOT NULL DEFAULT 0,
  allowed_next TEXT NOT NULL DEFAULT '[]',
  UNIQUE (project_id, name)
);

CREATE TABLE tasks (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES projects(id),
  status_id   INTEGER NOT NULL REFERENCES statuses(id),
  assignee_id INTEGER NOT NULL REFERENCES users(id),  -- 必须有人负责
  created_by  INTEGER NOT NULL REFERENCES users(id),
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 0,
  progress    INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  start_at    TEXT,
  due_at      TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  completed_at TEXT
);

-- 每用户每任务的提醒去重状态（原 v1 任务行上的 notified_* 变为按人）
CREATE TABLE reminders (
  task_id  INTEGER NOT NULL REFERENCES tasks(id),
  user_id  INTEGER NOT NULL REFERENCES users(id),
  upcoming INTEGER NOT NULL DEFAULT 0,
  due      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (task_id, user_id)
);

CREATE TABLE task_events (
  id         INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  task_id    INTEGER NOT NULL,
  actor_id   INTEGER NOT NULL REFERENCES users(id),
  task_title TEXT NOT NULL,
  type       TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE user_settings (
  user_id INTEGER NOT NULL REFERENCES users(id),
  key     TEXT NOT NULL,
  value   TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
```

迁移与默认值：新项目自动播种 v1 默认状态（待办→进行中→待验证→完成）；`reminder_lead_minutes` 默认 1440 按 user 存。

## 权限矩阵（我的设计，重点请审）

| 动作                       | 成员                | 管理员                | 创建人            |
| -------------------------- | ------------------- | --------------------- | ----------------- |
| 创建项目                   | 任意注册用户        |                       |                   |
| 邀请成员（生成链接）       | ✗                   | ✓                     | ✓                 |
| 移除成员                   | ✗                   | ✓（仅普通成员）       | ✓（不能移除自己） |
| 任免管理员                 | ✗                   | ✗                     | ✓                 |
| 编辑项目名 / 删除项目      | ✗                   | ✗ / ✗                 | ✓ / ✓             |
| 状态流转配置（整表保存）   | ✗                   | ✓                     | ✓                 |
| 创建任务                   | ✓（自动指派给自己） | ✓                     | ✓                 |
| 指派 / 改指派              | ✗                   | ✓                     | ✓                 |
| 编辑、流转、归档、删除任务 | 仅被指派的任务      | 全部                  | 全部              |
| 查看任务                   | 仅指派给自己的      | 全部 + 可切"仅看自己" | 同管理员          |

- "仅看自己"只是视图过滤，不降权。
- 任务必须有 assignee（管理员建卡时先指派或指给自己）；无人认领的任务只有管理层可见。
- 被移出项目的成员立即失去访问（服务端查 members 表鉴权，token 不变）。

## 客户端改造

- **登录窗口**（新，首个窗口）：登录 / 注册两个页签，底部"服务器地址"输入框（默认生产地址，开发可指向本地）。注册成功 → 提示查验证邮件 → 验证链接点击后回登录页。
- **主窗口头部**：`[项目: X ▾] [仅看自己 □(管理员可见)] [+ 新建任务] [👥成员] [⚙]`。项目下拉含"新建项目 / 管理项目 / 加入项目（粘贴邀请链接）"。
- **成员弹窗**（管理员/创建人）：成员列表（角色徽标）、移除、任免管理员、"生成邀请链接"（复制按钮 + 剩余有效期）。
- **任务编辑窗**：加"负责人"下拉（仅管理员/创建人可见；成员建卡时固定是自己）。
- **数据层**：preload 暴露的 IPC 接口形状尽量不变，主进程 IPC handler 内部从"本地 SQLite"改为"HTTP + token"；渲染层基本不动。**token 存放**：`safeStorage` 加密后落 userData 文件。
- **轮询**：窗口聚焦时拉取 + 每 30 秒轮询任务/状态；提醒 ticker 改为每 60 秒拉自己被指派的任务（本地仍做 toast/弹窗/托盘，行为不变）。并发编辑不做冲突合并：列内 position 由客户端整列提交，服务端以最后一次写入为准（看板类产品的常规取舍）。
- **断网态**：顶部横幅"无法连接服务器，正在重试…"，操作禁用。
- **v1 迁移**：v2 首次登录且检测到旧 `devflow.db` → 弹"导入为个人项目"确认框 → 创建项目、拷贝状态与任务（指派给自己）、拷贝事件日志 → 完成后标记已导入。旧文件不动。
- **LLM 汇报**：从服务端拉任务 + 事件后走原有生成逻辑，无改动。

## 服务端 API（草图）

```
POST /api/auth/register {username, email, password, invite_token?}
POST /api/auth/resend                    # 重发验证邮件
GET  /verify/:code                      # 邮箱验证落地页
POST /api/auth/login {account, password} -> {token, user}
POST /api/auth/logout
GET  /api/me / PUT /api/me/settings
GET  /api/me/tasks                      # 全部项目中指派给我的未归档任务（提醒 ticker 用，含我的提醒标志位）
POST /api/tasks/:id/remind/:kind        # 提醒确认（upcoming|due），对应 v1 markNotified

POST /api/projects {name}
GET  /api/projects                       # 我参与的项目 + 我的角色
PATCH /api/projects/:id                  # 改名（owner）
DELETE /api/projects/:id                 # owner
GET  /api/projects/:id/members
PUT  /api/projects/:id/members/:uid      # 任免管理员（owner）
DELETE /api/projects/:id/members/:uid
POST /api/projects/:id/invites -> {url}  # 生成邀请链接
GET  /join/:token                        # 邀请落地页（静态 HTML + fetch）
POST /api/join/:token                    # 已登录用户凭 token 加入

GET  /api/projects/:id/statuses
PUT  /api/projects/:id/statuses          # 整表保存（同 v1 校验规则）
GET  /api/projects/:id/tasks?scope=mine|all   # all 仅管理层，服务端强制
POST /api/projects/:id/tasks
PATCH /api/tasks/:id / POST /api/tasks/:id/move / DELETE /api/tasks/:id
POST /api/tasks/:id/archive | /unarchive
GET  /api/tasks/:id/events
GET  /api/projects/:id/events?from&to   # 汇报用：时间段内事件日志
```

鉴权：`Authorization: Bearer <token>`，除注册/登录/验证/落地页外全要求。权限校验全部在服务端（members 表为准），客户端的角色判断只用于 UI 显隐。

## 安全要点（公网底线）

- 全站 TLS（Caddy 自动）；HTTP 301 到 HTTPS
- 密码 scrypt（N=16384）；token 库存哈希；session 30 天滚动过期
- 登录/注册/验证邮件接口：内存限流（每 IP 每分钟 5 次），超出 429
- 邀请 token：32 字节随机、一次性、7 天过期、属主校验在服务端
- 所有权限判定在服务端重做一遍，不信客户端
- 备份：每日 cron 拷 SQLite 文件（单文件优势）+ 邮箱验证防止批量注册

## 代码隔离（硬约束，批准时补充）

- 服务端是**独立仓库**，代码放同级目录 `../devflow-server/`（自己的 go.mod、git、测试、构建、发布），不引用客户端任何代码，也不被客户端引用
- 客户端仓库（devflow）唯一新增物是 tygo 生成的 `src/shared/api-types.ts`（单向：服务端 → 客户端，文件头标记 GENERATED，客户端不许手改；v1 手写的 types.ts 原样保留直到客户端计划迁移）
- 构建/测试/发布各自独立：`go build`/`go test` 走 devflow-server，npm 脚本走 devflow；两边可以分别构建发布，互不阻塞
- devflow 仓库的 tsconfig、vite 配置、forge 打包范围均不感知 server 的存在；发版节奏由人协调（服务端先行，客户端跟进消费新字段）

## 留给实现者

- chi 路由组织、请求校验（可用 `validator` 或手写）、错误码表
- 渲染层登录窗/成员弹窗/项目下拉的具体视觉（沿用 v1 风格即可）
- 轮询间隔、退避策略的具体数值
- 测试策略沿用 v1 套路：权限矩阵、流转校验、邀请 token 状态机、scrypt 哈希、reminders 按人重置逻辑做服务端单测（Vitest）；客户端 IPC 适配层 mock HTTP 测；UI 手工验收
- SMTP 供应商选择与部署文档（Caddy 配置示例）

## 工作量预估

服务端约 2500–3500 行（含测试，Go），客户端改造约 1500 行，落地页约 200 行。熟手 2–3 周。

## v3 展望（不承诺）

Web 客户端（同一套 API）、私有部署版（客户端已留服务器地址输入框）、客户端自动更新、服务端推送提醒。
