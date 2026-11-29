# EasyMode

**简体中文** | [繁體中文](./README.zh-Hant.md) | [English](./README.en.md)

面向新手的 Decent 咖啡机 Skin（manifest id `easy-mode`）：封面流选饮品、冲煮头实体按钮出杯，家人无需懂参数。

## 功能概览

- 封面流横滑选饮品：停稳后配方自动同步到咖啡机，按冲煮头实体按钮出杯，主页没有"开始"按钮
- 三步饮品向导：基本信息 → 配方参数与粉碗 → 选择萃取曲线，支持多语言饮品内容
- 自由创作：真实 DE1 v2 曲线的结构化多阶段编辑器与曲线库管理
- 萃取历史：真实 Shot 记录、交互曲线、阶段报告与分享
- 热水、蒸气、冲煮头冲洗的参数设置与水箱水位显示
- 系统设置与两秒长按休眠；界面语言为简体中文、繁體中文、English

## 运行宿主与边界

EasyMode 是运行在官方 Decaid App（Flutter 宿主）内的网页 Skin，通过宿主提供的 REST 与 WebSocket API 与 DE1 咖啡机及蓝牙设备通信。本项目不修改官方 Decaid App，也不以安装插件作为产品需求。

本仓库自包含：克隆、构建与测试不需要任何兄弟仓库。

## 开发

需要 Node 22 与 npm。

```bash
git clone https://github.com/xiaoyu830411/decaid-skin.git
cd decaid-skin
npm ci               # 按 package-lock 干净安装（与 CI 一致）
npm run dev          # 浏览器开发预览
npm test             # vitest 单次运行（TDD 红-绿-重构）
npm run test:watch   # vitest watch 模式
npm run typecheck    # tsc --noEmit
npm run build        # tsc --noEmit + vite build → dist/（含老 WebView legacy 产物）
npm run preview      # 本地预览 dist/ 构建产物
```

## 构建产物与安装到 Decaid

`npm run build` 的输出为 `dist/`。两种现有安装方式：

1. **Live-edit**：Decaid 设置 → "Live-edit from folder..." 指向 `dist/`（即改即看）
2. **ZIP 安装**：进入 `dist/` 后压缩其内部内容（确保 `manifest.json` 位于 ZIP 根目录），Decaid → Launcher → Skins → Install skin → 选择 ZIP

## 测试、构建与 CI

- 测试：vitest + jsdom + Testing Library；遵循 TDD 红-绿-重构，提交前必须全绿。
- 构建：`npm run build`（类型检查 + Vite 生产构建，含 legacy 产物）。
- CI：GitHub Actions（`.github/workflows/build.yml`）在 main 分支推送与 Pull Request 上执行 `npm ci`、`npm test`、`npm run build`，并把 `dist/` 打成 `easy-mode.zip` 构建产物。
- 验证状态：自动化测试与浏览器隔离 HTTP/WebSocket fixture 验收均有执行；维护者已报告当前功能集通过一轮真机 review，但这不代表所有机型和场景均已覆盖。Decaid `simulate=1`、真实手机扫码与局域网下载未单独确认；各发布安装包均需按其提交与 SHA-256 单独验收。

## 文档

- 设计共识：[docs/DESIGN.md](./docs/DESIGN.md)
- 逐页实现计划：[docs/IMPLEMENTATION-PLAN.md](./docs/IMPLEMENTATION-PLAN.md)
- 领域术语：[CONTEXT.md](./CONTEXT.md)
- 架构决策：[docs/adr/](./docs/adr/)
- AI 协作规范：[AGENTS.md](./AGENTS.md)

注：DESIGN、IMPLEMENTATION-PLAN、CONTEXT 与 ADR 目前仅提供中文版本，未翻译。

## 许可

本项目以 [MIT 许可证](./LICENSE)发布。安装包内同时包含 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`。

## AI 辅助开发

本项目使用 AI 辅助开发。使用 Claude Code、Codex、Copilot 或其他 AI 工具继续开发时：

1. 在工具中打开本仓库，并明确要求它先阅读 [AGENTS.md](./AGENTS.md)；该文件是工具无关的统一规则。
2. 让它按需阅读 `CONTEXT.md`、`docs/DESIGN.md`、`docs/IMPLEMENTATION-PLAN.md` 和相关 ADR，再确定修改范围与公开测试接缝。
3. 每次给一个边界清晰的任务，要求遵守 TDD、提供真实测试输出并区分 fixture 与真实设备验证；由你 review 通过后，再授权提交或推送。

### 推荐的项目启动提示词

将下面内容复制到已打开本仓库的新 AI 会话，并替换最后一行的任务占位：

```text
你正在接手 EasyMode（decaid-skin）仓库。先不要修改源代码或文档，按以下顺序开始：

1. 阅读 AGENTS.md，并把它作为唯一协作基线；再按需阅读 README.md、CONTEXT.md、docs/DESIGN.md、docs/IMPLEMENTATION-PLAN.md 和 docs/adr/ 中与本任务相关的决策。
2. 检查当前分支、工作树和可用脚本，保护现有改动。按 README 准备 Node 22 与依赖，运行 npm test 和 npm run typecheck 取得基线；如失败，报告真实输出，不要把它描述为通过。
3. 复述本次任务，列出建议的修改范围、公开测试接缝和实施步骤。如有多种方案或需求空白，先向我提问；等我确认后再实施。
4. 每次只做一个边界清晰的垂直切片，严格先写公开接缝上的失败测试，再做最小实现转绿。外部数据必须先校验，关键路径保留分级日志，不得静默吞掉错误。若任务包含页面，每完成一个页面先交给我 review。
5. 完成后运行相关测试、全量 npm test、npm run typecheck 和 npm run build，提供真实结果与未验证范围；fixture 或模拟器结果不得描述成真机验证。
6. 先交给我 review。只有明确 review 通过或我明确授权后才能提交；未经单独授权，不 push、不创建 tag、不发布 Release。

【本次任务：在这里填写一个边界清晰的任务】
```
