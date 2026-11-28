# 用 Workflow extras 记录 Shot 的 EasyMode 身份

Decaid 自动保存 Shot，但 Shot 没有 EasyMode 饮品概念，且 `workflow.id` 会在宿主复制 Workflow 时重新生成。决定：同步时在 `workflow.context.extras["easy-mode"]` 写入带 `schemaVersion` 的来源、稳定饮品 id、饮品名快照和 Profile 内容 id；历史页同时核对 Shot 内嵌 Profile 的内容哈希，避免把其他 Skin 留下的旧身份误归给当前萃取。

## Considered Options

- **只写 `workflow.id`**——否决：宿主的 `Workflow.copyWith()` 未显式传 id 时会生成新 UUID，原生 Repeat 等路径不能保留它，不能作为稳定饮品身份。
- **只写 `workflow.name`**——否决：Workflow 是跨 Skin 共享单例，名称可被其他操作覆盖，也没有稳定 id；它只作为人读名称快照的补充。
- **EasyMode 萃取结束后在 KV 建立 Shot 映射**——否决：WebView 可能被后台卸载，其他 Skin 或原生页面产生的 Shot 也无法覆盖，容易漏记。

## Consequences

- 饮品同步写入 `source: "drink"`、`drinkId`、`drinkName`、`profileId` 和 `schemaVersion`；自由创作写入 `source: "free"` 及曲线身份，并显式清除旧饮品字段。`workflow.name` 同时写展示名，但不作为身份依据。
- extras 每次写入完整 EasyMode 对象，读回时先校验类型、范围和 `schemaVersion`；旧版本按迁移规则处理，非法数据不得参与归属。
- 历史页展示所有 Shot。只有 extras 中的饮品身份有效且 `profileId` 与 Shot 内嵌 Profile 重算哈希一致时才归属该饮品；自由创作明确标为自由创作，其余标为其他来源，不按时间猜测。
- Profile 哈希算法必须与 Decaid 的规范化 JSON + SHA-256 实现对拍。无法验证时降级为其他来源，不能猜测。
- 原生 Repeat 若保留同一 extras 和 Profile，则继续归属同一饮品；若 Profile 被换掉，哈希不匹配会阻止错误归属。
- Shot 中的饮品名是出杯时的快照，之后饮品改名或删除不改写历史。
