# devflow v2 客户端改造实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 v1 单机客户端改造成 v2 团队版：登录窗 + HTTP 数据层（服务端 API）+ 项目切换 + 成员/邀请 UI + 提醒/汇报改走服务端 + v1 数据一次性迁移。

**Architecture:** preload IPC 形状基本不动，主进程 IPC handler 内部从「本地 SQLite store」换成「HTTP + token」；渲染层只加项目下拉/仅看自己/成员弹窗/负责人下拉，看板拖拽合并为单次 move 调用（服务端 `column_ids` 语义）。本地不再持有业务库：token 走 `safeStorage`，llm 配置走 userData JSON，旧 `devflow.db` 只作迁移源。

**Tech Stack:** Electron 45 + Forge Vite 插件（多渲染入口：main_window + login_window）、原生 TS 渲染层、vitest、Node 内建 fetch。

**Spec:** `docs/superpowers/specs/2026-12-02-devflow-v2-team-design.md`（客户端改造节 + 权限矩阵 + API 草图）

**服务端事实**（实现前先读 `../devflow-server/README.md` API 概览 + `src/shared/api-types.ts`）：任务/状态接口无分页（一次全量返回）；`POST /api/tasks/:id/move` 接收 `{status_id, column_ids}`，`column_ids` 为目标列完整新顺序；同列纯重排 = move 到原状态带 `column_ids`；`scope=all` 服务端对 member 强制降为 mine；错误体 `{code, message}` 中文可直显；401 = 会话失效。

## Global Constraints

- 界面中文；代码标识符英文；提交 conventional commits（英文）
- 客户端唯一类型来源 = `src/shared/api-types.ts`（GENERATED，不许手改）；v1 `src/shared/types.ts` 在类型迁移完成后删除
- 服务端代码零改动（除非 API 缺口，须先记录再动）
- 客户端不解析/不信任服务端 HTML 落地页；只消费 JSON API
- 时间格式：服务端统一 UTC 秒级 RFC3339；datetime-local 转换沿用 v1 `toLocalInput/fromLocalInput`
- 每个任务结束跑 `npm run typecheck`；涉及单测的任务跑 `npm test`

## Review Focus

1. **会话失效**（30 天过期/被吊销）：任何 IPC 操作遇 401 → 清 token、关主窗、重开登录窗；不能变成无限报错弹窗 → Task 3 处理（auth:expired 事件），手工验证
2. **被移出项目**：当前项目 404 → 提示「你已不在该项目」并回退到项目选择（不白板、不清任务缓存报错循环）→ Task 4 处理，手工验证
3. **断网/服务器宕机**：顶部横幅「无法连接服务器，正在重试…」+ 操作禁用；恢复后下一次轮询自动清横幅 → Task 4 处理
4. **邀请链接无效/已用过**：join 报「链接无效、已被使用或已过期」，弹窗不崩 → Task 5 处理，手工验证
5. **v1 迁移幂等**：导入中途失败（断网）→ 提示重试；重试前先删掉半成品项目（config 记录 pending 项目 id）再重来，不产生重复项目/任务 → Task 7 处理（单测覆盖重试路径）

---

### Task 1: 主进程 HTTP 客户端 + 本地配置/token 持久化

**Files:**

- Create: `src/main/net/client.ts`（不 import electron，纯 fetch，可单测）
- Create: `src/main/net/config.ts`（userData 落盘：config.json + token.bin；薄壳不测）
- Test: `tests/client.test.ts`

**Interfaces:**

- Produces: `class ApiClient { constructor(baseUrl: string); setToken(token: string): void; clearToken(): void; onUnauthorized(cb: () => void): void; }` + 全部 API 方法（login/register/resend/logout/me/getSettings/putSettings/myTasks/ackReminder/listProjects/createProject/renameProject/deleteProject/selectProject→无服务端概念、纯客户端状态/listMembers/setMemberRole/removeMember/createInvite/joinProject/listStatuses/saveStatuses/listTasks(scope, archived)/createTask/patchTask/moveTask(id, statusId, columnIds?)/setProgress/archiveBatch/unarchiveTask/deleteTask/listEvents(pid, from, to)）
- Produces: `class ApiError extends Error { code: string; status: number }`（message 直接用服务端中文文案）
- Produces: `config.ts`：`readConfig(): { serverUrl: string; lastProjectId?: number; migrated?: boolean; pendingMigrationProject?: number; llm?: Record<string,string> }`、`writeConfig(patch): void`、`loadToken(): string | null`、`saveToken(t): void`、`clearToken(): void`（safeStorage 加密落 `userData/token.bin`）

- [ ] **Step 1: 写失败测试** `tests/client.test.ts`：stub `globalThis.fetch`——① 错误体 `{code:'invalid', message:'用户名需…'}` → `ApiError.code/status/message`；② 请求带 `Authorization: Bearer`；③ 401 → 触发 `onUnauthorized` 回调；④ login 成功返回 token；⑤ 网络异常（fetch reject）→ 抛 `ApiError` code=`network`、message 中文
- [ ] **Step 2: 跑测试确认失败**（类不存在）
- [ ] **Step 3: 实现 `client.ts`**：统一 `request(method, path, body?)` 帮助函数（JSON 序列化、错误体解析、401 分发）；一个文件一个类 + 平铺方法，无抽象层级
- [ ] **Step 4: 跑测试通过**
- [ ] **Step 5: 实现 `config.ts`**（safeStorage 在 app ready 后才可用——提供 `initPersistence(userDataPath, safeStorage)` 注入，便于 main.ts 装配）
- [ ] **Step 6: typecheck + commit** `feat: main-process http client and local persistence`

### Task 2: 登录窗口 + 认证流 + 启动门

**Files:**

- Modify: `forge.config.mts`（renderer 数组加 `login_window`）
- Create: `login.html`（根目录，与 index.html 平级）、`src/login.ts`、`src/login/login-view.ts`
- Modify: `src/main.ts`（启动逻辑：有 token 先 `GET /api/me` 验活 → 主窗；否则登录窗）
- Modify: `src/preload.ts`（加 auth IPC）
- Create: `src/main/auth-ipc.ts`（注册 auth:\* handler）

**Interfaces:**

- Produces: `registerAuthIpc(client: ApiClient): void`，IPC 通道：`auth:Login(account, password, serverUrl?)` → `User`（成功后主进程 saveToken）、`auth:Register(username, email, password, inviteToken?)` → `User`（201 即成功，提示查邮件）、`auth:Resend()` → boolean、`auth:Logout()`、`auth:GetServerUrl()` / `auth:SetServerUrl(url)`、事件 `auth:SessionChanged`（登录/登出通知主进程开/关窗口——用 ipcMain 事件或直接函数回调注入）
- Produces: 登录页 UI：登录/注册两个页签；注册成功面板显示「验证邮件已发送（未收到？重发）」；服务器地址输入框默认 `readConfig().serverUrl`（默认 `http://localhost:8080`）

- [ ] **Step 1: forge 加 login_window 入口**（`vite.login.config.mts` 新建，`rollupOptions.input` 指向 `login.html`；两个 renderer config 都显式声明各自 input 避免互相打包）
- [ ] **Step 2: 实现 `src/main/auth-ipc.ts` + main.ts 启动门**：`LOGIN_WINDOW_VITE_DEV_SERVER_URL`/`LOGIN_WINDOW_VITE_NAME` 常量开登录窗（420×540，不可缩放，无托盘）；登录成功 → 存 token → 关登录窗 → 开主窗 + 托盘 + ticker
- [ ] **Step 3: 实现 `src/login.ts` + `login-view.ts`**：复用 `style.css`；登录错误直显服务端中文 message（`email_unverified` 显示重发按钮）
- [ ] **Step 4: 手工验证**：`npm start` + 本地跑着的 devflow-server——注册（验证码从 `docker compose logs` 取）→ 登录 → 主窗出现；重启 app 免登录
- [ ] **Step 5: typecheck + commit** `feat: login window with email verification flow`

### Task 3: IPC 全量切 HTTP + 类型迁移 + 删本地 store

**Files:**

- Modify: `src/main/ipc.ts`（handler 全部改调 ApiClient；引入「当前项目」状态）
- Modify: `src/preload.ts`（方法签名微调：`tasksMove(id, statusId, columnIds?)`；删 `tasksPage`/`tasksListArchivedPage`；`tasksList(scope)`）
- Delete: `src/main/store/tasks.ts`、`statuses.ts`、`settings.ts`、`events.ts`、`src/main/db.ts`（db 打开逻辑挪进 Task 7 迁移模块）
- Delete: `src/shared/types.ts`（全部 import 切到 `shared/api-types.ts`）
- Modify: `src/main.ts`（去掉 openDb；registerIpc 接收 ApiClient）
- Modify: `src/renderer/api.ts`（DevflowApi 接口对齐 api-types）
- Delete: `tests/db.test.ts`、`tests/tasks*.test.ts`、`tests/statuses.test.ts`、`tests/events.test.ts`（store 没了；服务端 Go 测试已覆盖）
- Modify: `tests/board.test.ts`、`tests/types.test.ts`（import api-types）

**Interfaces:**

- Consumes: Task 1 ApiClient 全部方法
- Produces: `registerIpc(client: ApiClient): { getProjectId(): number | null; setProjectId(id): void; onUnauthorized(cb): void }`——项目上下文存 main（config.lastProjectId 持久化），IPC：`projects:List`、`projects:Create(name)`、`projects:Select(id)`、`projects:Info`（当前项目 + 我的角色 + 成员）
- Produces: settings 路由规则：`reminder_lead_minutes` → 服务端 `GET/PUT /api/me/settings`；`llm_*` / `llm_report_template` → 本地 config.llm（沿用 `settings:Get/Set` IPC 通道，内部按 key 分流）
- Produces: 401 统一处理：`client.onUnauthorized` → 清 token → 关主窗 → 重开登录窗（Review Focus 1）

- [ ] **Step 1: 改写 `ipc.ts`**：逐 handler 换实现；`tasks:Move` 带 columnIds；`tasks:Reorder(statusId, orderedIds)` 内部转 `moveTask(orderedIds[0], statusId, orderedIds)`（服务端 column_ids 语义）；`tasks:List` 返回当前项目全量
- [ ] **Step 2: renderer 侧改 `api.ts` + `renderer.ts`**：`refresh()` 用 `tasksList(scope)` 一次全量（删 per-status 分页与 fetchMore；totals 本地算）；`archive-dialog` 的分页调用删掉（服务端 `?archived=1` 全量返回，本地截断展示）
- [ ] **Step 3: 全仓 import 切 `api-types.ts`，删旧文件与旧测试**（`DueNotif` 移入 `src/main/reminder/logic.ts` 自定义）
- [ ] **Step 4: 跑 `npm test`（余下测试）+ `npm run typecheck`**
- [ ] **Step 5: 手工验证**（本地服务端 + 手造数据）：建项目/建卡/拖拽移动/整列重排/归档/恢复/删除/状态配置全链路
- [ ] **Step 6: commit** `feat: switch ipc layer from local sqlite to http api`

### Task 4: 渲染层头部（项目/仅看自己/成员入口）+ 轮询 + 断网横幅

**Files:**

- Modify: `index.html`（header 加：项目下拉、仅看自己 checkbox、👥成员按钮）
- Create: `src/renderer/project-bar.ts`（项目下拉渲染 + 新建/加入项目子菜单）
- Modify: `src/renderer.ts`（state 加 projects/currentProject/role/scope；30s 轮询 + focus 拉取；断网横幅开关）
- Modify: `src/renderer/board.ts`（卡片加 assignee_username 角标；drop 逻辑合并出 columnIds）
- Modify: `src/renderer/style.css`（横幅/角标/下拉样式，沿用 v1 视觉）

**Interfaces:**

- Consumes: `projects:List/Create/Select/Info`、`tasksList(scope)`、`statusesList()`
- Produces: `BoardState` 增 `project: { id: number; name: string; role: string } | null`、`scope: 'mine' | 'all'`；`renderProjectBar(container, projects, current, onSelect, onCreate, onJoin)`；下拉里「管理项目」子项：改名（owner，PATCH）与删除（owner，二次确认 DELETE + 回到项目选择）
- Produces: 断网态：`refresh()` 任一请求 reject → `document.body.classList.add('offline')`（横幅 + pointer-events 禁用操作），成功后移除（Review Focus 3）
- Produces: 项目 404（被移出）：捕获后弹提示 + `projects:Select(null)` 回到「选择项目」空态（Review Focus 2）

- [ ] **Step 1: 实现 project-bar + renderer 状态接线**（role<admin 隐藏 checkbox；项目切换 = `projects:Select` + refresh）
- [ ] **Step 2: board 拖拽合并**：drop 后计算目标列新顺序（含被拖任务），一次 `tasksMove(id, statusId, columnIds)`；卡片右下角 assignee 角标（scope=all 时显示）
- [ ] **Step 3: 轮询 + 横幅**：`setInterval(refresh, 30_000)` + `window.addEventListener('focus', refresh)`；refresh 失败分支挂横幅
- [ ] **Step 4: 手工验证**：两个账号（member/admin）验证 scope 强制、切换项目、拔 docker（断网横幅）再恢复
- [ ] **Step 5: typecheck + commit** `feat: project bar, scope toggle, polling and offline banner`

### Task 5: 成员/邀请弹窗 + 任务负责人下拉

**Files:**

- Create: `src/renderer/members-dialog.ts`
- Modify: `src/renderer/dialog.ts`（新建/编辑任务弹窗加「负责人」select；role ≥ admin 才显示且可改，member 不可见）
- Modify: `src/preload.ts`（`members:List/SetRole/Remove`、`invites:Create`、`join:Project`）

**Interfaces:**

- Consumes: `projects:Info`（成员 + 我的角色）、client 的 members/invite/join 方法
- Produces: `openMembersDialog(project: { id, role }, onClose): void`——成员列表（角色徽标：创建人/管理员/成员）、移除按钮（按权限矩阵禁用）、任免管理员（owner）、生成邀请链接（复制 + 剩余天数）；「加入项目」= 粘贴链接 → 解析 token → `join:Project`（错误直显服务端文案，Review Focus 4）
- Produces: 任务弹窗 assignee：`members:List` → select（默认自己）；`tasksCreate` 带 assignee_id

- [ ] **Step 1: 实现 members-dialog**（样式沿用 settings-dialog 的 modal 骨架）
- [ ] **Step 2: dialog.ts 加负责人下拉**（member 建卡固定自己——不显示控件；admin 建卡默认选自己可改）
- [ ] **Step 3: 手工验证**：owner 邀请 → 新用户注册即入组；owner 移人 → 对方刷新回项目选择；admin 只能移 member
- [ ] **Step 4: typecheck + commit** `feat: members dialog, invite flow and assignee picker`

### Task 6: 提醒 ticker 改走服务端

**Files:**

- Modify: `src/main/reminder/ticker.ts`、`src/main/reminder/logic.ts`
- Modify: `src/main.ts`（startTicker 接 ApiClient）

**Interfaces:**

- Consumes: `client.myTasks()`（`MyTask[]`：task + reminded_upcoming/reminded_due）、`client.ackReminder(taskId, kind)`
- Produces: `findDueNotifications(tasks: { id, title, due_at, reminded_upcoming, reminded_due }[], now, leadMinutes): DueNotif[]`（纯函数，语义同 v1：逾期只发 due；`reminded_*` 对应 v1 `notified_*`）
- Produces: `startTicker(client: ApiClient, getWin, onTick)`：每 60s `myTasks()` → 纯判定 → 逐条 `ackReminder` + toast/popup/托盘（行为不变）；lead 从 `getSettings` 拿（服务端键，经 Task 3 settings 路由）；拉取失败静默跳过本轮（断网不弹错）

- [ ] **Step 1: 改 `logic.test.ts` 适配新字段名**（reminded\_\*，跑通）
- [ ] **Step 2: 实现 ticker HTTP 化**（轮询周期 60s 不变；onTick 的逾期计数来自 myTasks）
- [ ] **Step 3: 手工验证**：造一条 5 分钟后到期的任务 → toast + 弹窗 + 托盘 tooltip；确认后不再重复
- [ ] **Step 4: commit** `feat: reminder ticker over server my-tasks endpoint`

### Task 7: v1 数据迁移

**Files:**

- Create: `src/main/migration/v1.ts`（读旧库 + 推服务端）
- Create: `src/main/migration/reader.ts`（纯读，可单测）
- Modify: `src/main.ts`（首次登录后触发）
- Test: `tests/migration.test.ts`

**Interfaces:**

- Produces: `readV1Data(dbPath: string): { statuses: StatusInput[]; tasks: { columnOrder: Map<number, string[]> } & TaskCreate[]; settings: Record<string,string> } | null`（文件不存在返回 null；只读模式打开，绝不写旧文件——DatabaseSync readOnly）
- Produces: `migrateV1(client, data, userId): Promise<number>`：建项目「个人项目」→ `saveStatuses`（v1 statuses 转 StatusInput：key 用 `s<id>`，allowed_next 的 id 转 key）→ 逐列按 position 顺序 `createTask`（assignee_id=自己）→ 返回 projectId
- Produces: 幂等（Review Focus 5）：config 记 `pendingMigrationProject`；开始迁移先记 projectId，完成置 `migrated: true` 并清 pending；重试时若 pending 存在 → `deleteProject(pending)` 重建；主进程流程：登录成功且 `!migrated` 且旧库存在 → renderer 弹确认（新增 IPC `migration:Check` → `{ exists: boolean, taskCount: number }`、`migration:Run`）

- [ ] **Step 1: 写失败测试** `tests/migration.test.ts`：tmp 目录手造 v1 库（沿用旧 DDL + seed 两状态三任务）→ `readV1Data` 返回正确 statuses/tasks/顺序
- [ ] **Step 2: 跑测试失败 → 实现 reader → 通过**
- [ ] **Step 3: 实现 `v1.ts` 编排 + 幂等**（渲染层确认框放 renderer.ts 首次加载分支：`migration:Check` 有数据 → confirm → `migration:Run` → 进度提示 → refresh）
- [ ] **Step 4: 手工验证**：备份真 devflow.db 造数据 → 迁移 → 服务端出现「个人项目」全量任务；再登录不重复弹；中途杀进程重试不重复
- [ ] **Step 5: commit** `feat: one-shot v1 data migration to personal project`

### Task 8: 汇报数据改走服务端

**Files:**

- Modify: `src/main/report/generate.ts`（collectReportData 改从 client 拉）
- Modify: `src/main/ipc.ts`（report:Generate 传 client + 当前项目）

**Interfaces:**

- Consumes: `client.listTasks(pid, 'all' | 'mine')`、`client.listEvents(pid, from, to)`、`client.listStatuses(pid)`
- Produces: `collectReportData(client, projectId, from, to): Promise<ReportInput>`——events 换服务端 `TaskEvent`（字段同 v1 多 actor_username，prompt 不用即忽略）；createdTasks/completedTasks/involvedCurrent 从 `listTasks` 本地过滤（服务端无按时间过滤的 tasks 接口，全量拉取后客户端筛）；member 视角事件只含自己的（服务端已过滤，prompt 文案不变）

- [ ] **Step 1: 改写 generate.ts**（periodRange/prompt/LLM 调用零改动）
- [ ] **Step 2: 手工验证**：当天建卡+流转 → 日报含 created/moved 事件（配好 llm key）
- [ ] **Step 3: commit** `feat: report data sourced from server api`

### Task 9: 收尾与全链路验收

**Files:**

- Modify: README（v2 登录/服务器地址说明一行）
- Verify: `npm run lint`、`npm test`、`npm run typecheck` 全绿

- [ ] **Step 1: lint + 修**（oxfmt/oxlint）
- [ ] **Step 2: 全链路手工验收**（docker compose 起服务端，两账号）：
  - 注册 → 验证（logs 取码）→ 登录 → 建项目 → v1 迁移提示（如有旧库）→ 建卡/拖拽/进度/归档/恢复
  - owner 邀请 → member 注册即入组 → member 只见自己的卡 → 管理员切「仅看自己」↔ 全部
  - 提醒（5 分钟内到期任务）toast/弹窗/托盘
  - 断网（docker stop）横幅 → 恢复（docker start）自动清
  - 会话失效（服务端重启不动库拿不到——手动改 token.bin 或等 30 天？→ 用 sqlite 删 sessions 行模拟）→ 重开登录窗
  - 汇报（可选 llm key）
- [ ] **Step 3: commit** `docs: v2 client usage notes` + 总结报告
