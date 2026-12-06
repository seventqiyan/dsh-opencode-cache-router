# OpenCode 路由（dsh-opencode-cache-router）

把四个参考仓库的长处合成一个 DSH 插件：账号池与配额容灾、缓存感知路由、会话头守卫、可自证的控制台。

## 一次请求经历什么

```
llm/stream
 ├─ 选号：手动置顶 > 缓存亲和 > 额度压力最低 > 同压力下更快的号
 ├─ 镜像密钥：把该号的 key 写进 provider 的 apiKeyRef（逐次 resolve，无需重启）
 ├─ 前缀指纹：系统提示词改写 / 历史被压缩 → 本轮标记为"必然冷"
 ├─ 决策路由 id：新建 / 沿用 / 轮换（连续两次冷、或冷且连续偏慢才轮换）
 ├─ 失败（未吐字）：AUTH→账号冷却｜QUOTA→标记耗尽并按重置时间恢复｜429→短冷却
 │                 └─ 改写密钥后经完整流水线重派，最多 3 次；已吐字则原样抛出
 └─ 测量：命中率、TTFT、Tokens/s、tokens → 样本；成本按网关价目累加
```

## 关键机制

**选号是全局的。** 网关一个 provider 只有一个凭据位，pi-ai 每次请求解析 `apiKeyEnv`，所以"切号"就是把该凭据指向另一个账号的 key，下一次请求自动生效。同一时刻只有一个账号在服务；当前账号未耗尽（默认 `softLimitPct=100`）时不会为了几百分点额度主动切走，避免丢掉热缓存。

**只换路由 id 也能提速。** 不同 routing id 落到网关的不同后端，速度可能相差数倍。决策有两条独立判据：命中率（冷 → 换）与速度（冷且连续偏慢 → 换）；**热的 routing id 绝不因速度被换**，丢前缀缓存的代价高于几秒 TTFT。

**前缀指纹替代折叠账本。** 从 `llm/stream` 的 options 读 `system` 与 `messages` 计算指纹：系统提示词变化、消息数下降（压缩/折叠）意味着下一条本来就会冷，此时换 id 不额外付出代价。

**热路由池。** 轮换下来且实测命中率达标的路由 id 会入池，同账号的新会话可以接管它，省掉一次全额 prefill。

**成本与账单分开。** `cost` 是本地按网关价目（USD/百万 tokens，含 cache read）对实测 tokens 的估算；`report` 是官方 Console CSV 的结算数据，两者口径不同，面板分列。

## 可视化配置

设置 → **OpenCode 路由**（或侧边栏同一页）顶部的「配置」就是全部可调项，点「保存配置」即时生效，无需重启：

- **账号与密钥**：每行改名称、套餐、凭据引用；粘贴 key 点「保存密钥」写入 DSH 凭据服务（只显示掩码）；可添加/删除账号；每行可一键切换。
- **容灾与配额**：当前账号（自动/指定）、优先换号阈值、耗尽判定、额度刷新秒数、凭据失效冷却、单模型隔离时长、最大尝试次数、回退 provider / 模型 / 整池耗尽时回退。
- **缓存路由**：模式（生效/仅观测/演练）、命中率阈值、最小轮换间隔、空闲视为冷、速度门控及三项阈值、提示词改写视为冷、热路由池与入池门槛、允许共存、外部头部策略、调试日志。

写入位置：`$DSH_HOME/storages/opencode-cache-router/settings.json`，启动时覆盖 bundle patch 的同名键（bundle 只提供默认值）。密钥不进该文件，只在凭据服务里。损坏的覆盖文件会被移到 `settings.json.corrupt-<ts>` 后按默认值启动。

对应接口：`POST {"action":"config","patch":{…}}`；`set-key` 写密钥；`switch` 切号。

## 官方用量（真实 CSV）

`/console/api/v2/usage/export?range=7d|30d|90d` 用订阅 API Key 即可读取（实测 200 + `text/csv`），列含 `day,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cost_micro_cents,cost_usd`。插件按账号分别拉取并合并，面板给出区间请求数、tokens、官方结算费用、按模型明细，可切 7/30/90 天。

## 三个入口

- **设置 → OpenCode 路由**：完整控制台。
- **侧边栏图标**：同一控制台整页打开（`sidebar.panellist` + `main`，key 均为 `opencode-cache-router`）。
- **输入框模型标签**：为 OpenCode 路由的模型追加实测命中率（`conversation.input.model.label`；single 槽会替换整个标签，因此始终渲染模型名）。

## 四协议

不自研协议转换：`llm-pi-ai` 通过 pi-ai 内置的 `opencode-go` provider 按模型声明选择 `openai-completions` / `openai-responses` / `anthropic-messages` / `google-generative-ai` 端点，插件只负责账号、路由与计量。

## 额度趋势与预计耗尽

每次 `/usage` 刷新都会把三个窗口的百分比追加到 `accounts.json` 的 `history`（每账号最多 120 点）。

- 「账号使用趋势」用内联 SVG 画三条曲线（5h / 周 / 月），横轴为快照时间，纵轴 0–100%；
- 「预计额度耗尽」按最近 10 个点、6 小时窗口线性估算速率（%/小时），剩余额度 ÷ 速率得到 ETA；若 ETA 晚于该窗口的重置时间，则显示「重置前不会耗尽」；样本不足或速率为 0 时显示「持平 / —」。

- 启动时与每 24 小时检查一次 GitHub Releases，有新版本在面板顶部提示（可关闭、可复制安装命令、可跳转）；离线/限流静默。`updateCheck` 可关闭。
- 渲染性能实测（50 会话 × 10 样本、32 模型、2×60 历史点、30 天账单）：单次渲染约 **9.75 ms**，轻载 0.61 ms；5 秒轮询下占比 <0.3%，因此不采用"懒渲染"，保留全标签常驻以换取切换零延迟。

- 任一季度窗口 ≥90% 时，额度轮询自动从 10 分钟缩短到 2 分钟（`quotaSnapshot` 驱动，无需重启）。
- 图表数据点带原生 hover 提示（日期 + 百分比/花费）。
- 账号「上移 / 下移」可调回退顺序，账号区显示 `回退顺序：A → B`。

- 预测按窗口自适应取窗口（5h→2 小时、周→24 小时、月→3 天）并用最小二乘斜率，避免 1% 台阶把 ETA 抖成小时级；官方花费预测排除当天未结算数据。
- 额度 ≥80% 记 warning、≥95% 或预计 1 小时内触顶记 critical，状态接口按账号返回 `alert`，面板顶部与账号卡显示对应提示。
- 宿主的失败只存错误码（`invalid-key` / `not-subscribed` / `quota` / `rate-limit`），由客户端按语言翻译。
- 写操作接口校验 `Origin`：跨站请求直接 403，本地无 Origin 的调用放行。

- 官方 Console CSV 还提供按天的结算数据（`byDay`）：额度页额外画「官方用量趋势」（每日花费 + 月末外推），与本地百分比图并存——百分比只有本地有历史，钱只有官方有结算口径。

不引入图表库，也不注入 <style>：所有图形都是 `svg` + 主题 token。

## Free 通道（未实现，有意为之）

仓库里只保留 [examples/free-channel.patch.yml](../examples/free-channel.patch.yml) 的 provider 行示例，不在插件内实现。原因是一次实测结论：

```
GET  /inference/v1/models        → 200（可列出 big-pickle 等免费模型）
POST /inference/v1/chat/completions
  官方 CLI UA + Bearer public    → 429 FreeUsageLimitError
  不带 UA + Bearer public        → 429 FreeUsageLimitError
```

上游按账号/IP 判定免费额度，返回 "Free usage limit reached"。即使照搬 Bun worker + UA 伪装，在同样网络下也无法推理，因此不做重复实现；需要免费额度时请使用已实现该通道的插件，或更换网络身份。

## 限制

- 同一时刻只有一个账号在服务（网关只有单一凭据位）；切号是全局行为。
- **不提供"绕过网关直连 DeepSeek 官方"的旁路**：OpenCode Go 也没暴露上游厂商开关，`x-opencode-session` 只把会话钉在某个后端。`fallback.onCapacity` 仅在所有账号耗尽时把这一条请求交给 DeepSeek 官方路由（容灾，不是旁路）。
- 路由 id 只是给网关的路由提示；上游若忽略，换 id 无收益，面板会持续显示低命中。
- 命中率依赖上游返回 `cacheReadTokens`；不返回该字段的网关不会触发轮换。
- 不做 Free 通道默认启用、不做自研四协议转换（`llm-pi-ai` 已按模型协议处理）。
- 不改 `globalThis.fetch`，内部异常只记日志，绝不让推理失败。
