# 升级说明 2.9.2 — HTTP 路由接入了 DSH 宿主准入

升级方式：关闭 DSH 后覆盖插件目录里的 `index.js`、`package.json`、`README.md` 与 `docs/`，重新打开 DSH。**数据版本仍是 6**，不需要迁移脚本。

这一版只动宿主侧的安全边界，界面与数据都没有变化。

## 一、改了什么

| 之前 | 现在 | 为什么 |
| --- | --- | --- |
| `/design-memory/api` 只看 `Origin` 是不是本机回环地址，没有会话校验 | 每个请求先过 `connection.requestRejection`（Host / Origin 信任栅栏）与 `connection.admit`（cookie → peer 身份），只认 owner 会话 | 只看 Origin 挡不住「本机浏览器里的任意页面」——那正是审查里被点出来的问题 |
| 准入不过也要走到 handler 里才知道 | 准入不过直接 401 / 403，**在读到库之前**返回 | 拒绝要发生在副作用之前，而不是塞在业务流程里 |
| 插件清单没有 `engines.dsh`，等于宣称对任何 DSH 版本都兼容 | 声明 `engines.dsh: ">=0.2.2-rc.5"` | 准入 API 是 0.2.1-rc.5 起才有的；不写等于让宿主无从判断，写了才叫承诺 |

错误码对应关系（客户端现在能区分这三种情况）：

| 情况 | HTTP | `error.code` |
| --- | --- | --- |
| 没有 DSH 页面会话（没 cookie / cookie 过期） | 401 | `unauthorized` |
| 来源不是本机 DSH 页面 | 403 | `forbidden-origin` |
| 有身份但不是 owner | 403 | `forbidden-peer` |

## 二、验证

| 套件 | 结果 |
| --- | --- |
| host 单元 / 集成（含准入层替身） | 108 tests · 108 passed（新增 5 条准入断言） |
| 渲染冒烟 | 280 checks · 280 passed |
| 静默错误审计 | clean |
| 语法检查 | `node --check index.js` / `node --check client.js` 通过 |

新增的 5 条断言：

1. owner 会话能读到库；
2. 没有会话 → 401 `unauthorized`；
3. 来源不对 → 403 `forbidden-origin`，并且这条被拒的写入**没有进库**；
4. `admit` 没解析出 peer → 401；
5. 不是 owner 的 peer → 403 `forbidden-peer`，恢复正常后 owner 仍然进得来。

## 三、注意

- **必须完全退出 DSH 再打开**才会生效：改的是宿主侧插件入口（`index.js`），只刷新页面不够。
- **`engines.dsh` 是真的会被读的**：DSH 在 profile 启动和安装时用 `semver.satisfies(runtime, range, { includePrerelease: true })` 判定，不满足会拒绝加载。范围 `>=0.2.2-rc.5` 覆盖 `0.2.2-rc.5`、`0.2.2`、`0.2.3-alpha.*`、`0.2.3` 以及之后的版本；比它更老的 DSH 会被宿主挡住，而不是装上去再出错。
- 桌面版也走同一条链路：页面本身是从 `http://127.0.0.1:<port>` 加载的，客户端用相对路径请求，cookie 同源自动带上，所以**不需要为桌面端另做一套**。
- 如果打开面板后所有请求都变成 401：先确认 DSH 是正常启动的桌面版（而不是你手动用浏览器打开了一个别的端口），再确认插件目录里的 `index.js` 是 2.9.2 这一份。

## 四、关于 awesome-dsh-plugin 列表里的那条说明

上游列表在 2.9.1 之前给这个插件标注过「HTTP 路由没有 DSH 访问检查，浏览器里的网页可以调它们」。这一版之后这句话不再成立：路由已经过宿主准入。

发版后向上游提 PR 删掉那句即可；在 PR 里要一起说明两件事——准入已经接入（`requestRejection` + `admit`，只认 owner），以及 `engines.dsh` 为什么写 `>=0.2.2-rc.5` 而不是 `>=0.2.3`（`0.2.2-rc.5` 是当前 npm 上的 `latest`，写 `>=0.2.3` 会把现役版本排除在外）。
