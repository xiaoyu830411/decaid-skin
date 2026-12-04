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

## worktree 合入与推送门槛

- 只要 `main` 包含尚未公开推送的 worktree 成果，无论通过 Fast-forward、普通 merge、rebase 或 cherry-pick 合入，都必须在 push 前完成本节的全部门禁。不得通过推送其他公开分支、tag 或发布包含该成果的 Release 绕过；worktree 场景不适用“先推送、以后补真机验证”的例外。
- 先核对合入基线、提交范围和完整 diff，检查实际行为及不相关改动；检查是否带入 `.claude/`、本地配置、密钥、私人邮箱或其他不应公开的内容。发现异常先停止并报告，不得擅自改写历史或覆盖既有改动。
- 必须依次取得真实通过结果：`npm test`、外层 `TZ=UTC npm test`、`npm run typecheck`、`npm run build` 和 `git diff --check`。真实日志必须保存到排他新目录，不得覆盖历史日志；任何一步失败都停止交付和 push，不得把定向测试、无修改重跑或 fixture 结果描述成全量／真机通过。
- 全部门禁通过后，生成排他命名的 `artifacts/easy-mode-<scope>-v<N>-review.zip` 供真机安装；每轮递增版本，不覆盖历史 review 包、验收目录或日志。ZIP 必须是可直接安装的 Decaid Skin：`manifest.json` 与 `index.html` 位于根目录，`assets/`、`images/`、`LICENSE`、`THIRD_PARTY_NOTICES.md` 完整，manifest id 与版本正确，不含 `.DS_Store`、`.claude/` 或无关文件。必须核对路径安全、CRC、独立 `unzip -t`、文件清单及与本次 `dist/` 的逐文件逐字节一致性，并在配套校验报告中记录文件数、字节数和 SHA-256。
- 交付时明确列出合入提交 SHA、ZIP 路径与 SHA-256、测试结果、已验证环境和未验证项。只有用户针对该提交与安装包明确回复“真机 review 通过”才算通过；一般性的“同意”“继续”或既有 fixture／模拟器结果不代替本次真机批准。批准绑定当时的提交 SHA 与 ZIP SHA-256；合入成果或构建输入之后如有变化，批准失效，必须重新执行门禁并生成新版 review 包。
- 真机 review 通过只解除本节的专项门禁，不自动授权 commit 或 push；仍须遵守“提交与授权”中的明确要求。获得推送授权前，远端 `main`、tag 和 Release 必须保持不变。

## 验证与诚实边界

- 如实区分验证级别：单元/组件测试、浏览器隔离 HTTP/WebSocket fixture 验收、Decaid `simulate=1` 联调、真实 Android 设备、真实手机扫码、真实局域网、真机（DE1）是不同级别，不得互相冒充。
- 未做真机验证时不得宣称真实机器功能已验收；报告必须明确列出已验证环境与未验证项。
- 生产 Chrome／隔离 HTTP/WebSocket fixture 的常规页面布局验收强制覆盖 `1024×720` CSS 内容视口，检查无横向溢出、关键内容不被遮挡；需要三语验收时采用三语 × `1024×720` 矩阵。`1024×720` 覆盖 `max-width: 1100px`、`max-height: 760px` 及 `(max-width: 1100px) and (min-width: 901px) and (min-height: 521px)` 中间横屏组合规则，用于筛查较窄、较矮视口及更大视口的常见布局风险。`1340×800` 是官方 DE1PRO 标配平板分辨率，仅作为目标参考；`844×390` 仅在专项小横屏验收时作为可选参考；`1440×900` 不再属于常规强制矩阵。`1024×720` 通过不得被描述为 `1340×800`、其他视口或真实 DE1PRO 已实际验收；jsdom 或未实际运行的视口结果不得冒充对应验收通过。历史验收记录不追溯改写。
- 不得修改官方 Decaid App 本体，也不得把"安装插件"当作实现产品需求的手段。
- 测试可以使用真实 API 响应 fixture；产品运行路径不得使用原型模拟数据或硬编码测量值，不得用假状态、假成功反馈补齐界面。

## 文档语言

- README 提供简体中文（默认）、繁體中文、English 三个版本，内容保持等价。
- CONTEXT.md、docs/DESIGN.md、docs/IMPLEMENTATION-PLAN.md 与 docs/adr/ 目前仅中文，新增或修订内容沿用中文，不声称已有翻译。
