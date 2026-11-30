# 设计理念与关键决策

记录「为什么这样做」，尤其是被否决的方案——避免后来者重复踩坑。

## 1. 接入形态：不自建 adapter

**决策**：复用 DSH 的 `llm-pi-ai` provider，只挂三个扩展点：

- `llm-pi-ai/request-headers`（同步 waterfall）：接管 `x-opencode-session`；
- `llm/stream`（异步 waterfall）：选号、熔断、测量、重派；
- `webServer`：状态接口与控制动作。

**理由**：pi-ai 已经按模型声明处理 OpenAI Chat / Responses / Anthropic / Google 四种协议，自研协议层等于重写并持续跟进上游；`dsh-opencode-go` 自建 adapter 是为了同时控制传输（UA、Free 通道），代价是版本耦合与更大的故障面。

**代价**：无法做到「同一时刻多个账号并发服务」（见 §2）。

## 2. 单凭据位 → 全局单账号

pi-ai 每个 provider 只有一个 `apiKeyEnv`，每次请求解析。因此「切号」= 把该凭据指向另一个账号的 key（`credentials.set`），下一次请求生效。

- 我们采用**保守切号**：当前账号未耗尽（`softLimitPct` 默认 100 = 用完才换）时不动它，避免为了几个百分点额度丢掉热缓存。
- 并发会话无法各用一个账号。要突破必须自建 adapter 并在每次请求注入 key——被否决（见 §1）。
- `dsh-opencode-routing` 也是同样的镜像方案，这是网关契约决定的，不是实现偷懒。

## 3. 路由决策：连续两次冷才换

- 新路由的第一条请求必然全额 prefill，而这次 prefill 正是下一条转热的原因。只看一次冷就换，会每轮都换、缓存永远热不起来。
- 因此：`coldStreak >= 2` 才轮换；新建/轮换后的首条样本标记 `expectPrefill`，不计入 streak。
- 真实数据校准：网关按 1024 Token 块计缓存，2k 提示词满热也只报约 47.9%。若阈值取 50%，健康路由会被判成冷路由。默认 `warmThresholdPct=30` 就是由此而来。

原因码：`not-target` / `aux-call` / `no-session` / `observe` / `coexistence-guard` / `foreign-header` / `bootstrap` / `dedupe` / `cooldown` / `idle` / `warm` / `settling` / `prefix-change` / `slow-route` / `cache-miss`。

## 4. 速度：只对冷路由生效

不同 routing id 落到不同后端，速度可能差数倍。但热路由换掉会丢前缀缓存，代价高于几秒 TTFT。因此：

- 热（命中率 ≥ 阈值）→ 永不因速度轮换；
- 冷 + 连续 `slowStreak` 轮偏慢（TTFT > `slowTtftMs` 或吞吐 < `slowTps`）→ 换 id；
- 选号时同压力档优先更快账号（`fastest-account`）。

## 5. 前缀指纹替代折叠账本

`dsh-opencode-go-router` 依赖 billion-context 写的会话状态文件判断折叠；我们直接从 `llm/stream` 的 `system` 与 `messages` 算指纹：

- 系统提示词变 → `system-rewrite`
- 消息数下降 → `compacted`
- 首条用户消息变 → `history-rewritten`

好处：不依赖任何外部插件、无文件格式失明风险；本就没有部署 billion-context 的机器上也能工作。

## 6. 容灾：一次调用内重派

- 只在**未吐字**时重试；已吐字则原样抛出，避免用户看到重复内容。
- 重派走完整流水线（`ctx.llm.stream`），这样凭据会重新解析；用调用栈外的计数器防止无限递归。
- 分类：AUTH → 账号冷却；QUOTA → 按重置时间封禁；RATE_LIMIT → 短冷却；SERVER/UNKNOWN → 单模型隔离。
- 整池耗尽且 `fallback.onCapacity` 才交给回退 provider。

## 7. 模型可见性：写 provider，不写自己的 UI

模型选择器读 `llm-pi-ai` provider 的 `models`，所以「隐藏」只能改 provider 配置：

- 通过 `settings.mutate` 写入；选择为空时移除覆盖，交回 pi-ai 内置目录。
- 显式列表只有 **provider 级协议**（`openai-completions`），所以自动追加只挑 OpenAI 兼容家族；anthropic/google 模型留给 pi-ai 目录。
- 设置服务只接受 **profile 用户层**的条目；bundle 层的行不可写。因此在写入被拒时，插件会把 `llm-pi-ai` 行补进 profile patch（`settings.prepareDocument()` 定位），重启后即可写。这是实测结论，不是猜测。
- 曾因 `reasoningEfforts` 写成 `null` 被 schema 拒绝（"needs the wire value dispatch should send; only off may leave it empty"），修正为档位 id 本身后才实现「即时生效」。
- 但「档位 id 本身」只对 DSH 认识的档位成立：schema 的键只能是 `off|minimal|low|medium|high|xhigh|max`。网关会把 `none` 也列进 effort，原样写成键会让**整次写入**失败。现在 `none` 归到 `off` 并保留线值（`off: none`），其余不认识的档位丢弃；一个都留不下的模型直接不写 `reasoningEfforts`。
- pi-ai 1.3.0 **不自带** `opencode-go`：显式模型列表必须由路由自己声明 `api: openai-completions` 与 `baseURL`，否则 `settings.mutate` 依次报 "needs an api" 和 "needs a baseURL"。这两项现在由 bundle patch 和 `ensureProfileRow` 一并写入。
- 目录同步与可见性会互相踩：`catalogSync` 每轮用全量目录覆盖，用户勾选的子集因此每小时被还原。现在 `modelFilter` 非空时不再做整体写入。

## 8. 用量两种口径，刻意分开

- `cost`：本地按网关价目对实测 tokens 的估算，实时；
- `report`：官方 Console CSV 的结算数据，滞后且只含已结算调用。

放一起会被误读成账单，所以面板分两块显示。

## 9. UI 原则

- **只用内联样式**，不注入 `<style>`：上一版用 `dangerouslySetInnerHTML` 注入 CSS，在 Electron 的 Trusted Types / CSP 下直接抛错，把整个设置面板打成空白。现在没有任何 innerHTML。
- 渲染兜底：面板外层 try/catch，出错显示一行原因，不吞掉整个设置页。
- 主题 token：全部用 `--dsw-alias-*`，亮/暗自动适配；不自造颜色。
- 开关用**分段按钮（关｜开）**，不用滑动开关：本主题品牌色是黑色，填充式轨道会变成黑疙瘩；分段控件和区间切换同款，语义也更明确。
- 配置按「运行状态 / 设置」分区，设置卡用次级底色；每个选项带一句通俗说明。

## 10. 被否决的方案（含原因）

| 方案 | 否决原因 |
|---|---|
| 直连 DeepSeek 官方旁路 | 网关无厂商开关；用户明确不需要 |
| Free 通道（Bun worker + UA） | 上游对本网络直接 429，写了也无法验证；详见 DETAIL |
| 自研四协议 | 与 pi-ai 重复 |
| 自建 adapter 换并发多号 | 大改且与 pi-ai 职责重叠 |
| 输入框模型角标 | single 槽会替换所有 provider 的模型名 |
| 滑动开关 | 黑底轨道与浅色界面不协调（用户两次反馈后改分段） |
