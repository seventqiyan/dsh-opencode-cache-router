# 代码审计报告

审计对象：`D:\opencode插件-gh`（线上运行版本，GitHub `main` + 本地 9 项改动）。
方法：全量语法检查、94 项单测、mock 端到端、客户端↔宿主契约比对、关键路径人工走查。

## 结论

- 语法：全部 `.js/.mjs` **0 失败**
- 单测：**94/94 通过**
- mock 验收：**ACCEPTANCE PASS**
- 客户端动作 ↔ 宿主处理器：**完全匹配**（10 个动作）
- 中英词条：**无重复、无缺失**
- 无 `innerHTML` / `dangerouslySetInnerHTML` / `eval`

发现 **11 个真实问题**，全部已修复：

## 高危（功能失效但无明显报错）

| # | 问题 | 影响 | 修复 |
|---|---|---|---|
| 1 | 状态文档缺少 `routes` 字段，但客户端用它渲染「回退 provider / 模型」下拉 | 下拉永久为空，退化成手输框；公司版本来就有此问题 | 新增 `routesSnapshot()`：`llm.listProviders()` + `llm.listModels()`，30s 缓存，经 `setRoutesProvider` 注入；实测 3 provider / 5 模型 |
| 2 | 客户端 `fmt.countdown` 只接受数字，`/usage` 返回的是 ISO 字符串 | ⑦ 的倒计时**永远不显示** | 同时接受 number 与 ISO 字符串 |
| 3 | 禁用当前生效账号后，`keep-active` 分支仍继续使用它 | 「启用」开关对当前账号无效 | `currentUsable` 增加 `isEnabled()` |
| 4 | `preferPrimary` 回位逻辑只查可用性，不查是否启用 | 主号被禁用仍会被切回 | 回位条件增加 `isEnabled(primaryId)` |
| 5 | 两个账号共用同一密钥时，`mirror()` 快速路径只更新 `mirroredAccount`，不更新 `activeId` | 界面「当前账号」停在旧号，实际请求已换号 | 快速路径同步 `activeId` 与 `accountState.state.activeId` |

## 中危（逻辑/一致性问题）

| # | 问题 | 影响 | 修复 |
|---|---|---|---|
| 6 | `applyModelFilter` 成功后不刷新漂移 | 应用可见性后漂移行仍是旧数据，直到下次目录刷新 | 写入成功即 `refreshDrift()` |
| 7 | `sync-models` 在 profile 行不存在时只抛错 | 首次使用/换机器时「同步列表」直接 500 | 回退到 `ensureProfileRow()`，返回 `restartRequired` 提示 |
| 8 | 漂移检测在有可见性过滤时仍与**全目录**比较 | 同步后仍显示几十个"缺少"，误导 | 以「目录 ∩ 已选」为基准；无过滤时才用 OpenAI 兼容全集 |
| 9 | `removeAccount` 清理的是 `accountState.book`，而运行期用的是 `book` | 无 accountState（纯内存）时残留账号簿条目 | 直接 `delete book.entries[id]` |
| 10 | `retryAfterOf` 只读普通对象上的 `retry-after` | 上游用 `Headers` 实例时丢失提示 | 增加 `headers.get('retry-after')` |

## 低危

| # | 问题 | 修复 |
|---|---|---|
| 11 | 英文词条缺 `overview`（中文有） | 补齐 |

## 审计中确认正常的项

- 密钥永不进入状态文档；⑥「一键复制密钥」因此**主动放弃**（需要把明文吐给浏览器，等于给本机任意进程开口）。
- 预检阻断只对配置了账号池的场景生效；纯路由模式（accounts 为空）不受影响（实现时先踩到了回归，已修）。
- 容量/成本：`recordSample` 每条样本计算 `costUsd`，目录为空时价为 0，不会抛错。
- 漂移/同步链路：`refreshCatalog → refreshDrift`、`sync-models → refreshDrift` 闭环，实测 `missing=0, extra=0`。
- 客户端 `最近请求` 卡片用 `sessionId + at` 做 key，不会撞键。

## 已知残留（未修，影响可控）

| 项 | 说明 | 建议 |
|---|---|---|
| 旧样本无成本 | 升级前记录的样本没有 `costUsd`，"最近请求"里显示 `—` | 可接受；如需完整可加迁移脚本 |
| 过滤中的失效 id | `modelFilter` 含目录已下架的 id 时，同步会静默取交集（如 2 个选 1 个生效） | 下次「应用可见性」会自然清理；可加自动剪枝 |
| 同步按钮无成功反馈 | 仅错误时出横幅 | 可复用模型可见性的「✓ 已生效」提示 |
| 浏览器渲染未真机验证 | `.devtools` 的 jsdom 依赖损坏，未重装 | 如有需要可重建冒烟环境 |
| `routes` 缓存 30s | 新增 provider 后下拉最多延迟 30s | 可接受 |

## 验证记录

```
syntax failures: 0
tests 94 / pass 94 / fail 0
ACCEPTANCE PASS (live-check --mock)
live: v=0.2.0, wiring {headers,stream,web}=true
routes: 3 providers / 5 models
drift: {explicit:true, catalog:32, provider:1, missing:[], extra:[]}
sync-models: 200
refresh-usage: 200
```
