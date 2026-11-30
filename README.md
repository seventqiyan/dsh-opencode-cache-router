# dsh-opencode-cache-router

[![CI](https://github.com/seventqiyan/dsh-opencode-cache-router/actions/workflows/ci.yml/badge.svg)](https://github.com/seventqiyan/dsh-opencode-cache-router/actions/workflows/ci.yml)

OpenCode Go 的**账号池 + 配额容灾 + 缓存感知路由**，一个 DSH 插件把参考仓库的长处合在一起。

## 文档

- [需求与验收标准](docs/REQUIREMENTS.md) —— 要做什么、怎么算完成、后来改了什么
- [设计理念与决策](docs/DESIGN.md) —— 为什么这样实现，以及被否决的方案
- [迭代记录](docs/HISTORY.md) —— 每轮反馈与改动对照
- [与四个参考插件的对比](docs/COMPARISON.md)
- [交接说明](docs/HANDOFF.md) —— 换机器继续、验证命令、故障排查
- [上游 issue 巡检](docs/ISSUES.md) —— 四个仓库 85 个 issue 的归类与自查结论
- [详细设计与限制](docs/DETAIL.md)
- 宿主核心：`index.js` + `lib/`（决策 `lib/decision.js`、选号 `lib/accounts.js`、失效分类 `lib/failover.js`、前缀指纹 `lib/prefix.js`、成本 `lib/cost.js` 都是纯函数，可单独测试）。
- 客户端：`client.js`（设置分区：账号、会话、用量、目录）。

## 安装

从 GitHub 安装（推荐）：

```sh
dsh plugin --profile <profile> add https://github.com/seventqiyan/dsh-opencode-cache-router
```

或下载 Release 里的 `dsh-opencode-cache-router-0.2.0.tgz` 后离线安装：

```sh
dsh plugin --profile <profile> add /绝对路径/dsh-opencode-cache-router-0.2.0.tgz
```

或者直接把本地源码目录装进去：

```sh
dsh plugin --profile <profile> add /绝对路径/dsh-opencode-cache-router
```

也可以在 DSH 里 **插件 → 添加插件** 填入上述任一路径。安装后：

- 设置里出现 **OpenCode 路由**；
- `GET http://127.0.0.1:<端口>/opencode-cache-router/status` 返回 200；
- 账号 key 通过 `POST {"action":"set-key","accountId":"main","key":"…"}` 写入 DSH 凭据服务（也可由设置页/脚本触发）。

插件自带的 `cordis.patch.yml` 会声明 pi-ai 的 `opencode-go` 路由。**注意 pi-ai 1.3.0 并不内置这个 provider**，所以该行必须自己写全 `api: openai-completions` 与 `baseURL`——少了任何一项，写模型可见性时会被 schema 依次报 `needs an api` / `needs a baseURL`（见 `docs/HISTORY.md` 阶段 9）。

## 开发

```sh
node --test                                   # 85 个用例
npm run check                                 # node --check 全部入口
node scripts/live-check.mjs --mock            # 离线端到端（假网关）
node scripts/live-check.mjs --key-file <path> # 真实网关四轮缓存验收
node scripts/live-combined.mjs --key-file <path>  # 真实双账号 + 配额选号 + 缓存 + 成本
```

## 目录

```
index.js                 # Cordis 入口：选号/镜像、头决策、容灾、测量、状态接口
lib/config.js            # 配置归一化与钳制
lib/accounts.js          # 账号池：健康闸门与选号顺序
lib/account-state.js     # 账号状态与额度缓存持久化
lib/usage.js             # /usage 读取与耗尽判定
lib/failover.js          # 失败分类
lib/decision.js          # 路由决策（纯函数）
lib/prefix.js            # 提示词前缀指纹
lib/pool.js              # 热路由池
lib/metrics.js           # 路由 id、命中率、TTFT/吞吐
lib/cost.js              # 按网关价目估算成本
lib/catalog.js           # 模型目录读取与归一化
lib/state.js             # 会话状态持久化
lib/status.js            # 状态文档（脱敏）
lib/http.js              # 状态接口与动作
client.js                # 浏览器端设置分区
test/                    # node:test 用例
scripts/                 # 验收脚本
```

## 许可

MIT
