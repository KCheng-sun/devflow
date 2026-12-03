# devflow — 开发流程任务管理桌面工具（v1 设计文档）

日期：2026-12-02
状态：待批准

## 意图与动机

一个本地运行的桌面小工具，用来管理开发任务：录入任务、按状态归列看板、按自定义的状态流转顺序推进任务，并在任务的开始/截止时间临期或逾期时发出提醒。

v1 面向个人单机使用，但架构和数据要为 v2 团队版留好升级路径（本地 SQLite、数据模型可扩展），届时通过加鉴权/部署复用核心。

## 目标（v1 全部实现）

1. **任务录入**：标题、描述、状态、开始时间、截止时间。截止时间可不填（无提醒）。
2. **状态看板**：任务按状态分列展示，列按定义的顺序排列；卡片上显示标题与到期信息（临期橙色、逾期红色、正常灰/黑）。
3. **自定义状态流转**：用户可编辑状态列表（增、删、改名、排序、标颜色、标记"完成态"）及流转规则，任务只能在允许的方向之间流转。
4. **流转控制**：移动任务时，不合法的目标状态不可选。
5. **时间提醒**：常驻系统托盘；任务进入临期窗口（默认截止前 24 小时，可配置）时弹一次 Windows 系统通知，逾期时再弹一次；点通知聚焦主窗口并打开该任务。
6. **数据落盘**：SQLite 单文件存储，放系统用户数据目录，便于备份。

## 非目标（v1 明确不做）

- 多用户、协作、评论、@人、权限
- 云同步、移动端、网页版
- 按项目独立定义流程（v1 全局一份）
- 优先级、标签、附件、统计报表、甘特图
- 邮件/IM 推送（桌面端系统通知足够）

## 反目标

- 变成需要服务器部署的东西。v1 一切功能本机完成。
- 臃肿成 Jira：字段越多录入越慢，宁缺勿滥。

## 约束

- Windows 10/11（用户环境），界面语言中文。
- 单一技术语言：TypeScript 贯穿主进程与渲染进程。
- v1 交付周期优先于打磨：交互从简，功能闭环完整。

## 方案选型

| 方案                      | 优点                                                                                   | 缺点                                           |
| ------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **Electron + TS（选定）** | 前后端一种语言；托盘、系统通知、登录自启全是内置 API；better-sqlite3 生态成熟；v1 最快 | 内存 150MB+，安装包 ~80MB                      |
| Tauri + TS                | 包体小（十几 MB）                                                                      | 后端要写 Rust，学习成本拖慢 v1                 |
| WPF/.NET                  | 原生体验                                                                               | UI 开发慢，锁死 Windows，无法向团队版 Web 演进 |

放弃 B 是因为交付速度；放弃 C 是因为它同时最慢且堵死 v2 演进。内存占用对桌面任务工具可接受。

## 技术栈（已定）

- **Electron Forge + Vite + TypeScript** 官方模板（零自研构建配置）
- 渲染层：**原生 TS + HTML/CSS，不引入前端框架**（看板交互量小，原生够用）
- 数据：**better-sqlite3**（同步 API，桌面单机场景最合适），跑在主进程，渲染层经 IPC 调用
- 提醒：Electron `Notification` API；托盘：Electron `Tray`
- 数据库文件：`app.getPath('userData')/devflow.db`

## 数据模型

```sql
CREATE TABLE statuses (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  position  INTEGER NOT NULL,          -- 看板列顺序
  color     TEXT,                      -- 十六进制颜色，卡片/列头点缀
  is_done   INTEGER NOT NULL DEFAULT 0, -- 完成态：任务流入时记录完成时间
  allowed_next TEXT NOT NULL DEFAULT '[]' -- JSON 数组：允许流转到的目标状态 id
);

CREATE TABLE tasks (
  id               INTEGER PRIMARY KEY,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  status_id        INTEGER NOT NULL REFERENCES statuses(id),
  start_at         TEXT,              -- ISO8601，可空
  due_at           TEXT,              -- ISO8601，可空；空 = 无提醒
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  completed_at     TEXT,              -- 流入 is_done 状态时写入，流出时清空
  notified_upcoming INTEGER NOT NULL DEFAULT 0,  -- 已发过临期通知
  notified_due      INTEGER NOT NULL DEFAULT 0   -- 已发过逾期通知
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- key: reminder_lead_minutes（默认 1440）
```

## 流转规则（我的设计，重点请审）

状态是**有序列表**，每个状态定义"允许流转到的目标状态"：

- 新建/编辑状态时，默认允许目标 = 相邻下一个状态（可在设置里勾选任意状态，含跨级与回退）。
- 至少保留一个 `is_done` 状态；删除状态时若仍有任务挂着，禁止删除并提示。
- 出厂默认流程：`待办 → 进行中 → 待验证 → 完成`（完成 is_done，默认只允许回退到"进行中"）。
- 状态设置是整表保存（`statuses:save`）：保存时校验（至少一个状态、至少一个完成态、无重名），删除的状态从其他状态的 `allowed_next` 中一并清除。

> 备选被我否掉的两条：
>
> - "只能相邻移动"——严格但实际用起来烦（小任务想直接关闭）。
> - "任意跳转"——那定义顺序就没有意义了。
>   当前规则 = 默认相邻、可配置放开，是两者间的最小复杂度。

## 提醒逻辑（我的设计）

- 主进程每 **1 分钟** tick 一次，扫描 `due_at` 非空的任务：
  - `now ≥ due_at - lead` 且 `notified_upcoming=0` → 发临期通知，置位。
  - `now > due_at` 且 `notified_due=0` → 发逾期通知，置位。
- 任务被修改 `due_at`（重新设定截止时间）时，两个标志位**清零重置**——这是"延期后再提醒"的实现方式。
- 逾期任务在 UI 常亮红色（不靠反复弹窗骚扰），托盘 tooltip 显示"逾期 N 个"。
- 通知文案：临期「《标题》还有 X 小时到期」，逾期「《标题》已逾期 X 小时」。

## UI（v1 两个页面 + 托盘）

**主窗口 = 看板：**

```
 devflow                    [+ 新建任务]  [⚙]
┌─────────┬─────────┬─────────┬─────────┐
│ 待办 (3) │ 进行中(1)│ 待验证(1)│ 完成 (12)│
│─────────│─────────│─────────│─────────│
│ 登录页UI │ 重构DB  │………     │         │
│ 12-05 ⚠ │         │         │         │
│ 支付回调 │         │         │         │
└─────────┴─────────┴─────────┴─────────┘
  ⚠ = 临期橙点 / ● = 逾期红点；列内按到期时间升序，无到期排最后（按创建时间）
```

- 卡片：标题一行 + 到期日一行。双击卡片 → 打开任务编辑窗。
- 任务编辑窗（模态）：标题、描述（textarea）、状态下拉（**只列出当前状态允许的目标**）、开始/截止时间、删除按钮（确认弹窗）。
- 设置窗：状态管理（列表 + 上移/下移/增/删/改名/颜色/完成态勾选/流转目标勾选）、提醒提前量（分钟）、开机自启开关。
- 关闭主窗口 = 最小化到托盘；托盘菜单：显示主窗口 / 退出。

## IPC 接口（主进程暴露）

```
tasks:list() -> Task[]
tasks:create(fields) -> Task
tasks:update(id, fields) -> Task   // 改 due_at 时重置通知标志；不允许改 status_id，状态变更必须走 move
tasks:delete(id) -> ok
tasks:move(id, target_status_id) -> Task  // 校验流转合法性，非法则报错
statuses:list() / statuses:save(list)     // 整表保存（增删改+顺序）
settings:get(key) / settings:set(key, v)
reminder:focus-task(task_id)              // 通知点击 → 聚焦窗口并打开任务
```

## 留给实现者

- 具体 npm 版本锁定、窗口尺寸等视觉细节。
- 测试策略：流转合法性校验、提醒判定与重置逻辑用单测（纯函数，不碰 Electron）；IPC 与 UI 走手工验收。
- `notified_*` 重置时机以 `due_at` 变更为准（`tasks:update` 内实现）。

## v2 展望（不承诺）

加 assignee 字段与鉴权层、按项目独立流程、云同步。v1 的 schema 已为此留位（整数外键、SQLite）。
