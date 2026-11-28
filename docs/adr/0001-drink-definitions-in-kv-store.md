# 饮品定义由 skin 自管，存于 Decaid KV Store

EasyMode 的"饮品"（内置四款与"存为饮品"的产物）需要持久化，但 Decaid 的 Workflow 是机器级单例——只有"当前配方"，没有已保存列表的 CRUD。决定：饮品定义作为 EasyMode 的私有数据存入 Decaid 的 Key-Value Store，使用专属命名空间 `easy-mode`（KV 没有按 skin 的自动隔离，必须自占命名空间防撞键）；出杯时才组装为一次 Workflow 写入加状态/引导序列，用完即弃。

## Considered Options

- 每次从内置默认实时生成、不可自定义——否决：连"杯量、浓度微调"这类最基本的新手诉求都无处安放。
- 推动上游 decaid 增加 saved-workflows 列表 API，skin 只做消费方——否决：把新手 skin 绑在上游开发节奏上，协调成本高，且"饮品含引导步骤"超出上游配方的语义。

## Consequences

- KV 值需自带 `schemaVersion` 字段自管迁移，KV 本身无版本机制。
- 饮品数据存于 Decaid 侧 store，与 skin 安装目录分离，升级或重装 skin 不动数据。
- 上游将来若提供 saved-workflows，加一层迁移即可，不推翻本决定。
