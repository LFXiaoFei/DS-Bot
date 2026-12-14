# CLAUDE.md

本文件为 Claude Code 在此代码仓库中工作时提供指引。

## 语言

一律使用简体中文回复用户，除非用户使用其他语言或明确要求其他语言。代码、标识符、注释、提交信息与仓库文档保持英文，以便与上游保持一致。

## 本检出是 fork

- `origin` → `https://github.com/LFXiaoFei/DS-Bot.git` — 提交和分支推送到这里。
- `upstream` → `https://github.com/Fei-Craft/DS-Bot.git` — 只读的上游更新来源；绝不推送到这里。

`main` 跟踪 `origin/main`。获取上游新代码：

```sh
git fetch upstream
git merge upstream/main   # 已发布的代码；upstream/dev 是尚未发布的集成分支
```

`ds-bot/client.js` 是生成文件，发生冲突时：先取上游版本，再用合并后的源码执行 `npm run build` 重新生成；绝不要手工合并或编辑它。合并后如果 lockfile 有变化，在 `ds-bot/` 执行 `npm ci`，`app/` 的 lockfile 有变化时也在 `app/` 执行。本 fork 合并后的固定流程是：重新构建、跑下面的检查、提交、推送到 `origin`、重新打包桌面 exe（`start.ps1 -PrepareOnly`，再在 `app/` 执行 `npm run pack`）。

`AGENTS.md` 与 `CONTRIBUTING.md` 中的分支、PR、评审和标签约定描述的是上游项目；工作要提交给上游时遵循它们，在本 fork 中则提交并推送到 `origin`。

## 这个项目是什么

DS Bot 是一支由长期存续的 Bot 组成的团队，构建在 DeepSeek Harness（DSH）之上，以两种形态交付：

- `ds-bot/` — DSH 插件：拥有共享花名册、Bot 间消息、群聊、记忆、上下文分段、浏览器/连接器/IM，同时包含服务端和浏览器端代码。
- `app/` — Electron 桌面应用。它通过 `@deepseek-ai/dsh/profile-boot` 运行固定版本的 DSH 与本插件，使用自己的 profile 和自己的 `DSH_HOME`，并且可以从用户自己的 DSH 导入团队（只读）。

每个 Bot 都是长期存续的身份，其保存的档案（指令、模型、思考等级、文件夹、权限）由插件存储，而不是独立的 DSH 安装 profile。它的聊天、每个群聊和后台任务都是独立的 DSH 会话；长上下文会在原地压缩，或在新分段中继续。

## 架构

**Host 入口链。** DSH 加载 `ds-bot/plugin.js`（`name`/`inject` 来自 `src/host/entry.js`）。它的 `apply(ctx, config)` 延迟导入 `index.js`，由 `index.js` 构建运行时对象 `rt`，并按固定的 `MODULES` 顺序调用每个 host 模块的 `install(rt)`。这里没有中心事件总线：每个模块在 `ctx` 上注册自己的 Cordis 监听器/工具/effect，并把其他模块会调用的函数挂到 `rt` 上；跨模块调用只在运行时通过 `rt` 发生，绝不在 install 阶段发生。`index.js:93-100` 说明了顺序为何重要（`store` → `contextRuntime` → `coordinationDb` → `ledger` → `dshAdapter` 最先；`privacy` 先于 `tools`；`extraFolders` 先于 `approvals`；用量计量在重写请求的监听器之后）。新增 host 模块时，在 `index.js` 中导入它、加入 `MODULES`，并牢记这一顺序契约。

**状态。** 团队主要保存在一个 JSON 文件 `<home>/state.json`（默认 `$DSH_HOME/bot`）中：花名册、群、交换日志、设置。`store.js` 负责它以及迁移、home 锁和 Session→Bot/群索引。全文聊天索引使用 `node:sqlite` FTS5（`chat-index.js`）。测试和应用绝不能碰用户自己的 DSH 数据。

**请求路径。** 模型 Bot 使用 DSH 的 agent loop 和模型服务。Local-agent Bot 把工具、模型访问和上下文委托给已安装的 CLI。辅助调用（记忆审阅、上下文管家、交接、侧聊、图片阅读）在 agent loop 之外使用模型服务。DeepSeek OCR/TTS/ASR 以及网页搜索/抓取直接发送服务请求。不要假设每个请求都经过 DSH 模型路由。

**客户端 ↔ host。** `src/host/channel.js` 提供浏览器视图以及 `POST /api/bot` / `GET /api/bot/feed` 端点。外部 API/MCP 网关位于 `src/host/api/`（仅 loopback，默认关闭）。其他桥接：`src/host/im/`、`phone.js`/`remote.js`、`local-agents/`、`browser/`、`computer/`。

**浏览器 UI。** `src/client/index.js` 是插件的浏览器入口；`src/client/team-core/` 保存共享 store/actions。`src/client/` 下的一切由 `scripts/build-client.mjs` 打包进 `ds-bot/client.js`。该打包产物已提交，因此通过 Git 安装时无需构建步骤。

**桌面应用。** `app/engine/` 是纯 host 的 `dsbot-engine` 打包产物，负责提供 `app/ui/dist`；窗口加载 DS Bot 自己的前端，而不是 DSH Web 的前端。`app/src/` 是 Electron 主进程、首次运行/导入/迁移数据和更新；`app/ui/` 是渲染层。

其他顶层部分：`link/` — 端到端加密（Noise IK）中继与协议；`mobile/` — Expo 应用与浏览器远程导出；`browser-plugins/` — 可选的浏览器后端；`docker/` — 部署。插件的 `web-search.js` 是独立的 `auto` 搜索提供方。

**已决定的设计。** 修改行为前，先读 `docs/plans/` 中相关说明（索引在 `docs/plans/README.md`）和 `docs/vision.md`。界面工作还要读 `docs/design/ui-standard.md`。`docs/README.md` 有简短的中文架构概览，`CONTRIBUTING.md` 有路径表。

## 常用命令

插件命令在 `ds-bot/` 下执行。根目录没有 `package.json`；根目录的 `start.ps1` 用于在 Windows 上从源码启动桌面应用。

一次性初始化：

```sh
npm ci                    # 插件依赖和 esbuild
npm ci --prefix ../link   # 手机 link 的依赖（构建和一个测试需要）
npm run harness           # 按 dev/harness/package-lock.json 安装 @deepseek-ai/*
```

`DSH_HARNESS` 可让测试和 linter 指向另一份 DSH 安装或代码检出。测试台需要 `../deepseek-harness`（或 `DSH_HARNESS`）处的 DeepSeek Harness 检出，版本与 README 一致。

日常检查——以下三项全部通过才算完成：

```sh
npm run build                          # src/client → client.js
npm test                               # 单元测试；client.js 过期也会失败
node scripts/build-client.mjs --check  # 生成产物与 src/client 一致
npm run lint                           # oxlint
```

单个测试文件（使用 Node 内置测试运行器，无框架）：

```sh
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/about.test.js
```

在 Windows 上，完整套件可运行 `npm run test:windows`（较低并发）。本机有少量测试会因环境而非代码失败：创建符号链接的测试会报 `EPERM`，local-agent 测试会拒绝含空格的 Windows 可执行路径。判定为回归前，先确认是否属于这些情况。

冒烟测试——修改 `index.js` 或 `src/host/` 时必须运行：

```sh
CONTEXT_WINDOW=100000 CHECK_RATIO=0.45 dev/bench.sh smoke 3096 8796 reset && node dev/smoke.mjs smoke 3096
dev/bench.sh smoke 3096 8796 stop
```

`dev/bench.sh` 是 POSIX `sh`（Windows 上用 Git Bash/WSL），需要两个空闲端口。测试台数据保存在 `.dsh-test-<name>/`；mock 模型不需要 API key。

浏览器桥测试——修改 `src/host/browser/` 时必须运行：

```sh
npx playwright-core install --only-shell chromium   # 只需一次
npm run test:browser
```

桌面应用，在 `app/` 下：

```sh
npm ci
npm start          # 先构建 ui/dist，再启动 Electron
npm test
npm run pack       # dist-pack/win-unpacked、mac* 或 linux-unpacked
npm run dist       # 安装包/AppImage/deb/zip
npm run check-packed
```

修改 `ds-bot/` 后要在 `app/` 再执行一次 `npm ci`；当插件版本未变时，应用会保留一份插件快照。Windows 上从源码运行可用仓库根目录的 `.\start.ps1`，它会构建插件并把临时数据保存在 `.ds-bot-local/`。

已跟踪文件的隐私/密钥扫描（在仓库根目录，需要 `sh`）：

```sh
mkdir -p /tmp/ds-bot-tree && git archive HEAD | tar -x -C /tmp/ds-bot-tree && node scripts/scan.mjs /tmp/ds-bot-tree
```

## 仓库专用规则

1. **构建在 DSH 之上；绝不修改 DSH。** 使用文档化的插件 API 和文档化的应用入口。不要依赖 DSH 安装内部的任何文件。如果 DSH 缺少某项能力，停下来说明，而不是打补丁绕过。
2. **`ds-bot/client.js` 是生成文件。** 修改 `src/client/`，执行 `npm run build`，并同时提交两个文件。绝不手工编辑 `client.js`。
3. **不要创建并行的 UI 组件。** 在 `src/client/` 和 `app/ui/src/` 中，复用 `ds-bot/src/client/ui/` 的规范载体：`DynamicIsland`、`ActionCard`/`SettledCard`/`CardShell`/`CardDock`、`Slider`、`Dialog`、`PopoverMenu` 和 `controls.js`。不要新增手写卡片、顶部弹层/横幅、range 滑块、`role="switch"` 开关、原生 `<select>` 或手写模态对话框。颜色使用 `--bt-*` 变量，圆角使用允许的档位，动效弹簧来自 `motion.js`。由 `test/ui-architecture-guard.test.js` 和 `test/style-debt.test.js` 强制检查；移除已列出的历史偏差时，用 `node scripts/style-debt.mjs --write` 刷新清单。
4. **让测试远离真实数据。** 使用 mock 模型（`dev/mock-llm.mjs`）和 `.dsh-test-<name>/` 下的测试台数据。绝不要让测试指向 `~/.dsh`、桌面应用的数据或用户自己运行的 DSH。应用的导入只读取用户的 DSH，绝不写入那里。
5. **无密钥，无抄袭素材。** 绝不提交或打印 API key、token、cookie 或 `DSH_HOME` 内容。DS Bot 自身的界面必须是原创作品；它连接到的第三方产品可以使用其官方 logo，并列入 `NOTICE`。
6. **注释只解释非显而易见的原因**——隐藏约束、不变量或变通方案。不要叙述代码在做什么。

提交信息用英文、祈使句标题，正文写明原因。提交作者是提出需求的人；不要把 AI agent/bot 设为作者或提交者，也不要添加 AI `Co-authored-by` 行（人类 issue/想法的署名规则见 `CONTRIBUTING.md`）。
