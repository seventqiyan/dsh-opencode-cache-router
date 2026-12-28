# 交接说明（换机器继续）

## 1. 环境

| 项 | 要求 |
|---|---|
| DSH | `^0.3.0-rc.2 \|\| ^0.4.0-rc.1`（0.3.0-rc.2 起；0.2.x 不再支持） |
| Node | ≥ 24.22.3（DSH 0.3.0 的最低要求，实测 Node 24） |
| 必需服务 | `llm`、`webServer`、`credentials`、`settings`（桌面版均自带） |
| provider | `llm-pi-ai` 的 `opencode-go` 路由（插件 bundle patch 已声明；写模型可见性时可能需在 profile 用户层补一行） |

## 2. 安装

```powershell
# 从 tgz（离线，推荐）
dsh plugin --profile <profile> add D:\path\dsh-opencode-cache-router-0.7.7.tgz
# 或从源码目录
dsh plugin --profile <profile> add https://github.com/seventqiyan/dsh-opencode-cache-router
```

安装后重启 DSH；设置里出现「OpenCode 路由」，侧边栏出现图标与左下角额度卡。

## 3. 首次配置

1. 设置 → OpenCode 路由 → 账号与密钥：粘贴 key（1 号主、2 号备）→ 保存密钥。
2. 模型可见性：勾选要出现在模型选择器的模型 → 应用可见性（即时生效）。
3. 校验：`GET http://127.0.0.1:<端口>/opencode-cache-router/status` 返回 200，`accounts[].keyConfigured=true`。

## 4. 验证命令

```powershell
node --test                       # 122 个用例
npm run check                     # node --check 全部入口
node scripts/live-check.mjs --mock            # 离线端到端（假网关）
node scripts/live-check.mjs --key-file <path> # 真实网关四轮缓存验收
node scripts/live-combined.mjs --key-file <path>  # 真实双账号 + 选号 + 缓存 + 成本
```

`.devtools/render-smoke.mjs` 是真实 React + jsdom 的面板挂载冒烟（依赖未随包发布，需要时 `pnpm add react react-dom jsdom`）。

## 5. 数据与密钥位置

| 内容 | 位置 | 是否随包 |
|---|---|---|
| 账号密钥 | DSH 凭据服务（`OPENCODE_API_KEY_1/2`，活动号镜像到 `apiKeyRef`，本机部署为 `OPENCODE_GO_API_KEY`） | 否，需重填 |
| 插件配置覆盖 | `%USERPROFILE%\.dsh\storages\opencode-cache-router\settings.json` | 否 |
| 账号健康/额度缓存 | 同目录 `accounts.json` | 否 |
| 会话路由状态 | 同目录 `state.json` | 否 |
| profile 补丁 | `%USERPROFILE%\.dsh\profiles\<profile>\cordis.patch.yml` | 否 |

## 6. 常见故障

| 现象 | 处理 |
|---|---|
| 设置面板空白 | 先刷新页面；仍空白看是否有错误横幅（面板有渲染兜底）。历史上一次全白是 `<style>` 注入被 CSP 拦截 |
| 模型勾选后选择器没变 | 看「应用可见性」旁是否报错；提示需要 profile 行时重启一次 DSH 即可写 |
| 模型选择器显示的是 `opencode-go` 而不是中文名 | provider 行缺 `displayName`。**`config` 是整块替换、不深合并**，用户层那一行会把 bundle 里的 `displayName` 一起换掉，必须在该行自己写上（现为 `OPENCODE-GO路由`）。改完即时生效，刷新页面重画下拉即可 |
| 应用可见性报 `needs an api` / `needs a baseURL` | pi-ai 1.3.0 不自带 `opencode-go`，profile 行必须写 `api: openai-completions` 与 `baseURL`；bundle patch 与 `ensureProfileRow` 已带上，手改 profile 时别漏 |
| 报 `reasoningEfforts expected false \| {off\|minimal\|…}: string` | 档位键只能是 DSH 的七个档位名；网关的 `none` 要映射成 `off`（值仍是 `none`），未知档位丢弃，否则整次写入被打回 |
| 勾选后选择器反而变成全部模型 | 目录还没拉到就点了应用（所有 id 都「不认识」→ 走成清空覆盖）。已在 `applyModelFilter` 改为直接报错，先刷新目录再点 |
| 额度一直是 0 | 账号未配置密钥（面板会显示"尚未配置"），或 `/usage` 读取失败（看状态接口 `accounts[].lastError`） |
| 容器/公司网络下请求失败 | 先看 `/status` 的 `wiring` 是否全 true；再确认活动号的 key 是否已镜像到 `apiKeyRef` |
| 请求 401 / 换号后密钥不生效 | 插件把活动号的 key 写入 `apiKeyRef`，而 llm-pi-ai 从 `providers.<id>.apiKeyEnv` 取值，**两者必须是同一个凭据名**（本机部署统一用 `OPENCODE_GO_API_KEY`）。用户层 patch 覆盖了 bundle 层时容易写岔，此时镜像落在一个没人读的引用上，路由永远拿旧 key |
| Free 模型 429 | 上游按账号/IP 判免费额度，非本插件问题 |

## 7. 已知未完成

- 繁体/日文文案部分回退英文（`zh-TW`、`ja`）；
- 并发会话无法各用一个账号（需自建 adapter，已否决）；
- 官方 CSV 只覆盖已结算数据，当日延迟；
- Free 通道不做（原因见 DETAIL）。


