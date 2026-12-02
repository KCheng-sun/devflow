# devflow

个人开发流程任务管理桌面工具：把「待办 → 进行中 → 待验证 → 完成」这类流程搬上看板，配合临期/逾期提醒与 LLM 一键汇报，减少写日报周报的心智负担。

v1 为**本地单机版**（数据存本地 SQLite），架构为后续团队版预留升级路径。

## 功能

- **看板**：按状态分列展示任务，列宽自适应、列内独立滚动
- **自定义状态流转**：增删改状态、配色、顺序，「允许流转到」多选配置，非法流转自动拦截
- **列内拖拽排序**：整卡拖动，插入位置实时指示；换列即流转
- **百分比进度**：按状态启用，卡片进度条按住拖动调整，拉满 100% 自动流入下一个状态（流转目标勾选顺序决定去向）
- **归档**：完成态任务一键归档/批量归档，归档列表内可选任意状态恢复
- **提醒**：临期（提前量可配）与逾期提醒，托盘 tooltip 显示逾期数 + 右下角应用内弹窗，点击直达任务；支持开机自启
- **LLM 一键汇报**：今天/本周/本月/自定义区间，基于任务状态 + 变更事件日志（新建/流转/进度/归档）生成日报周报月报；任意 OpenAI 兼容服务（DeepSeek/Qwen/GLM/OpenAI…）自由配置，支持汇报模板示例控制输出风格，结果一键复制
- **性能**：列与归档列表分页查询 + 滚动触底加载（每页 50 条）
- **单实例**：重复启动唤起已有窗口，不多开

## 技术栈

- [Electron](https://www.electronjs.org/) + [Electron Forge](https://www.electronforge.io/)（打包）
- [Vite](https://vitejs.dev/) + TypeScript 贯穿主/渲染进程，渲染层**无前端框架**（原生 DOM）
- 持久化：Node 内置 `node:sqlite`（要求 Electron ≥ 36 / Node ≥ 22.13），避免原生模块 ABI 问题
- 测试：Vitest（53 用例：状态流转、任务 CRUD/分页、提醒判定、事件日志、汇报提示词、迁移）

## 开发

```bash
npm install
npm start        # 开发模式运行
npm test         # 单元测试
npm run typecheck
npm run make     # 打 Windows 安装包（Squirrel），产物在 out/make
```

> Electron 二进制下载慢时，`.npmrc` 已配置 npmmirror 镜像。

## 数据与隐私

- 数据库与配置存于 `%APPDATA%\devflow\`（`devflow.db`），不上传任何数据
- LLM 汇报功能会把任务数据发送至**你配置的** LLM 服务端点，API Key 仅保存在本地设置中

## 目录结构

```
src/
  main.ts               # 主进程入口（窗口、单实例锁）
  main/
    db.ts               # SQLite 初始化 + 迁移
    store/              # tasks / statuses / settings / events 数据访问
    reminder/           # 提醒判定、轮询、应用内弹窗
    report/             # 汇报数据收集与提示词组装
    llm.ts              # OpenAI 兼容客户端
    tray.ts / ipc.ts
  renderer/             # 看板、任务/设置/归档/汇报弹窗（原生 TS + CSS）
  preload.ts            # IPC 桥（contextBridge）
  shared/types.ts       # 主/渲染共享类型
tests/                  # Vitest 单测
```

## 路线

- v1（当前）：本地单机版
- v2 设想：团队协作（SQLite → 服务端 + 鉴权，状态/任务同步）

## License

MIT
