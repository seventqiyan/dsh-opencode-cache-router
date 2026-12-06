# 功能汇总（去重）

来源：4 个原始仓库 + 本轮新查的 20 余个项目 + DSH 插件地图中 155 个 OpenCode 相关条目。
同类功能只列**代表实现**，并标注我们（`dsh-opencode-cache-router` 0.2.0）的状态。
状态：✅ 有 / ⚠️ 部分 / ❌ 无。

---

## A. 路由与协议

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| A1 | 网关内选择上游（官转 / 自部署） | 仅 go 插件实验 #45/#63/#64，已从发布版移除 | ❌（不可行，见分析） |
| A2 | 自研 LLM adapter（自控协议/传输） | go、a2580vb/dsh-llm-opencode-go、bridge | ❌ |
| A3 | 会话亲和 / 路由 id | go-router、viztor/dsh-opencode-patch、go、本插件 | ✅ |
| A4 | 缓存感知轮换（冷才换、热不换） | go-router、本插件 | ✅ |
| A5 | 速度门控（冷慢才换） | go-router、本插件 | ✅ |
| A6 | 前缀指纹（提示词改写=冷） | 本插件（go-router 用折叠账本） | ✅ |
| A7 | 热路由池复用 | go-router、本插件 | ✅ |
| A8 | 免费 Zen 通道（伪装官方客户端） | opencode2dsh、bridge、jiesou、xiaozhe、dsh-opencode-free 等十余个 | ❌（实测 429） |
| A9 | 模型别名/目录修正 | dsh-opencode-go-model-list、go-plus、wyouwd1 | ⚠️（目录刷新有，别名无） |
| A10 | 三 wire 协议实现 | go、a2580vb、opencode2api | ❌（交给 pi-ai） |

## B. 账号与额度

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| B1 | 多账号池 + 自动切换 | go、routing、whitelonng/go-pool、本插件 | ✅ |
| B2 | 额度耗尽号自动复活（5h 重置后回池） | whitelonng | ❌ |
| B3 | 预检阻断（额度不足不发请求） | dsh-budget | ❌ |
| B4 | 三窗口额度读取 | go、routing、whitelonng、micookie2、本插件 | ✅ |
| B5 | 启用/停用/置顶/手动切换 | go、whitelonng、本插件 | ✅ |
| B6 | 凭据复用（读 OpenCode CLI auth.json） | solstice621 | ❌ |
| B7 | 401 与 403（未订阅）区分提示 | solstice621 | ⚠️（分类有，提示粗） |
| B8 | 密钥掩码 + 一键复制 | OK-wx、solstice621 | ⚠️（掩码有，复制无） |
| B9 | 多供应商额度统一面板 | micookie2（GLM/MiniMax/Kimi/Go/火山）、sxwer001（15 家） | ❌（只做 Go） |
| B10 | 单模型隔离（某模型在某号坏掉） | go、routing、本插件 | ✅ |

## C. 用量展示

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| C1 | 侧边栏额度卡 | go 0.5.6、本插件 | ✅ |
| C2 | 输入框 dock 常驻条 | v587d、OK-wx、go 0.5.4 | ❌ |
| C3 | 额度圆环 | GLFzr（模型选择器内）、OK-wx、sxwer001 | ❌ |
| C4 | 悬浮/可拖动面板 | go 0.5.6（shell.overlay）、Xenia0922、Andrew111888 | ❌ |
| C5 | 重置倒计时 | v587d、go | ❌（只有百分比） |
| C6 | 阈值变色 | v587d、OK-wx | ⚠️（进度条变色，阈值固定） |
| C7 | 逐请求成本 + 模型/来源分布 | Xenia0922 | ❌ |
| C8 | 费用预测 | zhxmt-xm | ❌ |
| C9 | 官方账单 CSV 聚合 | 本插件 | ✅（独有） |
| C10 | 峰谷价/分时段计价 | Andrew111888、routing | ❌ |
| C11 | token 构成 / 模型排行 | GoGauge | ⚠️（有按模型请求/费用） |
| C12 | 呼吸灯 / 状态点 | BeiZi6 | ⚠️（有圆点，无动效） |

## D. 模型管理

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| D1 | 模型清单可视化 + 勾选过滤 | wyouwd1、本插件 | ✅ |
| D2 | 漂移检测（目录 vs 实际服务） | wyouwd1 | ❌ |
| D3 | 免费档白名单（付费 id 不混入） | wyouwd1 | ❌ |
| D4 | 模型单价显示 | rizal72、本插件 | ✅ |
| D5 | 智能指数 / 场景评分 | zenpick、rizal72 | ❌ |
| D6 | 新模型检测与自动追加 | 本插件 | ✅ |

## E. 成本治理

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| E1 | 预算上限 + 阈值告警 | dsh-budget | ❌ |
| E2 | 预检停止（超预算不发请求） | dsh-budget | ❌ |
| E3 | 按模型/会话/日计量 | dsh-budget、本插件 | ⚠️（有汇总，无日维度） |
| E4 | 碳排 / 延迟计量 | dsh-budget | ❌ |

## F. 可靠性

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| F1 | 重试策略可视化（次数/退避/抖动） | zeng6125-rgb | ❌ |
| F2 | 尊重 Retry-After | zeng6125-rgb、本插件 | ⚠️（限流冷却用了，策略未暴露） |
| F3 | 输出截断自动续写 | zeng6125-rgb | ❌ |
| F4 | 整池耗尽回退 provider | go、routing、本插件 | ✅ |
| F5 | 吐字前换号重派 | go、routing、本插件 | ✅ |
| F6 | 重试去重 | 本插件 | ✅ |
| F7 | 错误码级重试策略 | zeng6125-rgb | ❌ |

## G. 分发与平台

| # | 能力 | 代表实现 | 我们 |
|---|---|---|---|
| G1 | 中英双语文案 | go、本插件 | ✅ |
| G2 | 10 语言 | routing | ❌ |
| G3 | 原生宿主集成（设置→模型入口、原生控制台） | go 0.5.4/0.5.5 | ⚠️（模型页条目靠 displayName，无原生入口） |
| G4 | npm 分发 | bridge、opencode2dsh、jiesou、v587d 等 | ❌ |
| G5 | 插件自更新/更新提示 | rizal72/oc-plugin-updates | ❌ |
| G6 | dshfind / awesome 收录 | 多数竞品 | ❌ |
| G7 | 主题/品牌图标 | go、palette | ⚠️（有 icon.svg，未上架） |

## H. Agent 层（非核心，但生态在卷）

| # | 能力 | 代表实现 |
|---|---|---|
| H1 | 思考模式路由 / agent preset | yjh051108/dsh-routing-suite、miraculous-standard |
| H2 | 上下文精简（压缩已完成轮思考） | bridge |
| H3 | 计划/审查/技能工作流 | routing-suite、多款 |

---

## 去重后的能力盘点

**红海（十几家在做，别当卖点）**：三窗口额度读取（B4）、侧栏卡（C1）、圆环（C3）、dock 常驻条（C2）、阈值变色（C6）。

**蓝海（只有 1–2 家）**：
- 缓存路由（A3–A7）：只有 go-router 与本插件
- 多账号池（B1/B2）：go、routing、whitelonng、本插件
- 官方账单（C9）：只有我们
- 模型过滤（D1）：只有我们
- 预检阻断（B3/E2）：只有 dsh-budget
- 模型漂移检测（D2）：只有 wyouwd1
- 凭据复用（B6）、401/403 区分（B7）：只有 solstice621
- 重试策略（F1/F3/F7）：只有 zeng6125-rgb

**我们的空缺（按补齐成本）**：
- 低成本：B2 复活、C5 倒计时、C7 逐请求成本、B3 预检、B7 提示细化、B8 复制
- 中成本：D2 漂移检测、F2/F3 重试对接、G4/G5 分发与更新、C2/C3 展示位
- 高成本：A2 自研 adapter、C4 悬浮面板、B9 多供应商、A8 免费通道
