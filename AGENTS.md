# AGENTS.md — AI 协作规范

本文件是所有 AI 编码助手（Claude Code、Codex、Copilot 等任何工具）的统一规范基线，与具体工具无关。开始任何工作前必须阅读并遵循本文件；各工具自己的配置文件（如 CLAUDE.md）只做指向，不另立规则。

## 项目速览

- EasyMode：面向新手的 Decent 咖啡机 Skin，manifest id `easy-mode`；技术栈 Vite + React + TypeScript，测试用 vitest。
- 运行宿主：官方 Decaid App（Flutter）。Skin 经宿主 REST/WebSocket API 与 DE1 咖啡机及蓝牙设备通信；不修改官方 App，不以安装插件作为产品需求。
- 环境：Node 22 与 npm。常用命令：`npm ci`、`npm run dev`、`npm test`、`npm run test:watch`、`npm run typecheck`、`npm run build`、`npm run preview`（详见 [README.md](./README.md)）。

## 项目内参考（自包含）

本仓库自包含，克隆、构建、测试不依赖任何兄弟仓库。当前开发的统一参考：

- 领域术语：[CONTEXT.md](./CONTEXT.md)
- 设计共识：[docs/DESIGN.md](./docs/DESIGN.md)
- 逐页实现计划与 review 门槛：[docs/IMPLEMENTATION-PLAN.md](./docs/IMPLEMENTATION-PLAN.md)
- 架构决策：[docs/adr/](./docs/adr/)
- 宿主 API 客户端边界与数据校验：[src/decaid/](./src/decaid/)

早期开发曾参考两个 sibling 仓库（Decaid 宿主仓库与 decaid-skin-prototype 原型仓库）；相关结论已沉淀为上述仓库内文档，这些外部仓库不再作为当前开发的前置条件。

## 代码规则

### TDD（红-绿-重构）

- 所有代码遵循 TDD 红-绿-重构循环：先写会失败的测试（红）→ 写最小实现使其通过（绿）→ 在绿灯下重构。
- 禁止先写实现后补测试。
- 测试不全绿不得提交；报告结果时给出真实测试输出，不做无证据断言。

### 日志

- 代码需有足够日志用于事后排查：关键路径（状态迁移、REST/WebSocket 调用与结果、KV 读写）必有日志。
- 日志分级 debug/info/warn/error。
- 错误必须带上下文（参数、机器状态），禁止静默吞异常。

### 设计原则

- 高内聚低耦合、单一职责、开闭原则（对扩展开放、对修改关闭），模块按可扩展的边界划分。
- 共享逻辑由真实消费者驱动，不为未来页面预建空抽象。

### 安全设计

- 一切外部数据——Decaid API 响应、WebSocket 帧、KV Store 读回值（含 schemaVersion 迁移后的旧数据）、用户输入——必须做类型与范围校验、边界验证后再使用；默认不信任任何来自网络或存储的数据。

## 提交与授权

- 必须获得用户明确 review 通过或同意提交后才提交；未经授权不得 commit 或 push。
- 每个交付单元独立提交，提交只包含该单元及其必要共享能力、测试和文档更新。

## 验证与诚实边界

- 如实区分验证级别：单元/组件测试、浏览器隔离 HTTP/WebSocket fixture 验收、Decaid `simulate=1` 联调、真实 Android 设备、真实手机扫码、真实局域网、真机（DE1）是不同级别，不得互相冒充。
- 未做真机验证时不得宣称真实机器功能已验收；报告必须明确列出已验证环境与未验证项。
- 不得修改官方 Decaid App 本体，也不得把"安装插件"当作实现产品需求的手段。
- 测试可以使用真实 API 响应 fixture；产品运行路径不得使用原型模拟数据或硬编码测量值，不得用假状态、假成功反馈补齐界面。

## 文档语言

- README 提供简体中文（默认）、繁體中文、English 三个版本，内容保持等价。
- CONTEXT.md、docs/DESIGN.md、docs/IMPLEMENTATION-PLAN.md 与 docs/adr/ 目前仅中文，新增或修订内容沿用中文，不声称已有翻译。
