# 部署到腾讯 CloudBase（实际跑通的路径）

> 本文记录的是**已经验证成功**的部署方式，与最初设想的云托管不同，原因写在最后。

## 最终形态

```
浏览器
  │  HTTPS
  ▼
CloudBase HTTP 网关（默认域名）
  │  路由 / → 云函数 api（事件函数）
  ▼
云函数 api（Nodejs20.19 / 512MB / 超时 60s）
  ├─ Express 应用（server/src/app.js，和本地同一份代码）
  ├─ 托管前端静态产物（web/dist，在同一函数里，避免跨域）
  └─ 调用知乎开放接口（搜索 / 直答 / 热榜）
```

- 公网地址：`https://zhihu-historygo-d7f63mdw43facb96-1318035811.ap-shanghai.app.tcloudbase.com/`
- 环境 ID：`zhihu-historygo-d7f63mdw43facb96`（体验版，3,000 资源点/月）

## 一条命令部署

```bash
# 1. 登录（只需一次）
tcb login

# 2. 构建前端
npm run build

# 3. 打包云函数（会自动从 .env 读取 ZHIHU_ACCESS_SECRET 写进 cloudbaserc.json）
CLOUDBASE_ENV_ID=<envId> node scripts/prepare-function.mjs

# 4. 部署（事件函数 + HTTP 路由 /）
cd build/function
tcb fn deploy api -e <envId> --dir . --force --install-dependency true --path /
```

> **必须在 `build/function` 目录里执行部署**（或加 `--cwd build/function`）。
> CLI 只从「当前工作目录」读 `cloudbaserc.json`；在仓库根目录跑 `--dir build/function` 会退回「smart inference」，
> 结果是**代码更新了但 `envVariables` 没下发**——线上 `configured` 仍然是 `false`，排查起来非常像「凭证没生效」。
> 实测踩过一次，`node scripts/oauth-setup.mjs --deploy` 已经按正确 cwd 处理，手工部署时注意。

`build/function/` 里有：

| 文件 | 作用 |
| --- | --- |
| `index.js` | 云函数入口（CJS，用 serverless-http 把网关事件转成 Express 请求） |
| `server/` | 业务代码（ESM，带 `package.json {"type":"module"}`） |
| `web/dist/` | 前端产物，由同一个函数托管 |
| `cloudbaserc.json` | 超时 60s、内存 512MB、环境变量（含 Access Secret） |

## 接通知乎 OAuth（顺序不能反）

**凭证只有「发布项目」之后才存在**，而提交表单里又必须先填回调地址，所以固定顺序是：

```
1. 提交表单填回调地址 → 2. 点【发布】 → 3. 编辑项目 → 查看分配的三方应用的 APP_ID 和 KEY
→ 4. 配环境变量 + 重部署 → 5. 跑 node scripts/check-oauth.mjs
```

回调地址固定为：

```
https://zhihu-historygo-d7f63mdw43facb96-1318035811.ap-shanghai.app.tcloudbase.com/api/auth/zhihu/callback
```

拿到 APP_ID / APP_KEY 后，一条命令搞定写配置、构建、打包、部署：

```bash
node scripts/oauth-setup.mjs --app-id <APP_ID> --app-key <APP_KEY> --deploy
```

只想写配置不部署（后面自己在控制台改环境变量）：

```bash
node scripts/oauth-setup.mjs --app-id <APP_ID> --app-key <APP_KEY>
node scripts/oauth-setup.mjs --show          # 复查（密钥打码）
```

脚本会往 `.env` 写三行，`prepare-function.mjs` 再把它们带进 `cloudbaserc.json` 的 `envVariables`：

| 变量 | 说明 |
| --- | --- |
| `ZHIHU_OAUTH_APP_ID` | 分配的 APP_ID（纯数字） |
| `ZHIHU_OAUTH_APP_KEY` | 分配的 APP_KEY（同时充当会话 Cookie 的 HMAC 密钥） |
| `ZHIHU_OAUTH_REDIRECT_URI` | 必须是上面那串 https 地址，写错就是 `redirect_uri_mismatch` |

部署后自检：

```bash
node scripts/check-oauth.mjs
```

会逐项验：`configured:true`、`redirectUri` 与线上一致、`/api/auth/zhihu/start` 是否 302 到 `openapi.zhihu.com/authorize` 且带全 `app_id / redirect_uri / state`、缺 code 时是否优雅回退、前端包内是否泄漏密钥。

**几个已经踩过的坑**

1. **会话不能只放进程内存。** 云函数会起多实例，回调落在 A、下一次状态查询落在 B，就成了「登录过但显示未登录」。现在身份信息签名后放进 HttpOnly Cookie（HMAC 用 APP_KEY），任何实例都能自证；代价是退出登录靠清 Cookie，token 不落 Cookie。
2. **未配置时期望的行为是「登录入口消失」，不是报错。** `/api/auth/zhihu/start` 未配置时返回 `503 {"error":"OAUTH_NOT_CONFIGURED"}`；前端 `AuthButton` 在 `configured:false` 时整块不渲染，所以评委看不到入口。若你在页面上真的看到了「知乎登录」并点出 503，说明环境变量只下发了其中一半（APP_ID 有、APP_KEY 空）。
3. **改完环境变量必须重部署或重启实例**，`cloudbaserc.json` 里的 `envVariables` 是随部署一起生效的。

## 几个必须知道的坑（都是实测踩出来的）

1. **不要用 Web 函数**：环境默认的 HTTP 路由把函数注册成 SCF（事件函数），
   部署成 Web 函数会一直报 `FUNCTIONS_PARAM_INVALID`。用事件函数 + `serverless-http` 适配即可。
2. **函数类型创建后不能改**：如果先误部署成 Web 函数，要 `tcb fn delete api -e <envId>` 删掉再按事件函数重部署。
3. **超时一定要调**：默认 3 秒，一次完整生成要 20–30 秒，`cloudbaserc.json` 里设 `timeout: 60`。
4. **SSE 不可用**：事件函数经 API 网关会缓冲响应。函数里注入 `NO_SSE=1`，
   前端读 `/api/health` 的 `streaming:false` 自动切换成一次性请求（生成时提示"约 20–40 秒"）。
5. **默认域名有访问提示**：CloudBase 默认测试域名在浏览器首次访问时会显示
   「页面访问提示 · 仅供开发测试使用」，点「确定访问」即可进入。
   要去掉需要绑定**已备案的自定义域名**（HTTP 网关 → 添加自定义域名 → CNAME 到默认域名）。
6. **Windows 下传 JSON 参数**：PowerShell 会吃掉 `--env-params` 里的双引号，
   所以部署脚本用 Node 的 `spawnSync` 传参数数组（见 `scripts/tcb-run.mjs`）。

## 部署后自检

```bash
# 健康检查：应该返回 dataSource=live, hasSecret=true, streaming=false
curl https://<域名>/api/health

# 前端：应该返回 index.html
curl -I https://<域名>/

# 真实生成（20–30 秒）
curl "https://<域名>/api/rings?topic=考研值得吗"

# 跨时空对质
curl "https://<域名>/api/duel?topic=AI%20会取代程序员吗&a=2017&b=2026"
```

## 为什么不用云托管

原计划用云托管（容器）部署，但该环境的云托管需要单独开通且提示升级套餐；
而云函数 + HTTP 网关在体验版套餐里就能用，且不需要本地 Docker。
代价是失去 SSE 进度流——换来的是**零成本、可直接公网访问**。

如果之后开通了云托管，仓库里的 `Dockerfile` 仍然可直接用：
`tcb cloudrun deploy --source build/cloudrun --port 8787`（打包脚本见 `scripts/prepare-deploy.mjs`）。
