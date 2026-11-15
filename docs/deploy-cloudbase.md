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

`build/function/` 里有：

| 文件 | 作用 |
| --- | --- |
| `index.js` | 云函数入口（CJS，用 serverless-http 把网关事件转成 Express 请求） |
| `server/` | 业务代码（ESM，带 `package.json {"type":"module"}`） |
| `web/dist/` | 前端产物，由同一个函数托管 |
| `cloudbaserc.json` | 超时 60s、内存 512MB、环境变量（含 Access Secret） |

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
