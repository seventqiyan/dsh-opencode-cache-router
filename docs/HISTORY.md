# 迭代记录（对话与改动对照）

按时间顺序记录每一轮真实反馈、判断与改动，便于接手的人理解「为什么现在长这样」。

## 阶段 1：调研四个仓库

- 读了 `dsh-opencode-go`、`dsh-opencode-routing`、`dsh-opencode-go-router`、`dsh-opencode-session` 的 README、配置、源码结构与测试。
- 关键发现（来自解包 `app.asar`）：
  - DSH `0.2.2-rc.5`；pi-ai 已内建 `x-opencode-session`（`opencode-headers.js`），`dsh-opencode-session` 修的问题在本版本已不存在；
  - 扩展点存在：`llm-pi-ai/request-headers`（同步 waterfall）、`llm/stream`、`webServer`、`settings.mutate`、`credentials.resolve/set`；
  - pi-ai 内置 `opencode-go` provider（端点 + 模型目录），只需声明 `apiKeyEnv`。（**v1.3.0 实测不成立，见阶段 9**）

## 阶段 2：v0.1 缓存路由（先行验证）

- 交付：路由决策引擎、会话状态持久化、状态接口、设置面板、`scripts/live-check.mjs`。
- 真实网关四轮：命中率 0% → 47.9% 后保持同一路由 id，不轮换。
- 由此得到两个校准结论：阈值 50% 太苛刻（满热只有 ~48%）；单次冷就换会抖动 → 改为连续两次。

## 阶段 3：用户要求「四个长处合一」→ v0.2

- 新增：账号池、配额读取、选号、容灾重派、单模型隔离、回退、目录、成本、官方 CSV、左下角卡。
- 删除：直连 DeepSeek 官方旁路（用户明确不需要）。
- 首次真实验收：`scripts/live-combined.mjs` 选号到主号（0% vs 37%/52%）、4 轮缓存保持、成本累加、备号未消耗。
- 事故与修复：`settings.mutate` 写入 `llm-pi-ai` 被拒；根因是条目必须在 profile 用户层，改为「补一行 profile patch 后重试」。

## 阶段 4：视觉重做与事故

- 用户反馈「界面太丑」→ 重做卡片、磁条、磁贴、开关。
- 事故：用 `<style dangerouslySetInnerHTML>` 注入 CSS，在 Electron 的 Trusted Types/CSP 下抛错，**设置页全白**。
- 修复：删除所有 innerHTML，改内联样式；面板加 try/catch 兜底；用真实 React + jsdom 冒烟（`.devtools/render-smoke.mjs`）在本地挂载验证。
- 之后每次 UI 改动都先跑这个冒烟脚本再交付。

## 阶段 5：表单与控件

- 发现「配置里输入框不渲染」：`Field` 是单参数组件，却按旧 `Row` 习惯传第二个参数，控件被丢弃。修复后挂载出 44 个输入框。
- 开关三轮迭代：小开关 → 深色大开关 → 分段按钮（关｜开）。原因是本主题品牌色为黑色，填充式轨道太抢眼；最终复用区间切换的样式。
- 账号区简化：从「名称/套餐/凭据引用/密钥」四项减为「名称 + 密钥」，其余自动生成。
- 已配置密钥的账号增加状态提示（实测 `keyConfigured=True`）。
- 「应用可见性」增加反馈：应用中 → ✓ 已生效 · N / 红色失败原因；所有按钮加悬停/按下反馈。

## 阶段 6：模型可见性与即时生效

- 增加勾选式模型可见性，写入 provider models。
- 首次失败被误判为「需要重启」；诊断发现真正原因是 `reasoningEfforts` 必须给线值（`low`/`high`），不能为 `null`。修复后即时生效（`applied:true`）。
- 增加新模型检测（ETag + id 比对）与自动追加（仅 OpenAI 兼容家族）。

## 阶段 7：Free 通道评估

- 用户要求照搬 go 的 Bun worker 方案。
- 探测结论：免费模型列表可读，但推理请求直接 `429 FreeUsageLimitError`（带/不带官方 UA 一样）。
- 结论：无法端到端验证，且与主线无关 → 不做，原因写入 DETAIL。

## 阶段 8：打包与交接

- `pnpm pack` → tgz（79.2 KB）；工程 zip（93.3 KB，40 个文件）；排除密钥、`.devtools`、`node_modules`、`dist`。
- 补文档：REQUIREMENTS / DESIGN / HISTORY / COMPARISON / HANDOFF。

## 阶段 9：真实安装后连修三处（用户截图报错驱动）

- 现场：插件装进 desktop profile，账号密钥进凭据服务，配额与 CSV 报表都读通（主号 0% / 备号 54%，7 天 7251 次请求）。
- 报错 `models[2].reasoningEfforts expected false | {…}: string`。根因：网关的档位里有 `none`，而 DSH 只认 `off|minimal|low|medium|high|xhigh|max` 七个键；旧实现把网关 id 原样当键写，**带 `none` 的 6 个模型一律把整个写入打回**（含用户勾的 `hy4`）。改为映射 + 丢弃 + `none → off` 并保留线值 `none`。
- 修完暴露下一个更根本的错误：`provider "opencode-go" model "hy4" needs an api` / `needs a baseURL`。**pi-ai 1.3.0 根本没有内置 `opencode-go`**，阶段 1 的判断是错的；显式模型列表必须由路由自己声明 `api: openai-completions` 与 `baseURL`。这解释了为什么「目录同步」从上线起就一直 `synced:false`。
- 连带发现：`catalogSync` 每小时用**全量目录**覆盖用户勾选的可见性；改为 `modelFilter` 非空时不再整体写入。
- 连带发现：`mirror()` 用 `mirroredAccount` 记忆后，改 `apiKeyRef` 不会重写新引用（同 key 走捷径直接返回），换名后永远 401；改为同时记忆引用名。
- 连带发现：目录还没拉到时点「应用可见性」，`clean` 为空 → 走成「清空覆盖」，选择器反而变成全量；改为此时直接报错。
- 补测：86 个用例（新增档位映射、镜像引用、空目录守卫、首轮 header 归类）。
- 用户要求把选择器里的 `opencode-go` 改成 `OPENCODE-GO路由`：根因是**用户层 patch 的 `config` 整块替换、不深合并**，bundle 里的 `displayName` 被换掉，选择器回退成原始 id。现在 profile 行、`ensureProfileRow`、bundle patch 三处都写 `displayName`，否则插件下次重写行时又会被抹掉。

## 阶段 11：适配 DSH 0.3.0（引擎范围是不兼容的真因）

- 现象：用户升级 DSH 0.3.0 后插件被判不兼容，从 GitHub 拉最新版也没用。
- 根因：`engines.dsh` 写的是 `>=0.2.1-rc.5 <0.3.0`。这个范围**排他**，0.3.0 落在外面，DSH 在安装/激活阶段就直接拒绝，插件代码一行都没执行到。版本号再新也没用，因为卡在元数据而不是代码。
- 对照官方升级指南（`docs/upgrade-guide/`，从 v0.2.2-rc.5 起逐版本走到 v0.3.0-alpha.1），核对本插件实际触及的接缝：
  - **Cordis 4.0.0-rc.12**（Loader/Include API、统一服务访问错误、`ctx.emit()` 聚合抛错、HMR 只读已求值模块）→ 插件不 import 任何 `@deepseek-ai/*` 包，四个服务都是用时再取 + try/catch。
  - **客户端 React 18 → 19**（`react-19-client-runtime`）→ 只从共享模块表 `require('react')`，未使用被移除的 API。
  - **pi-ai 1.8 / 1.9 目录变更** → `opencode-go` 移除了 `kimi-k2.7-code`、`hy3`、`hy4-preview`，显式 `models` 条目会失去目录默认值；插件的可见性写入自带 `api`、`baseURL`、`reasoningEfforts`，且按真实目录 id 过滤，消失的 id 自然丢弃。
  - **`models` Remote namespace / Session 数据与投影拆分 / agent-loop 工厂方法移除** → 均未使用。
- 改动：`engines.dsh` 放宽为 `>=0.2.1-rc.5 <0.4.0`，版本提到 0.7.0，README 增加「0.3.0 兼容说明」。
- 与上游的关系：0.6.18 已经修过「credentials 按需解析」，本次不再重复实现，直接以上游实现为准。
- 未能验证的部分：本机装的是 0.2.2-rc.5，没有真实 0.3.0 宿主可跑；结论来自静态核对官方升级指南与代码接缝，首次在 0.3.0 上加载时应重点看 `/status` 的 `wiring` 与设置分区是否正常。

## 阶段 12：收窄到 DSH 0.3.0+，修复上下文溢出误隔离（0.7.1）

- 用户确认只支持 0.3.0 及以上：`engines.dsh` 由 `>=0.2.1-rc.5 <0.4.0` 改为 `^0.3.0-rc.2`，`engines.node` 提到 `>=24.22.3`，CI 矩阵改为 Node 24/26。
- 0.3.0 把 HTTP 413 归为 `CONTEXT_WINDOW_EXCEEDED`（旧 `INVALID_REQUEST`），并自己做溢出恢复/压缩。旧实现把这类错误按 `UNKNOWN` 处理：`recordFailure()` 会把该模型在活跃账号上隔离 30 分钟，`handleStream` 还会尝试换号——对超长请求换号结果一样，只会误伤账号与缓存。
- 现在 `failover.js` 新增 `REQUEST` 分类：`CONTEXT_WINDOW_EXCEEDED`、`INVALID_REQUEST`、400/404/409/413/422、`payload/request/image too large` 等请求级失败不标记 retryable/switchable；`handleStream` 不换号重试；`recordFailure` 不隔离模型，错误直接交还 DSH 处理。
- 保留 0.6.17 的辅助调用头修复与 0.7.0 的 0.3.0 兼容说明；`@deepseek-ai/dsh-llm-pi-ai/provider` 行迁移留待 0.3.0 宿主可用后实测再做。
- 测试：120 项（新增上下文溢出分类、超长 prompt 不换号不隔离模型的回归用例）。

## 阶段 13：0.3.0 的状态路由 401（web 路由默认要认证）

- 现象：DSH 0.3.0-rc.2（12/14 构建）下，插件在插件管理器里 `enabled=true / fiberPhase=active`，但 UI 拉不到状态，看起来像「插件看不到」。
- 根因不在插件代码本身：0.3.0 给每个 web 路由加了认证策略，**`auth` 缺省就是 `required`**。插件 `webServer.register` 时没声明 `auth`，于是 `/opencode-cache-router/status` 对本机桌面壳（页面走 dsh-app://，没有浏览器 cookie）一律返回 401。0.2.x 没有认证层，所以旧版照常工作。
- 修复：`statusRouteAuth` 按连接来源判定——本机回环（`127.0.0.1` / `::1` / `::ffff:127.0.0.1`）与进程内调用放行匿名，其余来源仍要求认证；一并作为 `webServer.register({ ..., auth: statusRouteAuth })` 的字段。老版本 DSH 会忽略这个字段，无副作用。
- 验证：`/status` 从 401 → 200；`wiring` 三项全 true；121 个用例通过（新增 auth 策略用例）。
- 另一个独立问题：凭证库里两把 key 打网关 `/models` 都是 401，导致 `catalog=0`、模型可见性列表为空；需要用新签发的 key 重新填。
- 未验证：真实浏览器里的面板渲染（本机无浏览器控制工具），刷新页面后应恢复。

## 阶段 14：新模型看不到——目录请求带失效 key 返 401

- 现象：DeepSeek 12/14 新模型在插件的模型可见性列表里看不到。
- 网关目录里确认到两个事实：`deepseek-v4.1-flash` 的显示名已改成 **DeepSeek V4.1 Flash 1214**；并新增了 **`deepseek-v4.1-flash-fast`（DeepSeek V4.1 Flash 1214 Fast）**。
- 根因：`/models` 是公开接口（匿名 200），但 `fetchCatalog` 会带上当前账号 key。凭证库里两把 key 已失效，带 key 请求返回 401 → 整个目录为空 → 插件里什么都看不到，不只是新模型。
- 修复：`fetchCatalog` 在带 key 收到 401/403 时自动退回匿名重试（不带 if-none-match），目录不再受失效凭证影响。
- 验证：`catalog` 从 0 恢复到 32 个可用模型，`deepseek-v4.1-flash-fast` 在列表中；122 个用例通过。
- 注意：模型选择器只显示 `modelFilter` 里勾选的模型。当前 filter 是 `deepseek-v4-pro, deepseek-v4.1-flash`，新模型需要在「模型可见性」里勾选后点「应用可见性」才会出现在选择器里。

## 阶段 15：模型可见性列表只显示 id，新模型"看不到"（0.7.4）

- 现象：DeepSeek 12/14 模型（`deepseek-v4.1-flash` 显示名变成 "DeepSeek V4.1 Flash 1214"、新增 `deepseek-v4.1-flash-fast`）在「模型可见性」里看不到。
- 事实核查：运行中插件 `catalog=32`，三条 deepseek 模型都在；`deepseek-v4.1-flash-fast` 也在。数据没问题。
- 根因：面板的每一行只渲染 `model.id`，不渲染 `model.name`。所以新模型的显示名（含 1214）从未出现在界面上；`deepseek-v4.1-flash` 的 id 没变、显示名变了，看起来就像"还是旧模型"。
- 修复：每行在 id 后补上显示名（与 id 不同才显示，带省略号和 title），搜索本来就能按名称匹配。
- 顺带：`PLUGIN_VERSION` 常量停留在 0.7.1（与 package.json 不同步），改为 0.7.4；状态接口的版本号从此如实反映版本。
- 使用提示：选择器只显示已勾选的模型；新模型要在面板里勾选并「应用可见性」后才会出现在模型选择器。

## 阶段 16：发版一致性收尾（0.7.5）

- 修 README / HANDOFF 里遗留的旧版本引用：离线包名 `0.7.1.tgz` → `0.7.5.tgz`、当前版本 `0.7.1` → `0.7.5`、用例数 `120`/`85` → `122`、发版命令 `pnpm pack` → `npm pack`。
- 更新两条已过时的「已知限制」：`/status` 不再是"无鉴权"（本机回环匿名、网络请求需浏览器凭证）；插件已向 awesome-dsh-plugin 投稿（PR #23600），不再是"不在插件市场收录"。
- 0.7.5 本身没有功能改动，只是把文档与版本号对齐，并让 Release 附件与 README 一致。

## 阶段 17：修掉剩余的两处旧版本引用（0.7.6）

- HANDOFF 里 `Node ≥ 20` 与 `engines.node ≥ 24.22.3` 不一致，改为与 package.json 对齐；离线安装示例里的 `0.3.0.tgz` 改为当前版本。
- README 安装示例的 tgz 名同步到当前版本，并注明 `releases/latest/download/dsh-opencode-cache-router.tgz` 是稳定链接；发版流程补上「另传一份不带版本号的 tgz」这一步。
- 这两处属于 0.7.5 发版时漏改的文档，0.7.6 一并修正。

## 阶段 18：适配 DSH 0.4.0-rc.1（0.7.7）

- 现象：DSH 升到 0.4.0-rc.1 后插件被判不兼容，`/status` 404。插件管理器返回 `incompatible-version`：`engines.dsh: ^0.3.0-rc.2` 不包含 0.4.0-rc.1。
- 核对 0.3.0-rc.2 → 0.4.0-rc.1 的升级指南，逐项对照插件实际用到的接缝：
  - `cordis-associate-colon`（关联服务键 `:`）：插件只用四个非关联服务键，不受影响。
  - `cordis-event-options`（`ctx.on` 布尔 `prepend` 移除）：插件本来就传 `{ prepend: true }`。
  - `cordis-std-timer`（timer → `std:timer`）：插件不注入 `timer`，不读 `ctx.timer`。
  - `llm-type-map-declarations`（类型声明迁到 `@deepseek-ai/dsh-llm/types`）：插件不 import 任何 `@deepseek-ai/*` 包。
  - `pi-ai-1-10` / `pi-ai-1-11` 目录移除部分 `opencode-go` 模型：显式 `models` 条目自带路由级 `api`/`baseURL` 与模型级 `reasoningEfforts`，仍可解析；消失的 id 随目录刷新自然消失。
  - 其余（agent-loop、session 数据/投影、exec-host、workspace、forge、CUA 等）插件均未使用。
  - 现场核对：`llm/stream`、`llm-pi-ai/request-headers`、`webServer`（`WebAuthenticationRule`）、`settings.prepareDocument`、客户端四个 slot（`settings.section`、`sidebar.panellist`、`sidebar.footer.action`、`main`）在 0.4.0-rc.1 中都在。
- 改动：`engines.dsh` 放宽为 `^0.3.0-rc.2 || ^0.4.0-rc.1`（同时支持 0.3.x 与 0.4.x），版本提到 0.7.7，README 增加「0.4.0 兼容说明」。
- 验证：重新加载插件后 `/status` 200、`wiring` 三项 true、模型目录正常；122 个用例通过。
