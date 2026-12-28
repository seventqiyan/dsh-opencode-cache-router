# dsh-opencode-cache-router

[![CI](https://github.com/seventqiyan/dsh-opencode-cache-router/actions/workflows/ci.yml/badge.svg)](https://github.com/seventqiyan/dsh-opencode-cache-router/actions/workflows/ci.yml)

**让 OpenCode Go 的多个订阅账号，像一条稳定的长连接那样工作。**

这是一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件：

- **缓存感知路由** —— 一条会话固定复用同一个上游路由 id，让提示词前缀缓存真正命中；
- **账号池** —— 多个 OpenCode Go 账号按实时配额自动分配，一个号额度用尽就把流量交给下一个；
- **故障转移** —— 认证失效、额度耗尽、限流、上游 5xx 分类处理，整池耗尽时还能交给备用 provider；
- **额度管家** —— 5h / 周 / 月三窗口用量、趋势预测、80%/95% 告警、官方结算数据，都在同一个面板里。

---

## 为什么需要它

上游的大模型网关普遍有**提示词前缀缓存**：同一段前缀重复出现时，后面的请求只需要处理新增的 token，价格是输入价的零头。但这份缓存挂在「某个会话 id」上——如果每次请求用的 id 不同，缓存永远命中不了，你会一直按全价为同样的系统提示词付费。

而多账号切换天生和缓存冲突：换个号就等于换个路由 id，缓存清零，下一轮又是一次全量 prefill。

这个插件就是为了同时拿到这两样：**号池里可以换号，但同一个账号上的路由 id 会被原样复用**——切走再切回，缓存仍然有效；换到新账号的第一轮必然是冷的。

本机实测：约 2k 提示词的短会话命中率稳定在 **47.9%**（网关按 1024 Token 块缓存）；长上下文、以增量输入为主时会明显更高。热状态下同一条会话零轮换。

---

## 它怎么判断

每一轮请求前，插件只看一件事：**这条路还热着吗？**

| 情况 | 决策 | 理由 |
|---|---|---|
| 会话第一次请求 | `create` | 分配新的路由 id |
| 命中率 ≥ 阈值 | `keep` / `warm` | 缓存有效，什么都不做 |
| 连续两轮冷 | `rotate` | 一次冷可能是 prefill 的正常代价，连续两次才说明路由真的失效 |
| 空闲超过 TTL | `rotate` | 上游缓存大概率已经过期 |
| 提示词前缀被改写 | `rotate` | 前缀变了，旧缓存必然失效 |
| 冷且持续偏慢 | `rotate` | 冷路由本来就没什么可失去的，换一条试试 |
| 热但偏慢 | `keep` | **不换**——丢掉前缀缓存比多等几秒贵得多 |

写进请求头的只有 `x-opencode-session` 一个字段，不碰任何其他参数。

---

## 账号池

- 定时读每个账号的 `/usage`，按**压力最小**选号，而不是轮询；
- 同一个号在冷却期内不会被重复选中（认证失效、限流、额度耗尽各有独立冷却时间）；
- 单个模型在某个号上连续 5xx，会把这**一个模型**在该号上隔离，不影响同号的其他模型；
- 会话中途换号时，把你配置的**备用 provider/模型**接上，而不是直接把错误抛给用户；
- 活动账号的密钥会被镜像进 provider 的凭据引用，**换号不需要重启 DSH**；
- 辅助调用（`/compact`、自动评审、摘要）同样复用会话路由并写入 `x-opencode-session`，不会在网关侧报 `MissingSessionID`；
- 失败只记录**错误码**（`invalid-key` / `not-subscribed` / `quota` / `rate-limit`），由界面按语言翻译，不再把中文文案写进状态。

---

## 面板

设置里多一个 **OpenCode 路由** 分区，默认落在账号页，共五个标签：

| 标签 | 内容 |
|---|---|
| **账号** | 每个账号一张卡：名称/密钥状态/当前/可用/告警 + 启用与切号 + 三窗口额度 + 名称与密钥输入 + 保存/上移/下移/删除；顶部可一键添加账号 |
| **概览** | 请求数、命中率、轮换、成本四个指标；决策原因分桶；会话表（账号/会话/路由/命中/首字+速度/轮换）；最近请求 |
| **额度** | 每账号 5h/周/月趋势图（实线=已用，虚线橙=按当前速率外推），预测触顶时间；官方 Console 结算数据（7/30/90 天）与月末花费预测 |
| **模型** | 模型可见性勾选（搜索、全选/全不选、立即刷新目录、应用可见性） |
| **设置** | 路由/容灾/缓存/冷却/高级等全部配置 |

侧边栏左下角还有一张**额度小卡**：显示当前账号的三个窗口，`‹ ›` 可快速翻看其他账号，旁边的「切到此号」一键切换（对方已是当前账号时显示 `active`）。

### 额度告警与预测

- 任一窗口 **≥80%** 记 warning，**≥95%** 或预计 **1 小时内触顶** 记 critical；
- 面板顶部横幅、账号卡角标、侧栏卡的圆点颜色三处同步；
- 预测按窗口自适应取样（5h → 最近 2 小时、周 → 24 小时、月 → 3 天），用最小二乘斜率，避免 1% 台阶把 ETA 抖成小时级；
- 任一窗口 **≥90%** 时，额度轮询自动从 10 分钟加密到 **2 分钟**，恢复后自动退回。

### 更新提示

启动时与每 24 小时检查一次 GitHub Releases；有新版本时面板顶部提示，可跳转 release、复制安装命令、忽略。离线或限流时完全静默，不会打扰使用。

---

## 模型可见性

模型选择器里有几十个模型时很难找。插件把网关的真实模型目录读下来（带 ETag），你在设置页勾选想要的，它会写进 provider 配置——**即时生效，不需要重启**。

同时它会自己声明这三项，缺一不可：

```yaml
api: openai-completions      # 显式声明协议，兼容未内置该 provider 的 pi-ai 版本
baseURL: https://opencode.ai/inference/go/v1
reasoningEfforts: { off: none, high: high }   # 键只能是 DSH 认识的档位名
```

> **说明**：DSH 0.2.2 使用的 pi-ai 已内置 `opencode-go` 的端点与模型目录；`cordis.patch.yml` 里显式声明 `api` / `baseURL` 是为了兼容未内置该 provider 的 pi-ai 版本，显式声明优先、不会冲突。写推理档位时键必须是 DSH 认识的 `off|minimal|low|medium|high|xhigh|max`，网关的 `none` 会被映射成 `off`，不认识的档位直接丢弃，否则整次写入会被打回。

---

## 安装

从 GitHub 安装（推荐）：

```sh
dsh plugin --profile <profile> add https://github.com/seventqiyan/dsh-opencode-cache-router
```

或用 release 里打出的 `dsh-opencode-cache-router-0.7.7.tgz` 离线安装（固定链接 `releases/latest/download/dsh-opencode-cache-router.tgz` 始终指向最新版）：

```sh
dsh plugin --profile <profile> add /绝对路径/dsh-opencode-cache-router-0.7.7.tgz
```

也可以在 DSH 里 **插件 → 添加插件** 填入上述路径，启用后刷新页面。

### 环境要求

| 项 | 要求 |
|---|---|
| DSH | `^0.3.0-rc.2 \|\| ^0.4.0-rc.1`（0.3.0-rc.2 起；0.2.x 不再支持） |
| Node | ≥ 24.22.3（DSH 0.3.0+ 的最低要求；Windows 另支持 26.13.1+） |
| 必需服务 | `llm`、`webServer`、`credentials`、`settings`（桌面版均自带） |

### 0.4.0 兼容说明

DSH 0.4.0 的破坏性变更逐项核对后都与本插件无关：

- **Cordis 关联服务键改用 `:`**（`remote:<ns>`、`connection:authentication`、`uiSession:…`）——插件只用 `llm` / `webServer` / `credentials` / `settings` 四个非关联服务键；
- **`ctx.on` / `ctx.once` 不再接受布尔 `prepend`**——插件从一开始传的就是 `{ prepend: true }`；
- **Timer 迁到 `std:timer`**——插件不注入 `timer`，也没用 `ctx.timer`；
- **LLM 类型映射表改在 `@deepseek-ai/dsh-llm/types` 声明**——插件不 import 任何 `@deepseek-ai/*` 包；
- **pi-ai 1.10 / 1.11 目录移除部分 `opencode-go` 模型**——插件的模型可见性写入自带路由级 `api: openai-completions`、`baseURL` 和模型级 `reasoningEfforts`，显式条目仍然可解析；已移除 id 会随目录刷新自然消失。

`engines.dsh` 因此放宽为 `^0.3.0-rc.2 || ^0.4.0-rc.1`，同时支持 0.3.x 与 0.4.x；旧范围的预发布元组问题（`<0.3.0` 排他、`^0.3.0-rc.2` 不含 0.4.0）均已处理。

### 0.3.0 兼容说明

DSH 0.3.0 把 Cordis 升到 4.x、客户端升到 React 19，并调整了会话与模型目录接口。逐项核对如下：

- **没有直接 import 任何 `@deepseek-ai/*` 包**，只用 `llm` / `webServer` / `credentials` / `settings` 四个服务，所以 Cordis 升级不影响它；
- 客户端只从共享模块表 `require('react')`，且没有使用 React 19 移除的 API（`ReactDOM.render`、`findDOMNode`、字符串 ref、函数组件的 `defaultProps` 等），可以直接运行在 React 19 上；
- 四个服务全部「用时再取 + try/catch」，Cordis 4 统一服务访问错误后也不会让插件挂掉；
- `engines.dsh` 为 `^0.3.0-rc.2 || ^0.4.0-rc.1`：同时支持 0.3.0-rc.2 起与 0.4.0-rc.1 起两条线，0.2.x 不再兼容。旧版写的是 `<0.3.0`，这个范围**排他**，DSH 会在安装/激活阶段直接拒绝该插件，代码一行都不会执行——这就是 0.3.0 上「插件不兼容」的真因；0.4.0-rc.1 上同理（旧的 `^0.3.0-rc.2` 不含 0.4.0）；
- 0.3.0 把 HTTP 413 归为 `CONTEXT_WINDOW_EXCEEDED` 并自行做溢出恢复；插件侧同步把上下文溢出与其余 4xx 归为**请求级失败**：不换号重试、不隔离模型，把处理权交回 DSH，避免一次超长请求把模型在账号上误封 30 分钟。

---

## 快速上手

1. **填密钥** —— 设置 → **OpenCode 路由** → 账号页，把 key 粘进账号卡并保存。新加的账号点「保存密钥」会先保存账号、再写入密钥；填了密钥直接点「保存」也会一并提交。密钥写入 DSH 凭据服务，不进配置文件，也不会回显。
2. **选模型** —— 模型标签里勾选要出现在模型选择器里的模型，点「应用可见性」，立即生效。
3. **验证** —— 打开 `GET http://127.0.0.1:<端口>/opencode-cache-router/status`，应该返回 200，且 `accounts[].keyConfigured` 为 `true`。

装好之后你会看到：

- 设置里多一个 **OpenCode 路由** 分区；
- 侧边栏左下角一张额度卡，显示当前账号的用量与实时吞吐，可翻看账号、一键切号；
- 模型选择器里，这个 provider 显示为 **OPENCODE-GO路由**（可在 profile 的 `displayName` 里改）。

---

## 配置项

全部项都能在设置页「设置」标签里改，也存在 `~/.dsh/storages/opencode-cache-router/settings.json`。

| 键 | 默认 | 说明 |
|---|---|---|
| `warmThresholdPct` | `30` | 命中率低于它算「冷」 |
| `minRotationGapMs` | `60000` | 两次轮换的最小间隔 |
| `cacheTtlMs` | `3600000` | 空闲超过这个时间视为缓存已冷 |
| `speedGate` / `slowStreak` | `true` / `2` | 冷路由连续偏慢几轮后轮换 |
| `usageRefreshMs` | `600000` | 配额刷新间隔（≥90% 时自动降到 2 分钟） |
| `softLimitPct` | `100` | 低于 100 会提前把流量迁到更空闲的号 |
| `exhaustedPct` | `100` | 判定账号耗尽的阈值 |
| `maxStreamAttempts` | `3` | 一次请求最多试几个号 |
| `fallback` | 空 | 整池耗尽时交给哪个 provider / 模型 |
| `mode` | `enabled` | `observe` 只记录决策、不改请求头；`dryRun` 同理便于排障 |
| `poolEnabled` | `true` | 热路由池：新会话复用已知热的路由 id |
| `allowCoexistence` | `false` | 检测到其他插件也在改写同一个头时，默认降级为只观测 |
| `updateCheck` | `true` | 是否在启动/每 24h 检查新版本 |
| `catalogSync` | `true` | 新模型是否自动写进 provider 配置 |

---

## 状态接口

`GET /opencode-cache-router/status` 返回完整状态文档（**已脱敏**：不含密钥、不含提示词、会话 id 打码）。主要字段：

| 字段 | 内容 |
|---|---|
| `wiring` | `headers` / `stream` / `web` 三个钩子是否挂上 |
| `accounts[]` | 每个账号的状态、用量百分比、趋势历史与预测、告警等级、是否已配密钥 |
| `stats` | 请求数、轮换数、按原因分类的决策计数 |
| `sessions[]` | 每条会话的路由 id、轮换次数、最新命中率、TTFT、吞吐、成本 |
| `cost` | 按网关价目对实测 token 的成本估算 |
| `report` | 官方 Console CSV 的结算数据（滞后，与 `cost` 口径不同） |
| `catalog` | 模型目录、可见性与漂移 |
| `routes` | 当前 DSH 里可用的 provider / 模型（设置页下拉的数据源） |
| `update` | 最新 release 版本与可用性（检查失败时为空） |

`POST` 支持的动作：`switch`、`set-key`、`remove-account`、`sync-models`、`models`、`refresh-usage`、`refresh-catalog`、`report`、`probe`、`describe`、`config`。

写操作会校验 `Origin`：跨站请求直接 403，本地无 Origin 的调用（curl、DSH 界面）放行。

> `cost` 是本地实时估算，`report` 是官方结算数据。两者口径不同，面板分开显示，别把估算当账单。

---

## 健壮性

- **损坏数据降级**：状态文件里的异常样本、非数组目录、`NaN` 配额、非法更新链接都会被净化，面板降级显示而不是白屏；
- **接口防护**：非法 JSON → 400，超大 body → 400，未知动作 → 400，跨域写 → 403；
- **凭据服务迟到**：插件在激活时若凭据服务尚未注册，会在每次读写密钥时重新获取，热重载后无需重启即可恢复；
- **网络超时**：`/usage`、官方 CSV、模型目录、更新检查都有显式超时；
- **有界内存**：会话数、每会话样本数、账号历史点、热路由池都有上限；
- **0.3.0 上下文溢出语义**：`CONTEXT_WINDOW_EXCEEDED` / 413 / 其余 4xx 归为请求级失败——不换号重试、不隔离模型，交给 DSH 0.3.0 的自动溢出恢复与压缩处理；
- 核心逻辑是纯函数，122 个单元测试 + 模拟网关端到端验收覆盖。

---

## 已知限制

- 界面文案目前只有中/英两种；
- 并发会话无法各自绑定一个账号（需要自建 adapter，成本高于收益，未做）；
- 官方 CSV 只覆盖已结算数据，当天有延迟；
- `/status` 本机回环匿名可读（不含密钥值）；来自网络的请求需要 DSH 的浏览器凭证；
- 未发布到 npm；已向 awesome-dsh-plugin 投稿（PR #23600），分发以 GitHub / tgz 为准；
- Free 通道不做——上游按账号/IP 判免费额度，插件层面无法端到端验证。

---

## 开发

无运行时依赖，只 import Node 内置模块和 DSH 自身提供的库。

```sh
node --test                                        # 122 个单元测试
npm run check                                      # node --check 全部入口
node scripts/live-check.mjs --mock                 # 离线端到端（内置假网关）
node scripts/live-check.mjs --key-file <path>      # 真实网关四轮缓存验收
node scripts/live-combined.mjs --key-file <path>   # 真实双账号 + 选号 + 缓存 + 成本
```

`--mock` 模式会起一个本地假网关，整个流程完全离线可跑，CI 里跑的就是它。

### 代码结构

决策、选号、失效分类、前缀指纹、成本、趋势这些核心逻辑全是**纯函数**，不依赖 Host，所以能单独测试：

```
index.js              Cordis 入口：选号/镜像、头决策、容灾、测量、状态接口
lib/decision.js       路由决策（纯函数，整个决策矩阵在这里）
lib/accounts.js       账号池：健康闸门与选号顺序
lib/failover.js       失败分类
lib/prefix.js         提示词前缀指纹
lib/cost.js           成本估算
lib/trend.js          额度历史、窗口预测与告警等级
lib/catalog.js        模型目录读取、归一化、映射成 provider 条目
lib/state.js          会话状态持久化（含损坏自愈）
lib/metrics.js        路由 id、命中率、TTFT/吞吐
lib/http.js           状态接口（含 GET/HEAD/POST、Origin 校验与 500 兜底）
lib/status.js         状态文档（脱敏）
lib/config.js         配置归一化与钳制
lib/pool.js           热路由池
lib/usage.js          /usage 读取与耗尽判定
lib/account-state.js  账号状态与额度缓存持久化
lib/report.js         官方 CSV 解析与聚合
lib/conflicts.js      共存检测
lib/update.js         版本比较与安装命令
client.js             浏览器端设置分区、账号卡与额度卡
```

### 版本

当前版本 **0.7.7**（DSH 0.3.0-rc.2 / 0.4.0-rc.1 起）。发版流程：`package.json` / `PLUGIN_VERSION` / README 版本号同步 bump → `node --test` → `npm pack` → 打 tag 并附 tgz 到 GitHub Release（另上传一份不带版本号的 `dsh-opencode-cache-router.tgz`，供 `latest/download/` 固定链接使用）。


