# dsh-opencode-cache-router

[![CI](https://github.com/seventqiyan/dsh-opencode-cache-router/actions/workflows/ci.yml/badge.svg)](https://github.com/seventqiyan/dsh-opencode-cache-router/actions/workflows/ci.yml)

**让 OpenCode Go 的多个订阅账号，像一条稳定的长连接那样工作。**

这是一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件。它做三件事：

- **缓存感知路由** —— 一条会话固定复用同一个上游路由 id，让提示词前缀缓存真正命中；
- **账号池** —— 多个 OpenCode Go 账号按实时配额自动分配，一个号额度用尽就把流量交给下一个；
- **故障转移** —— 认证失效、额度耗尽、限流、上游 5xx 分类处理，整池耗尽时还能交给备用 provider。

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
- 活动账号的密钥会被镜像进 provider 的凭据引用，**换号不需要重启 DSH**。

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

或用仓库根目录打出的 `dsh-opencode-cache-router-0.6.15.tgz` 离线安装：

```sh
dsh plugin --profile <profile> add /绝对路径/dsh-opencode-cache-router-0.6.15.tgz
```

也可以在 DSH 里 **插件 → 添加插件** 填入上述路径，启用后刷新页面。

### 环境要求

| 项 | 要求 |
|---|---|
| DSH | `>=0.2.1-rc.5 <0.3.0`（开发与验证使用 `0.2.2-rc.5`） |
| Node | ≥ 20 |
| 必需服务 | `llm`、`webServer`、`credentials`、`settings`（桌面版均自带） |

---

## 快速上手

1. **填密钥** —— 设置 → **OpenCode 路由** → 账号与密钥，把每个账号的 key 粘进去保存。密钥写入 DSH 凭据服务，不进配置文件，也不会回显。
2. **选模型** —— 勾选要出现在模型选择器里的模型，点「应用可见性」，立即生效。
3. **验证** —— 打开 `GET http://127.0.0.1:<端口>/opencode-cache-router/status`，应该返回 200，且 `accounts[].keyConfigured` 为 `true`。

装好之后你会看到：

- 设置里多一个 **OpenCode 路由** 分区；
- 侧边栏左下角一张额度卡，显示每个账号的 5h / 周 / 月用量和实时吞吐；
- 模型选择器里，这个 provider 显示为 **OPENCODE-GO路由**（可在 profile 的 `displayName` 里改）。

---

## 配置项

全部项都能在设置页「高级」里改，也存在 `~/.dsh/storages/opencode-cache-router/settings.json`。

| 键 | 默认 | 说明 |
|---|---|---|
| `warmThresholdPct` | `30` | 命中率低于它算「冷」 |
| `minRotationGapMs` | `60000` | 两次轮换的最小间隔 |
| `cacheTtlMs` | `3600000` | 空闲超过这个时间视为缓存已冷 |
| `speedGate` / `slowStreak` | `true` / `2` | 冷路由连续偏慢几轮后轮换 |
| `usageRefreshMs` | `600000` | 配额刷新间隔 |
| `softLimitPct` | `100` | 低于 100 会提前把流量迁到更空闲的号 |
| `exhaustedPct` | `100` | 判定账号耗尽的阈值 |
| `maxStreamAttempts` | `3` | 一次请求最多试几个号 |
| `fallback` | 空 | 整池耗尽时交给哪个 provider / 模型 |
| `mode` | `enabled` | `observe` 只记录决策、不改请求头；`dryRun` 同理便于排障 |
| `poolEnabled` | `true` | 热路由池：新会话复用已知热的路由 id |
| `allowCoexistence` | `false` | 检测到其他插件也在改写同一个头时，默认降级为只观测 |

---

## 状态接口

`GET /opencode-cache-router/status` 返回完整状态文档（**已脱敏**：不含密钥、不含提示词、会话 id 打码）。主要字段：

| 字段 | 内容 |
|---|---|
| `wiring` | `headers` / `stream` / `web` 三个钩子是否挂上 |
| `accounts[]` | 每个账号的状态、用量百分比、是否已配密钥 |
| `stats` | 请求数、轮换数、按原因分类的决策计数 |
| `sessions[]` | 每条会话的路由 id、轮换次数、最新命中率、TTFT、吞吐 |
| `cost` | 按网关价目对实测 token 的成本估算 |
| `report` | 官方 Console CSV 的结算数据（滞后，与 `cost` 口径不同） |
| `catalog` | 模型目录与可见性 |
| `routes` | 当前 DSH 里可用的 provider / 模型（设置页下拉的数据源） |

`POST` 支持的动作：`switch`、`set-key`、`refresh-usage`、`refresh-catalog`、`models`、`config`、`report`、`probe`、`describe`。

> `cost` 是本地实时估算，`report` 是官方结算数据。两者口径不同，面板分开显示，别把估算当账单。

---

## 已知限制

- 界面文案目前只有中/英两种；
- 并发会话无法各自绑定一个账号（需要自建 adapter，成本高于收益，未做）；
- 官方 CSV 只覆盖已结算数据，当天有延迟；
- Free 通道不做——上游按账号/IP 判免费额度，插件层面无法端到端验证。

---

## 开发

无运行时依赖，只 import Node 内置模块和 DSH 自身提供的库。

```sh
node --test                                        # 94 个单元测试
npm run check                                      # node --check 全部入口
node scripts/live-check.mjs --mock                 # 离线端到端（内置假网关）
node scripts/live-check.mjs --key-file <path>      # 真实网关四轮缓存验收
node scripts/live-combined.mjs --key-file <path>   # 真实双账号 + 选号 + 缓存 + 成本
```

`--mock` 模式会起一个本地假网关，整个流程完全离线可跑，CI 里跑的就是它。

### 代码结构

决策、选号、失效分类、前缀指纹、成本这些核心逻辑全是**纯函数**，不依赖 Host，所以能单独测试：

```
index.js              Cordis 入口：选号/镜像、头决策、容灾、测量、状态接口
lib/decision.js       路由决策（纯函数，整个决策矩阵在这里）
lib/accounts.js       账号池：健康闸门与选号顺序
lib/failover.js       失败分类
lib/prefix.js         提示词前缀指纹
lib/cost.js           成本估算
lib/catalog.js        模型目录读取、归一化、映射成 provider 条目
lib/state.js          会话状态持久化（含损坏自愈）
lib/metrics.js        路由 id、命中率、TTFT/吞吐
lib/http.js           状态接口（含 GET/HEAD/POST 与 500 兜底）
lib/status.js         状态文档（脱敏）
lib/config.js         配置归一化与钳制
lib/pool.js           热路由池
lib/usage.js          /usage 读取与耗尽判定
lib/account-state.js  账号状态与额度缓存持久化
lib/report.js         官方 CSV 解析与聚合
lib/conflicts.js      共存检测
client.js             浏览器端设置分区与额度卡
```

### 文档

更细的取舍、踩过的坑和交接信息都在 [`docs/`](docs/)：

- [设计理念与决策](docs/DESIGN.md) —— 为什么这样实现，以及被否决的方案
- [迭代记录](docs/HISTORY.md) —— 每轮真实反馈与改动对照
- [常见故障排查](docs/HANDOFF.md) —— 换机器继续、验证命令
- [详细设计与限制](docs/DETAIL.md)
- [需求与验收标准](docs/REQUIREMENTS.md)
- [与参考插件的对比](docs/COMPARISON.md)
- [功能汇总去重](docs/FEATURE-MATRIX.md)
- [生态全面对比](docs/ECOSYSTEM-REVIEW.md)
- [设置界面改版说明](docs/UI-DESIGN.md)
- [代码审计报告](docs/CODE-AUDIT.md)

---

## 许可

[MIT](LICENSE)
