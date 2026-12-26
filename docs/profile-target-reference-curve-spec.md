# Profile 计划目标参考曲线：需求与技术实现规格（EasyMode 1.3.0）

## 1. 文档目的与状态

本文档记录 EasyMode **1.3.0** 已实现并经用户确认的“三类曲线与计划目标预览”契约、**1.3.2** 仅右移范围箭头的后续修订、**1.3.3** 整杯实际总时长修复及其验收失败、**1.3.4** 恢复 1.2.2 实时计时主路径的修订、**1.3.5** 自由创作与曲线编辑器计划目标改为不透明实线的修订，以及 **1.3.6** 换泵计划目标的连续展示几何、**1.3.7** 自由创作完整曲线无遮挡的布局修订。上述 1.3.1–1.3.7 均为内部 review 迭代编号，对外发布版本统一为 **1.3.0**；本文取代早期与具体皮肤无关的通用草案。页面与视觉基线见 [DESIGN.md](./DESIGN.md)，逐页交付与 review 门槛见 [IMPLEMENTATION-PLAN.md](./IMPLEMENTATION-PLAN.md)，领域术语见 [CONTEXT.md](../CONTEXT.md)。

- 技术栈固定为 **Vite + React + TypeScript + 手写 SVG**，不引入 uPlot、ECharts 等第三方图表库，不修改官方 Decaid 后端。
- 当前对外发布版本为 **1.3.0**，最新内部修订编号为 **1.3.7**。1.3.0 三系列、1.3.0 双向滑动及 1.3.2 箭头右移的验证记录仅作历史证据；既有 1.3.1 间距记录采用缩窄曲线视口的方案，已被用户明确否定，不作为当前交付。1.3.3 虽通过本地门禁与 Chrome fixture，但用户实际验收时实时曲线已推进而顶部时长显示 `--`，该版本验收失败并停止交付。1.3.4 保留整杯含预浸与历史指标修复，同时恢复 1.2.2 的 `shotTiming.startedAt → stoppedAt／当前 snapshot.timestamp` 实时主路径，用户随后反馈时间 bug 已修复。1.3.5 仅将自由创作与曲线编辑器 `PlanChart` 的压力、流量、温度计划目标及对应图例线样改为不透明实线。1.3.6 保留原始 `PlanSeries` 的非活动通道 `null`，另以不可变派生展示几何连接换泵：fast 使用同刻零轴阶跃，smooth 使用新阶段内双通道斜坡；首步活动几何、单泵空通道、各页面线型、实际值和机器目标缺值断段不变。1.3.6 经用户 review 通过后提交为 `6f203e9`。1.3.7 只修复自由创作详情完整曲线被临时参数遮挡的问题，源提交为 `2084b7c`；1.3.6 与 1.3.7 已随本次 --no-ff 合并提交合入 `main`，等待用户针对1.3.0 最终提交与 merge-v3 review 包明确回复真机 review 通过后，方可 push 与发布。
- 本轮遵循 TDD 红-绿-重构；全量门禁与生产 Chrome 隔离 HTTP/WebSocket fixture 浏览器验收由主代理统一执行，1.3.7 验收矩阵见第 14 节。Decaid `simulate=1`、真实 Android 设备与真实 DE1 尚未验证，不以单元测试或 fixture 结果冒称通过。

## 2. 背景与三类曲线

仅依赖机器快照绘制目标时，目标线只能随快照逐帧延伸，萃取前无法看到完整步骤，也无法区分“Profile 计划怎样执行”“机器此刻采用什么目标”“传感器实际测到什么”。机器快照中的 `targetPressure`、`targetFlow` 只是当前帧设定值，一个快照只能形成曲线上的一个点，不能替代完整计划预览。

| 系列 | 数据来源 | 表达语义 | 时间跨度 |
| --- | --- | --- | --- |
| 实际曲线 | 机器与电子秤真实样本（`/ws/v1/machine/snapshot`、`/ws/v1/scale/snapshot` 或 Shot `measurements`） | 本杯实际测量到的压力、流量、冲煮头温度、出杯流速 | 随真实样本延伸，覆盖首帧至结束的全部实际时间 |
| 计划目标曲线 | 由 `Profile.steps` 本地展开的完整名义计划 | 该 Profile 计划怎样执行（不预测提前退出或动态控制） | 固定覆盖计划名义总时长，首帧冻结后不随外部修改变化 |
| 机器实时目标曲线 | 机器快照逐帧上报的 `targetPressure`、`targetFlow` | 机器在该时刻实际采用的目标设定值 | 随机器快照逐帧延伸，不包含未来计划 |

设计上结合 Passione 的完整步骤展开思路与 Decent Slate 的快照目标短虚线表达，但代码、校验与视觉均按 EasyMode 自身契约实现，不复制外部皮肤代码或图表库。

## 3. 目标与非目标

### 3.1 目标

- 创建、选择、编辑或加载 Profile 后，无需连接真实机器即可检查完整计划压力、流量、温度、步骤时长与过渡方式。
- 主页、饮品向导、自由创作与曲线编辑器提供各自语境下的计划预览。
- 萃取开始后，在同一时间原点与坐标系中对照计划目标、机器实时目标与实际测量曲线。
- 提前换步、延迟、手动跳步或萃取超时时，保留计划与实际执行的差异，不移动、不拉伸、不重算本次萃取计划。
- 萃取完成态与历史详情支持在实际范围与完整计划视图之间切换，分享 PNG 跟随当前视图。
- 复用现有 Decaid REST/WebSocket 与 Shot 接口，不新增后端能力。

### 3.2 非目标

- 历史上一杯实际曲线的 ghost 叠加。
- 粉饼阻力、泵惯性或水路物理模拟。
- 对 `exit`、`step.weight`、目标液重或手动跳步触发时间的预测。
- 动态拉伸或重排计划曲线以迎合实际换步时间。
- 使用虚构快照、补零或旧曲线填补缺失或非法数据。
- 目标重量水平参考线。
- 机器实时目标温度曲线（大图只包含计划温度与实际温度）。
- 通过图例切换系列显隐（所有实际存在的系列默认显示，图例只作解释）。

> 注：早期草案将“修改历史详情页”列为非目标，本版已明确纳入范围——萃取完成态与历史详情均接入三类曲线、范围切换与分享跟随。

## 4. 术语

| 术语 | 含义 |
| --- | --- |
| 计划目标曲线 | 由一份 Profile 的全部 `steps` 展开的完整名义目标 |
| 机器实时目标曲线 | 机器快照逐帧上报的 `targetPressure`、`targetFlow` 等当时设定值 |
| 实际曲线 | 机器与电子秤在 Shot 中测得的真实数值 |
| 本次萃取计划（`shotPlan`） | 首个有效萃取帧到达时冻结的不可变 `PlanSeries`，本杯期间不被外部 Profile 变化替换 |
| 曲线时间原点 | 本杯首个有效 `preinfusion` 或 `pouring` 机器样本；无 `preinfusion` 时取首个 `pouring` |
| 实际范围（`actual`） | 由本杯真实机器/秤样本与停止时刻决定的显示范围，不以计划总时长为下限 |
| 完整计划视图（`fullPlan`） | 覆盖完整名义计划时长，同时保留超出计划的全部实际样本的显示范围 |

## 5. 预览入口与数据源

### 5.1 预览入口

1. **主页当前饮品**：配方信息区使用紧凑 `ProfileSparkline`，仅绘制计划压力与计划流量，无坐标轴、无刻度、无图例。
2. **饮品创建/编辑向导第③步**：每张曲线卡片使用其自身的 Profile 渲染紧凑 Sparkline，不共用当前选中项数据。
3. **自由创作详情**：使用 `PlanChart`（内部复用 `ShotChart`）展示带坐标轴、刻度、图例与计划温度的完整计划图。
4. **曲线编辑器第②步**：在阶段卡片上方常驻未保存 draft 的完整计划预览，编辑步骤字段后即时刷新，无需保存或上传。

### 5.2 各入口数据源

- **主页 / 自由创作**：使用当前选中 Profile，并叠加本杯临时温度覆盖。自由创作大图在本杯温度被覆盖时按覆盖后的各阶段温度展开计划温度；主页 Sparkline 仅绘制压力/流量，其几何不受温度覆盖影响。
- **饮品向导**：各曲线卡片自己的 Profile。
- **曲线编辑器**：编辑器本地未保存 draft。
- **实时萃取**：只使用**首个有效萃取帧之前已经成功取得的宿主 Workflow**（`GET /api/v1/workflow`）。若首帧到达时 Workflow 仍在途、读取失败或校验无效，则本杯无计划：后续到达的 Workflow 不迟到补出，也不回退到旧本地 Profile；实际曲线与机器实时目标仍正常绘制。
- **萃取完成态**：沿用本杯首帧冻结的计划与已采集的真实样本，不用后续 Workflow 或当前曲线库替换；分享读取本杯 Shot 的完整记录。
- **历史详情**：使用 Shot 内嵌的记录时 Profile 与 `measurements`（`GET /api/v1/shots/{id}`），不读取当前曲线库。

## 6. 时间基准与视图范围

### 6.1 曲线时间原点与顶部萃取时长

- 图表 0 秒为**本杯首个有效 `preinfusion` 或 `pouring` 机器样本**；没有 `preinfusion` 时，首个 `pouring` 为 0 秒。`preheating` 不建立新一杯原点，也不推进 `reachedFrame`。
- 顶部“萃取时长”表示整杯实际总时长，包含 `preinfusion`、全部 `pouring` 阶段与阶段间实际耗时，不含 `preheating`。例如 **5 秒预浸 + 20 秒注水**：顶部萃取时长为 **25 秒**，图表实际时间范围约为 **25 秒**。
- 1.3.4 恢复用户确认可用的 **1.2.2 实时计时主路径**：`shotState.state='pouring'` 即建立 `shotTiming.startedAt`，包括 `machineSubstate='preinfusion'`；无该事件时，首个带有效时间戳和 `profileFrame` 的 preinfusion/pouring 机器快照也可建立起点。顶部由当前机器 `snapshot.timestamp` 推进，不再从 `firstPlottedFrame` 反推起点；图表 0 秒仍只由真实机器样本决定，shotState 不移动图表原点。
- 实时／完成态以首个真实 `stop/abort/terminal` 决策锁定结束；权威起止不可用或没有停止事件时，回退最后一个有效 preinfusion/pouring 机器样本所形成的真实跨度。历史同样使用最后一个有效萃取机器样本；晚到的 `pouringDone`、非萃取帧与秤帧均不延长顶部时长。
- 保留整数秒向下取整；没有有效实际样本或可用时间时显示 `--`，仅一帧有效样本显示 `00:00`。任何情况都不使用 Profile 计划总秒数冒充实际总时长。
- 机器与秤样本只减去该原点，保留真实相对偏移；不合成 `(0, 0)` 测量点，不把较晚秤帧回填到 0 秒，不插值。

### 6.2 时钟模式

- 首帧优先使用宿主快照 `timestamp` 建立原点，并将该杯时钟模式固定为宿主时间；后续帧以 `snapshot.timestamp - originTimestamp` 计算 `elapsedMs`。
- 首帧缺少有效 `timestamp` 时，整杯固定使用浏览器本地单调时钟（`performance.now()`）增量。
- 若整杯使用宿主时间而中途某帧缺少或带有非法 `timestamp`，则从上一帧 `elapsedMs` 起按本地单调时钟增量推进，**不混用浏览器墙钟与设备墙钟**。
- `elapsedMs` 全程单调不减、不倒退；不根据 `profileFrame` 或计划步骤时长推算实际时间；重复时间戳可保留用于阶跃。

### 6.3 `actual` / `fullPlan` 视图规则

| 场景 | 默认/可用视图 | 横轴范围规则 |
| --- | --- | --- |
| 萃取前、运行中等待首个有效萃取帧 | `fullPlan` | 覆盖完整计划名义时长 |
| 运行中（已有有效萃取帧） | `actual`（不提供切换） | 由真实机器/秤样本及 shotState 停止时刻决定，**不以计划总时长为下限**，不向上取整到整秒或下一刻度 |
| 萃取完成态 | 默认 `actual`，可切 `fullPlan` | `actual` 取实际最晚时间；`fullPlan` 取 `max(计划总时长, 实际最晚时间)` |
| 历史详情 | 默认 `actual`，可切 `fullPlan` | 同完成态，基于持久化 Shot 的 `measurements` 与内嵌 Profile |
| 完成态/历史无实际样本但内嵌 Profile 有效 | 仅显示 `fullPlan`，不显示返回箭头 | 覆盖记录时 Profile 完整名义时长 |
| 无实际样本且无有效计划 | 显示“无曲线数据”，不显示箭头 | 无可切换目标 |

- 切换状态**每杯/每个 Shot 独立且不持久化**；开始新一杯或切换历史 Shot 时恢复 `actual`（无实际样本时回退 `fullPlan`）。
- 实际萃取超过计划总时长时，`actual` 与 `fullPlan` **都保留全部实际样本**；计划曲线仍在原定终点结束。
- 切换只改变坐标域与绘图区裁切，**不改写、不拉伸、不重算计划或实际数据**。超出当前视图的曲线段裁切在绘图区（`x=40…960`）内，目标数据本身不截断或改写。

### 6.4 右缘箭头与双向覆盖动画

1. **入口范围**：只替换萃取完成态、普通历史详情与历史应用内全屏的旧文字按钮；运行中、自由创作、编辑器、向导及其他仅计划预览页面不增加箭头。
2. **视觉与可访问性**：`actual` 显示裸 `<`；`fullPlan` 显示裸 `>`，均垂直居中。无文字按钮、边框或常驻底色，透明触控区至少 `64×64`；保留键盘操作、焦点反馈以及简中“显示完整计划／返回实际范围”、繁中“顯示完整計劃／返回實際範圍”、英文“Show full plan／Return to actual range”。1.3.2 起，图标与整个触控区从原右缘位置向右移动 16px，允许超出曲线区域右边界；ShotChart、曲线视口的大小和位置不变，不通过缩窄视口或移动曲线制造间距。
3. **进入**：从 `actual` 点击 `<` 后，以目标范围独立渲染完整计划层，整层从 `translateX(100%)` 平滑到 `0`，约 `280ms`，覆盖保持静止的实际层。
4. **退出**：从 `fullPlan` 点击 `>` 后，完整计划层从 `0` 平滑到 `translateX(100%)`，约 `280ms`，逐渐露出保持静止的实际层；结束后卸载完整计划层。
5. **整图移动**：曲线、网格、坐标刻度、阶段线作为完整图表层移动；标题、图例、指标、阶段卡、单位、时刻回读与箭头固定。ShotChart 时间映射仍为纯渲染函数，不通过插值伪造中间曲线几何。
6. **锁定与无障碍**：动画期间箭头暂时禁用，连续点击不排队；两层均关闭指针与键盘交互，非目标层使用 `aria-hidden` 与 `inert`，避免同时读取或聚焦两张图。`onAnimationEnd` 后只保留目标层，并有定时兜底；旧事件只能结束其所属动画。
7. **减少动态效果**：监听 `prefers-reduced-motion: reduce` 及偏好变化；启用时直接切换，不创建滑动中间层，进行中的动画立即结束到目标范围。
8. **不可用隐藏**：`actual` 无有效计划时不渲染 `<`；`fullPlan` 无实际样本可返回时不渲染 `>`；两者皆无保留“无曲线数据”，不得显示置灰禁用箭头。
9. **中断**：开始切换即清除当前时刻回读。动画期间换 Shot 或开始新一杯，立即取消旧动画、旧层与定时器，恢复该记录默认范围；旧事件与迟到回调不得覆盖新记录。
10. **分享**：分享状态在切换开始时即为目标范围；PNG 始终通过静态 ShotChart 独立导出最终选择，不读取页面动画 DOM，不导出中间帧；Shot JSON、Profile JSON 与分享引用校验不变。

## 7. 计划目标数据模型与生成算法

### 7.1 不可变 `PlanSeries`

```ts
interface PlanSeries {
  readonly timeMs: readonly number[]
  readonly pressure: readonly (number | null)[]
  readonly flow: readonly (number | null)[]
  readonly temperature: readonly (number | null)[]
  readonly totalDurationMs: number
  readonly stepMarkers: readonly StepMarker[]
}

interface StepMarker {
  readonly index: number
  readonly startMs: number
  readonly endMs: number
  readonly pump: 'pressure' | 'flow'
  readonly transition: 'fast' | 'smooth'
  readonly label: string | null
}
```

要求：

- 所有通道数组与 `timeMs` 等长；返回值及内部数组、标记均 `Object.freeze`。
- 非活动控制通道写 `null`，表示该阶段未控制此通道，不表示数值零；该原始缺值语义不由展示连接改写。
- `totalDurationMs` 等于所有有效步骤名义时长之和；`stepMarkers` 在展开时一并计算，并把 `transition` 规范化为 `'smooth'` 或 `'fast'`，供冻结计划独立派生换泵展示几何。
- 仅在 Profile `steps` 引用变化或首帧冻结时重新展开，不在每帧快照中重算。

### 7.2 字段级校验（禁止补零）

`buildPlanSeries(steps)` 执行严格校验：

- `steps` 缺失或为空数组时返回 `null`。
- 任一阶段缺失、`pump` 不是 `'pressure'`/`'flow'`，或 `seconds`、`temperature`、当前活动泵目标值（`pressure` 或 `flow`）不是有限数、超出 `PROFILE_FIELD_LIMITS` 对应范围时，**整体返回 `null`**。
- **禁止使用 `finiteOrZero` 将非法数值补零**：非法输入不产生零线，也不沿用上一份有效曲线。

### 7.3 展开规则

- 每个阶段生成起点与终点两个采样点，`fast` 与 `smooth` 均无需高密度插值。
- `fast`：起点直接取本步目标值，形成阶跃；未识别的 `transition` 按 `fast` 处理。
- `smooth`：同泵模式下从上一阶段目标值线性过渡到本步目标值；首个阶段或跨泵模式切换时从 `0` 过渡，不沿用另一泵通道数值。
- 温度：首个阶段直接取本步温度；后续 `smooth` 阶段在上一有效温度存在时从上一温度过渡，否则直接取本步温度，不从 0°C 生成无意义斜坡。
- `exit`、`step.weight`、`limiter`、Profile 级目标重量/容量等动态条件不改变名义计划几何，其实际执行结果由机器实时目标与实际曲线体现。

### 7.4 参考伪代码

```ts
function buildPlanSeries(steps: readonly ProfileStep[] | null | undefined): PlanSeries | null {
  if (!steps || steps.length === 0) return null

  const timeMs: number[] = []
  const pressure: (number | null)[] = []
  const flow: (number | null)[] = []
  const temperature: (number | null)[] = []
  const stepMarkers: StepMarker[] = []

  let elapsedMs = 0
  let previousPump: 'pressure' | 'flow' | null = null
  let previousTarget = 0
  let previousTemperature: number | null = null

  for (const [index, step] of steps.entries()) {
    if (!step || (step.pump !== 'pressure' && step.pump !== 'flow')) return null
    if (!inLimits(step.seconds, 'seconds') || !inLimits(step.temperature, 'temperature')) return null
    const target = step[step.pump]
    if (!inLimits(target, step.pump)) return null

    const durationMs = step.seconds * 1000
    const smooth = step.transition === 'smooth'
    const startTarget = smooth ? (previousPump === step.pump ? previousTarget : 0) : target
    const startTemperature = smooth && previousTemperature !== null
      ? previousTemperature
      : step.temperature

    timeMs.push(elapsedMs, elapsedMs + durationMs)
    pressure.push(step.pump === 'pressure' ? startTarget : null, step.pump === 'pressure' ? target : null)
    flow.push(step.pump === 'flow' ? startTarget : null, step.pump === 'flow' ? target : null)
    temperature.push(startTemperature, step.temperature)
    stepMarkers.push(Object.freeze({
      index,
      startMs: elapsedMs,
      endMs: elapsedMs + durationMs,
      pump: step.pump,
      transition: smooth ? 'smooth' : 'fast',
      label: typeof step.name === 'string' ? step.name : null,
    }))

    elapsedMs += durationMs
    previousPump = step.pump
    previousTarget = target
    previousTemperature = step.temperature
  }

  return Object.freeze({
    timeMs: Object.freeze(timeMs),
    pressure: Object.freeze(pressure),
    flow: Object.freeze(flow),
    temperature: Object.freeze(temperature),
    totalDurationMs: elapsedMs,
    stepMarkers: Object.freeze(stepMarkers),
  })
}
```

### 7.5 换泵派生展示几何（1.3.6）

`buildPlanDisplaySeries(plan)` 只读取已生成、可能已冻结的 `PlanSeries` 及其 `stepMarkers`，返回新的不可变展示对象；压力与流量使用新数组，时间、温度、标记和总时长复用原始不可变引用。原始 `buildPlanSeries` 结果、Profile、Shot 与冻结计划均不被修改，派生过程也不读取后来可能变化的外部 `steps`。

- **fast 换泵**：旧通道在上一阶段终点与同刻新阶段起点之间竖直降到 `0`；新通道在同刻由展示零点竖直升到本步目标。换泵后的非活动期间沿零轴展示。
- **smooth 换泵**：旧通道在新阶段内从上一活动目标斜坡降到 `0`，新通道同时从 `0` 斜坡升到目标；换泵后的非活动期间沿零轴展示。
- **首步与单泵边界**：首步活动通道几何不变；从未激活的另一条通道仍全为 `null`，单泵 Profile 不新增零线。某通道首次以 fast 激活时只补换泵边界的展示零点；首次以 smooth 激活时保留原始 `0 → target` 起点，均不补出首步之前的整段零线。
- **合法零目标**：活动目标 `0 bar` 是有效值；派生零轴只解决视觉连续性，不把“活动目标为 0”与“非活动展示零轴”伪装成不同的机器事实，也不为此新增图例。
- **不改变名义计划**：同泵几何、温度、总时长、limiter／exit／重量／容量规则不变；不预测限制器或实际换步。实际曲线与机器实时目标不使用该派生数组。
- **异常降级**：展示数组长度与步骤标记不一致，或活动起止点不是有限数时返回 `null`，不伪造展示曲线。

主页／向导 Sparkline 与共享 `ShotChart`（自由创作、编辑器、实时、完成态、历史及 PNG）均把派生展示对象传给同一 `planPath`；`planPath` 对前导 `null` 与其他非法点的保护仍保留。各页面既有线型和透明度不变。

### 7.6 自由创作无滚动图表布局（1.3.7）

自由创作详情的图表区域必须使用内容最小高度参与 Grid 行计算，右栏本身不滚动；图表 SVG 自动占用剩余高度，后续“本杯临时参数”不得覆盖曲线、坐标轴或时间刻度。只调整自由创作作用域内的 CSS 显示高度，不改 `PlanSeries`、路径 `d`、`viewBox`、线型或编辑器工作区的既有滚动行为。

- 常规桌面（包括 `1024×720`、`1340×800`）的 SVG／临时参数最小高度分别为 `150px`／`138px`；临时参数的英文换行和错误提示可自然增高，曲线让出空间。
- `901–1100px` 宽、`521–640px` 高的较矮中间横屏分别为 `96px`／`96px`；隐藏临时参数辅助说明并缩小非交互间距，保留全部参数、粉水比、现有滑杆和 64px 触控区。
- 既有紧凑布局的曲线下限为 `96px`；高度不超过 `520px` 时降为 `48px`，临时参数保持 `96px`，介绍收起只留一行，并压缩标题、图例和 Grid 的非交互垂直间距。
- 长介绍主动展开后固定占用收起时的头部高度，介绍文本自身纵向滚动；展开按钮仍为绝对定位，不增加一行并挤压图表。切换 Profile 后恢复收起。
- 右栏使用 `overflow:hidden`，不得以自动 `scrollIntoView` 或滚动右栏冒充完整可见。底栏与全部操作保持在视口内并可命中。
- `844×390` 专项只承诺默认三参数与三个滑杆展开状态；多行错误、长保存提示与长介绍展开的组合不在该极矮视口的通过范围内。常规视口仍须覆盖这些内容的自然增高与无遮挡。

浏览器验收必须读取真实矩形，至少断言 `overview.bottom <= temporary.top`、SVG 与最后时间刻度底边不超过临时参数顶边、SVG 达到当前档位最小高度、右栏 `scrollHeight <= clientHeight + 1` 且 `scrollTop === 0`、底栏按钮中心可命中。只检查路径非空、SVG 中心点可命中或 DOM 存在不算完整曲线可见。

## 8. 视觉规范

### 8.1 通道颜色与线型

同一物理通道的三类曲线共用通道色，仅通过线型与透明度区分，不再使用共用灰蓝 `--chart-target`：

| 通道 | CSS 变量 | 色值 |
| --- | --- | --- |
| 压力 | `--chart-pressure` | `#c86b7c` |
| 流量 | `--chart-flow` | `#258fb8` |
| 温度 | `--chart-temperature` | `#8e7b6d` |
| 出杯流速 | `--chart-output` | `#219878` |

| 系列 | 线型 | 透明度 | 说明 |
| --- | --- | --- | --- |
| 实际曲线 | 实线（无 dash） | `1` | 随真实样本逐帧延伸 |
| 计划目标（自由创作与曲线编辑器 `PlanChart`） | 同通道色实线（无 dash） | `1` | 1.3.5 起独立计划预览使用不透明实线，图例线样同步 |
| 计划目标（主页／向导、实时／完成态／历史及 PNG） | 同通道色长虚线 `stroke-dasharray="10 6"` | `.32` | 保持原契约，固定完整名义计划 |
| 机器实时目标 | 同通道色短虚线 `stroke-dasharray="4 5"` | `.75` | 随机器快照逐帧延伸 |

### 8.2 系列范围、图例与阶段竖线

- 大图包含实际压力/流量/温度/出杯流速、计划压力/流量/温度、机器实时目标压力/流量；**不包含机器实时温度**。
- Sparkline 仅包含计划压力与计划流量，无轴、无刻度、无图例。
- **所有实际存在的系列默认全部显示**；图例只解释通道（流量、压力、`°C`、出杯流速）与系列含义（**实际 / 计划目标 / 机器目标**），**不能点击切换显隐**。不得只依赖颜色区分三类曲线。
- **不绘制计划阶段竖线**；阶段竖线只表示实际到达的阶段（`stageBoundaries`），位置取真实阶段开始时间。

### 8.3 路径平滑

- **实际曲线**：使用单调三次 Bezier（Fritsch–Carlson 切线约束）平滑，保证**无过冲**；有效点不足 3 个或相邻 `x` 非递增时退化为直线段。
- **计划目标**：按第 7.3 节展开原始名义几何，再按第 7.5 节派生换泵展示几何，以 `M`/`L` 折线绘制（fast 同刻阶跃、smooth 线性斜坡）；换泵连接不再因原始非活动 `null` 产生中间断段。
- **机器实时目标**：使用 `M`/`L` 直线连接，不额外平滑，忠实呈现固件上报的阶跃与动态设定值。

## 9. 实时采样与异常降级

### 9.1 快照字段级校验

- 机器快照中的 `pressure`、`flow`、`targetPressure`、`targetFlow`、`mixTemperature`、`groupTemperature`、`targetMixTemperature`、`steamTemperature`、`profileFrame` 缺失或为 `null` 时保持缺省；若为错误类型、非有限数或越界，**仅将该字段降级为 `null`**（非法 `timestamp` 则省略该字段）并记录 `warn` 日志，**保留同帧其他有效数据**，不再因单个可选字段非法丢弃整帧。
- `state.state` 或 `state.substate` 缺失/非法时仍拒绝整帧。
- 机器实时目标或实际曲线的某字段为 `null` 或非有限数时，对应系列在该处断开，下一有效点以 `M` 重新起笔：**不跨缺口连接、不补零**；计划目标的派生换泵零轴不属于该真实采样规则，见第 7.5 节。

### 9.2 首帧冻结与断连

- 首个有效 `preinfusion`/`pouring` 帧到达时，从已取得的宿主 Workflow 生成并冻结不可变 `shotPlan`。此后萃取中的外部 Profile 编辑或切换只影响后续预览，不改变本杯计划。
- WebSocket 断连时保留已有计划、机器目标与实际数据，停止追加实时点，不生成虚拟点填满断连区间。

### 9.3 空态与无效草稿

- **编辑器 draft 含无效数值**：`buildPlanSeries` 返回 `null`，隐藏整张计划图并显示明确提示（“当前草稿包含无效数值，无法预览计划曲线。”），不显示零线或旧曲线。
- **无有效计划**（萃取 Workflow 在途/失败/无效，或记录时 Profile 无有效步骤）：隐藏进入“完整计划”的箭头，实际曲线与机器实时目标正常工作。
- **完成态/历史无实际样本但记录时 Profile 有效**：仅显示 `fullPlan`，隐藏返回“实际范围”的箭头；**PNG 仍禁止分享**（无真实测量样本）。
- **无实际样本且无有效计划**：图表区显示“无曲线数据”，不显示任何范围箭头。

## 10. 分享与既有不变契约

- **PNG 跟随视图**：萃取完成态与历史详情的分享 PNG 跟随当前 `actual` / `fullPlan` 选择，使用共享 `ShotChart` 以 2000px 宽独立渲染，包含记录标题、实际萃取开始时间、图例、实际/计划/机器目标曲线及实际阶段分隔线，不包含鼠标游标或悬浮读数。
- **JSON 始终完整**：原生 ShotRecord `.shot.json` 与记录时官方单条 `.profile.json` 始终导出完整内容，不受 `actual`/`fullPlan` 切换影响；Profile 固定取自 Shot 内嵌记录，不读当前曲线库。
- **无测量样本**：无测量样本的 Shot 预先禁用 PNG 并解释原因，两个 JSON 入口仍可正常分享。
- **时刻回读不变**：只读取所选时刻之前最近的真实机器/秤样本，不插值计划或机器目标，首个样本之前显示 `--`。
- **阶段报告口径不变**：阶段卡片与阶段报告仍按既有真实样本、`mixTemperature` 平均口径与“数据推测”规则计算，不读取计划曲线冒充实测。

## 11. 渲染与性能

- 每类系列独立生成 SVG `<path>`。实际曲线与机器实时目标遇 `null` 或非有限值以 `M` 断点，段内分别使用单调三次 Bezier `C` 与直线 `L`；计划目标先把原始 `PlanSeries` 派生为第 7.5 节的展示对象，再由 `planPath` 以前导缺值保护和 `M`/`L` 绘制，不能删除通用缺值保护来冒充连续几何。
- 使用 `clipPath` 将曲线限制在绘图区内，避免污染坐标轴与右侧留白。
- 所有曲线与网格线使用 `vector-effect="non-scaling-stroke"`，响应式缩放不改变线宽与虚线比例。
- 原始 `PlanSeries` 与派生展示对象均通过不可变引用与 memoization 缓存，展开和派生复杂度为 O(步骤数)；响应式尺寸变化只重算显示坐标，不重算计划数据。
- 高频快照按帧合并渲染；显示降采样不得修改原始历史记录，不简单丢弃长萃取开头数据。

## 12. 状态与异常速查表

| 场景 | 计划目标 | 机器实时目标 | 实际曲线 | 视图与操作 |
| --- | --- | --- | --- | --- |
| 无机器/待机，已有有效 Profile | 完整显示 | 不显示/不新增 | 不显示/不新增 | `fullPlan` |
| 运行中等待首个有效萃取帧 | 显示当前已取 Workflow 计划 | 按快照 | 按快照 | `fullPlan`；首帧到达即冻结 `shotPlan` |
| 首帧时 Workflow 在途/失败/无效 | 本杯无计划，不迟到补出 | 正常逐帧延伸 | 正常逐帧延伸 | 隐藏进入 `fullPlan` 的箭头 |
| 正常萃取 | 冻结完整显示 | 短虚线逐帧延伸 | 实线逐帧延伸 | `actual`，不以计划时长为下限 |
| 提前换步/跳步 | 不修改、不拉伸 | 按实际快照变化 | 按实际快照变化 | 计划与实际差异保留 |
| 实际超时 | 在原定终点结束 | 继续延伸 | 继续延伸 | 两种视图均保留全部实际 |
| 快照单字段非法 | 不受影响 | 对应通道断开 | 对应通道断开 | 同帧其他有效字段保留，不补零 |
| WebSocket 断连 | 保留 | 停止增长 | 停止增长 | 不造虚拟点 |
| 编辑器 draft 无效 | 隐藏整图并明确提示 | 不适用 | 不适用 | 不用零线或旧曲线 |
| 完成态/历史无实际、有计划 | 显示完整计划 | 无记录则不显示 | 无 | 仅显示 `fullPlan`，隐藏返回箭头，禁止 PNG |
| 完成态/历史无实际、无计划 | 无 | 无 | 无 | 显示“无曲线数据”，隐藏箭头，禁止 PNG |

## 13. 验收标准

- **AC-1 无机器完整预览**：无机器连接时，主页、向导③、自由创作与编辑器②均能按各自数据源显示完整计划曲线。
- **AC-2 编辑即时刷新**：编辑器②修改步骤压力、流量、时长或过渡方式后，未保存 draft 预览立即更新；输入无效数值时整图隐藏并提示。
- **AC-3 首帧冻结与 Workflow 边界**：首帧前成功取得 Workflow 时，本杯计划冻结，外部切换 Profile 不影响本杯；首帧时在途/失败/无效则本杯无计划且不迟到补出。
- **AC-4 时间原点与顶部总时长**：含 5 秒预浸 + 20 秒注水时，图表从预浸首帧计 0 秒，顶部萃取时长显示 25 秒；实时主路径恢复 1.2.2 的 `shotTiming.startedAt`，shotState `state='pouring'` 在 preinfusion 也能建立起点，机器快照无 shotState 时可建立；实时／完成态在真实停止事件锁定，无停止事件与历史均取最后有效萃取机器样本，晚到 `pouringDone` 和秤帧不延长；无有效样本显示 `--`，仅一帧显示 `00:00`。
- **AC-5 提前换步不拉伸**：计划第 20 秒换步而机器第 8 秒换步时，计划仍在第 20 秒换步，机器目标在第 8 秒变化。
- **AC-6 范围箭头与双向滑动**：完成态/历史默认 `actual`，裸 `<` 触发完整计划整图从右向左覆盖，`fullPlan` 的裸 `>` 触发整图向右退出；两种箭头连同至少 64×64 触控区均相对原位置右移 16px，曲线与视口几何不变。动画约 280ms，期间锁定箭头且不排队，非目标层不可交互或被辅助技术读取；减少动态效果时直接切换；新杯/换 Shot 取消旧动画并恢复 `actual`。实际超时后两种视图均保留全部实际样本。
- **AC-7 字段级降级与断连**：单字段非法仅断开对应系列并保留同帧其余数据；断连不造点；缺时间戳按整杯固定时钟模式单调推进。
- **AC-8 空态降级**：无有效计划隐藏进入 `fullPlan` 的箭头；无实际有记录时 Profile 仅显示 `fullPlan`、隐藏返回箭头且禁 PNG；两者皆无显示“无曲线数据”并隐藏所有范围箭头。
- **AC-9 视觉与图例**：实线、长虚线、短虚线与通道色符合第 8 节；自由创作及曲线编辑器新建／编辑／副本的压力、流量、温度计划目标均为不透明实线，图例线样同步，其他页面和 PNG 仍保持计划长虚线；图例只解释不显隐切换；无计划阶段竖线，无机器实时温度；箭头为裸图标、至少 64×64 透明触控区且三语名称正确。
- **AC-10 分享跟随**：PNG 跟随最终 `actual`/`fullPlan`，不导出动画中间帧；`.shot.json` 与 `.profile.json` 不受切换影响；无测量样本时仅禁 PNG。
- **AC-11 换泵连续展示**：流量 → 压力 `0 bar`／7 秒 → 流量时原始非活动通道仍为 `null`，展示路径以零轴和同刻阶跃连续；fast 双向换泵同刻归零与阶跃，smooth 双向换泵双通道斜坡。首步活动几何、单泵空通道、同泵、温度与 limiter 规则不变；主页／向导、自由创作／编辑器、实时／完成态／历史及 PNG 均使用同一展示几何，实际值与机器目标的真实缺值仍断开。
- **AC-12 自由创作完整曲线无遮挡**：右栏不滚动，曲线 SVG 与最后时间刻度不得被临时参数覆盖，曲线和临时参数满足第 7.6 节的分档最小高度；默认三参数、三个滑杆、长介绍内部滚动及底栏全部操作按约定视口通过真实浏览器几何与命中检查。路径 `d`、`viewBox`、计划线型和编辑器滚动行为不变；`844×390` 只验收默认与滑杆状态。

## 14. 测试与验证边界

- **纯函数单元测试**：空步骤、单步、压力/流量泵、`fast` 阶跃、同泵 `smooth`、首步/跨泵 `smooth`、原始非活动通道 `null`、零秒步骤、越界/非有限/缺失字段返回 `null`、累计时长与含规范化 `transition` 的 `stepMarkers`、`exit`/重量/limiter 不改变几何、原始与派生返回值不可变。1.3.6 增加流量 → `0 bar` 压力／7 秒 → 流量、fast／smooth 双向换泵、首步与单泵边界、派生不修改原始计划的精确数组断言。
- **时钟与会话测试**：整杯固定时钟模式、中途缺时间戳用本地单调增量、时间不倒退、首帧冻结、新杯清空并重置 `actual`、首帧 Workflow 未就绪不补计划、断连不造点。
- **组件与绘图测试**：三类系列颜色/线型/透明度、图例无显隐切换、无计划阶段竖线、无机器实时温度、Sparkline 无轴无图例、实际值与机器目标 `null` 产生 `M` 断点、计划目标换泵连续路径、单调 Bezier 无过冲、`clipPath` 与 `non-scaling-stroke`、draft 无效提示、切换不持久化。1.3.5 增加 `PlanChart` 三条计划目标及图例的不透明实线、自由创作与编辑器新建／编辑／副本入口，以及共享 `ShotChart` 默认虚线、Sparkline、实时／历史与 PNG 非回归。1.3.6 对 Sparkline、PlanChart、ShotChart、主页、实时与 PNG 增加精确连续几何断言。1.3.7 增加自由创作无滚动 Grid、分档最小高度、紧凑临时参数与 Notes 内部滚动的 CSS 契约；真实可见性必须由浏览器矩形和命中验收完成，jsdom 不作布局通过证据。既有左右裸箭头、目标不可用完全隐藏、双向整图层、动画锁定与结束清理、减少动态效果、快速点击、新杯/换 Shot 中断、普通/全屏历史与回读清除继续保留。
- **分享测试**：PNG 跟随 `actual`/`fullPlan`，两个 JSON 不受切换影响，无测量样本禁 PNG 但可分享 JSON；完整计划 PNG 对 fast 换泵使用与屏幕图表相同的精确零轴和同刻阶跃路径。
- **验证边界**：所有实现遵循 TDD 红-绿-重构；全量测试、类型检查、生产构建与生产 Chrome 隔离 HTTP/WebSocket fixture 由主代理执行并留存证据。1.3.7 除三语 × `1024×720` 常规回归外，还覆盖三语 × `1000×561`／`1340×800` 的自由创作布局，以及三语 `844×390` 的默认与滑杆边界状态；不得沿用旧版结果冒称本轮覆盖。浏览器 fixture 不等同于 Decaid `simulate=1`、真实 Android WebView、真实局域网或真实 DE1 验收；1.3.0 最终合并后的 merge-v3 review 包须经用户明确真机 review 通过后方可 push 与发布，未验证项不得冒称通过。

**1.3.0 双向滑动基线的最终本地结果**：定向 2 个文件、80 项测试通过；默认时区与 `TZ=UTC` 全量测试各 44 个文件、898/898 项通过；类型检查、生产构建与差异检查通过。三语三视口生产 Chrome 验收合计 63/63 场景、918 项检查，0 console error、0 page error、0 意外出网；最终报告为 `20261219-001928-99adb7`（844×390）、`20261219-002044-cd0ae2`（1024×720）、`20261219-002201-fb7d7f`（1440×900）。该历史 review 包 `artifacts/easy-mode-profile-range-slide-v2-review.zip` 已完成 CRC、路径安全、独立解压及当时最终 `dist/` 逐文件字节一致性校验，SHA-256 为 `086f7f43493f44c1fd9dd94e22e785934fb547df90e42f3616b5d0572cef1179`。

**1.3.2 仅右移箭头的最终本地结果**：定向 3 个文件、81 项测试通过；默认时区与 `TZ=UTC` 全量测试各 45 个文件、899/899 项通过；类型检查、生产构建与差异检查通过。三语三视口生产 Chrome 验收合计 **63/63 场景、1,314 项检查**，0 console error、0 page error、0 意外出网，真实 Decaid `:8080` 未接触；最终报告为 `20261219-092658-920ee4`（844×390）、`20261219-092811-50c2d2`（1024×720）、`20261219-092924-91aecb`（1440×900）。旧版/新版静止 actual 层及 viewport 对拍共 **144 个矩形、720 个几何值**，最大差异 **0px**；右移触控区通过祖先裁切与 `elementFromPoint` 实际命中检查。新 review 包 `artifacts/easy-mode-chart-range-arrow-offset-v1.3.2-review.zip` 含 15 个文件，压缩后 **1,039,991 bytes**、未压缩 **2,614,873 bytes**，SHA-256 为 `f839950c290c9fdcebfa60fd9a4ade9b0872cc3d7de6b5831f2d81a95fe638b6`；CRC、路径安全、独立 `unzip -t` 及与最终 `dist/` 的逐文件字节一致性均通过。证据保存在 `artifacts/chart-range-arrow-offset-v1.3.2/`。Decaid `simulate=1`、Android、真实手机扫码/LAN 与真实 DE1 未验证，等待用户明确 review，未提交、未 push。

**1.3.3 整杯实际总时长的最终本地结果**：定向测试先出现预期的 6 项红灯，实现后 3 个文件、427/427 项通过；默认时区与 `TZ=UTC` 全量测试各 45 个文件、900/900 项通过；类型检查、生产构建与最终差异检查通过。生产 Chrome 159.0.8154.110 基于最终 `dist` 和隔离 HTTP/WebSocket fixture 完成三语 × `1024×720` 验收，最终报告 `20261221-181329-5ad99e` 为 **21/21 场景、441 项检查**，0 console error、0 page error、0 意外出网，真实 Decaid `:8080` 未接触；实时／完成态顶部为 `00:14`，历史为 `00:34`，阶段卡仍保留各自阶段时长。新 review 包 `artifacts/easy-mode-extraction-total-duration-v1.3.3-review.zip` 含 15 个文件，压缩后 **1,039,987 bytes**、未压缩 **2,614,955 bytes**，SHA-256 为 `6c0b994e4c37c5218bc8d0bde2e7c885ad46a1ffd8ad297079889f6273d4d8d5`；CRC、路径安全、独立 `unzip -t` 及与最终 `dist/` 的逐文件字节一致性均通过。证据保存在 `artifacts/extraction-total-duration-v1.3.3/`。**随后用户实际验收发现实时曲线已推进而顶部仍显示 `--`，1.3.3 验收未通过并停止交付，由 1.3.4 恢复 1.2.2 实时计时主路径；旧包与结果仅保留为失败复盘证据，不得称为用户验收通过。**本次修复未提交、未 push。

**1.3.4 恢复 1.2.2 实时计时主路径的本地结果**：旧契约回归测试先因 `00:04` 而非 `00:06` 红灯，恢复后转绿并在真实停止后锁定 `00:10`；定向 3 个文件、427/427 项通过，默认时区与 `TZ=UTC` 全量测试各 45 个文件、900/900 项通过，类型检查、生产构建与差异检查通过。首次 Chrome 报告 `20261222-181548-f57227` 虽为 21/21 场景、441 项检查，但 shotState 与首个机器样本同刻，不能区分 1.2.2 主路径和 1.3.3 错误路径；随后将 shotState 起点提前 2 秒、保持图表首帧与 14 秒实际范围不变，最终报告 `20261222-182059-18a7b4` 为三语 × `1024×720` **21/21 场景、441 项检查**，运行中／完成态均为 `00:16`，明确排除会显示 `00:14` 的旧错误推导，历史为 `00:34`。三语均 0 console error、0 page error，0 意外出网，真实 Decaid `:8080` 未接触；主代理已查看最终运行中、完成态和历史截图，运行中不再显示 `--`。新 review 包 `artifacts/easy-mode-extraction-total-duration-v1.3.4-review.zip` 含 15 个文件，压缩后 **1,039,981 bytes**、未压缩 **2,614,800 bytes**，SHA-256 为 `90556e30283ac579c9950b7b42aa92fb5ff931461dd44876c1c1ef9b6c255d50`；CRC、路径安全、独立 `unzip -t` 及与最终 `dist/` 的逐文件字节一致性均通过。证据保存在 `artifacts/extraction-total-duration-v1.3.4/`。**以上仅为本地与隔离 fixture 结果；随后用户反馈时间 bug 已修复。Decaid `simulate=1`、Android、真实手机/LAN 与真实 DE1 未由本代理验证，未提交、未 push。**

**1.3.5 自由创作与编辑器计划目标不透明实线的本地结果**：组件与图例红测先出现预期的 3 项失败，自由创作、编辑器新建、编辑／副本入口红测分别失败；实现后组件与图例 8/8、入口集成 3/3 通过。跨页面定向矩阵为 8 个文件、448/448 项通过，默认时区与 `TZ=UTC` 全量测试各 47 个文件、903/903 项通过，类型检查、生产构建与差异检查通过。生产 Chrome 159.0.8154.110 基于最终 `dist` 和隔离 HTTP/WebSocket fixture 完成三语 × `1024×720` 验收，最终报告 `20261222-211656-70751b` 为 **21/21 场景、462 项检查**。三语均验证自由创作、编辑器初始与恢复预览的压力／流量／温度目标无 dash、`stroke-opacity=1` 且图例为实线；实时、完成态、历史仍保持 `10 6`／`.32` 计划虚线和 `4 5`／`.75` 机器目标短虚线，主页／向导 Sparkline 与 PNG 由既有契约测试保护。三语均 0 console error、0 page error、0 意外出网，真实 Decaid `:8080` 未接触；主代理已查看自由创作、编辑器、实时和历史最终截图。新 review 包 `artifacts/easy-mode-plan-target-solid-v1.3.5-review.zip` 含 15 个文件，压缩后 **1,040,157 bytes**、未压缩 **2,615,157 bytes**，SHA-256 为 `fba1d51e781a39b2d8866fe8b391dcd476c08078f832f0c76542f4487a2d926e`；CRC、路径安全、独立 `unzip -t` 及与最终 `dist/` 的逐文件字节一致性均通过。证据保存在 `artifacts/plan-target-solid-v1.3.5/`。**以上仅为本地与隔离 fixture 结果，等待用户针对本轮样式实际验收；Decaid `simulate=1`、Android、真实手机/LAN 与真实 DE1 未由本代理验证，未提交、未 push。**

**1.3.6 换泵计划目标连续展示的本地结果**：6 个定向文件先出现 13 项预期失败，最小实现后同组 **184/184 项通过**；默认时区全量预检为 47 个文件、909/909 项通过，新增 PNG 精确路径测试为 6/6 项通过。最终默认时区与 `TZ=UTC` 全量测试各 **47 个文件、910/910 项通过**，独立类型检查、生产构建和差异检查通过。首轮 Chrome 报告 `20261224-122811-125744` 为 9/21 场景，失败来自验收脚本漏写共享阶段边界重复坐标并对动态历史图误用固定 360 高度；实际路径均已通过单一连续子路径检查。保留该失败报告并只修正验收预期后，最终报告 `20261224-123013-1b987b` 在生产 Chrome 159.0.8154.110、三语 × `1024×720` 下取得 **21/21 场景、477 项检查通过**，覆盖主页 fast 换泵、自由创作／编辑器／完成态／历史 smooth 换泵的精确几何及全部既有契约；三语均 0 console error、0 page error、0 意外出网，真实 Decaid `:8080` 未接触。主代理已查看主页、向导、自由创作、编辑器、完成态和历史关键截图。新 review 包 `artifacts/easy-mode-pump-switch-continuity-v1.3.6-review.zip` 含 15 个文件，压缩后 **1,040,893 bytes**、未压缩 **2,617,478 bytes**，SHA-256 为 `64b79e25c2b8fb4fa32e480af9d6aaa38e28648e9b0a6eaec86b2b4bee220b22`；manifest id/version、根目录结构、CRC、路径安全、独立 `unzip -t` 及与最终 `dist/` 的逐文件字节一致性均通过。证据保存在 `artifacts/pump-switch-continuity-v1.3.6/`。**用户随后明确 review 通过；累计最终交付已提交为 `6f203e90a079881776a350f3d64365516aa6bb3c`，已随本次合并提交合入 `main`、未 push。Decaid `simulate=1`、Android、真实手机/LAN 与真实 DE1 未由本代理验证，review 仅绑定上述当时版本与安装包。**

**1.3.7 自由创作完整曲线无遮挡的本地结果**：CSS 契约修正测试解析器后取得 2 个文件、5 项真实产品预期失败，最小实现后同组 8/8 通过；旧 1.3.6 的生产 Chrome 报告 `20261225-182052-3c4c51` 保留 495 个新几何断言失败。首轮 1.3.7 报告 `20261225-182624-ff6f32` 为 21/24 场景、48 个几何断言失败，其中 `1000×561` 是工具误用 138px 临时参数下限，`844×390` 是仍存在约 2–8px 的真实布局缺口；随后只修正工具错误阈值，并为极矮屏非交互间距增加红测和最小 CSS 压缩，未放宽曲线、临时参数或触控下限。最终默认时区与 `TZ=UTC` 全量测试各 **48 个文件、914/914 项通过**，类型检查、生产构建和差异检查通过。生产 Chrome 159.0.8154.110 的最终报告 `20261225-183754-84eb6c` 为 **24/24 场景、6,501 条断言通过**：既有三语 × `1024×720` 21/21 基线通过，自由创作三语矩阵覆盖 `1000×561`、`1024×720`、`1340×800` 的默认、三个滑杆、长介绍内部滚动和真实保存提示，以及 `844×390` 的默认与三个滑杆；曲线 SVG、最后时间刻度、右栏无滚动、最小高度、64px 触控和底栏命中均按真实几何检查。三语均 0 console error、0 page error、0 意外出网，真实 Decaid `:8080` 未接触，主代理已查看关键截图。新 review 包 `artifacts/easy-mode-free-creation-chart-visibility-v1.3.7-review.zip` 含 15 个文件，压缩后 **1,041,280 bytes**、未压缩 **2,620,268 bytes**，SHA-256 为 `c2b6d2d21b82fc34cb59cf0de514205126eb9d535f7670c7948a5e2f82f34b21`；manifest id/version、根目录结构、CRC、路径安全、独立 `unzip -t` 及与最终 `dist/` 的逐文件逐字节一致性均通过。证据保存在 `artifacts/free-creation-chart-visibility-v1.3.7/`。**以上仅为源分支本地与隔离 fixture 结果；源提交 `2084b7ca03a533d7640cc200e48f74c3c0514d15` 已随本次合并提交合入 `main`、未 push。等待用户针对1.3.0 最终提交与 merge-v3 review 包明确回复真机 review 通过；Decaid `simulate=1`、Android、真实手机/LAN 与真实 DE1 未由本代理验证。**
