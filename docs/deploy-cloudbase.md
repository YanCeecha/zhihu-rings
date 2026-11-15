# 部署到腾讯 CloudBase（云托管）

目标：拿到一个公网 HTTPS 地址，评委点开即可完整体验（不需要本地环境）。

> 本项目是「Node 后端 + 静态前端」的单容器应用：`server` 同时提供 `/api/*` 与 `web/dist` 静态资源，
> 所以只需要部署**一个云托管服务**，不用拆两个。

## 方式 A：控制台部署（推荐，最稳）

1. 登录 [CloudBase 控制台](https://tcb.cloud.tencent.com/) → 选择/新建环境（记下 `envId`）
2. 左侧「云托管」→「新建服务」→ 服务名 `zhihu-rings`
3. 部署方式选「本地代码 / 代码仓库」
   - 代码仓库：把本仓库推到 GitHub/Gitee，选择仓库，分支 `main`
   - 本地代码：安装 `@cloudbase/cli` 后 `tcb run deploy`（见方式 B）
4. 构建配置：
   - Dockerfile 路径：`Dockerfile`（仓库根目录）
   - 端口：`8787`（容器内会读 `PORT` 环境变量，CloudBase 会自动注入）
5. 环境变量（**不要写进代码库**）：
   | Key | Value |
   | --- | --- |
   | `ZHIHU_ACCESS_SECRET` | 你的开放平台 Access Secret |
   | `DATA_SOURCE` | `live` |
   | `ZHIDA_MODEL` | `zhida-thinking-1p5` |
   | `CACHE_TTL_MS` | `28800000`（8 小时，可选） |
6. 健康检查：路径 `/api/health`，期望 HTTP 200
7. 规格：最小 0.25 核 512MB 即可（Demo 流量很小），副本数 1
8. 部署完成后拿到默认域名，例如 `https://zhihu-rings-xxxx.sh.run.tcloudbase.com`
9. 打开 `/api/health` 确认 `{"ok":true,"hasSecret":true,"dataSource":"live"}`

## 方式 B：CLI 部署

```bash
npm i -g @cloudbase/cli
tcb login
tcb env:list                       # 找到 envId
tcb run deploy --envId <envId> --serviceName zhihu-rings --path . --port 8787
```

环境变量建议在控制台配置（CLI 传参容易把密钥写进 shell 历史）。

## 部署后必做

1. **预热缓存**（让评委第一次点开就秒开）：
   ```bash
   node scripts/prewarm.mjs https://<你的域名>
   ```
2. 手机打开确认移动端布局（< 980px 会变成上下堆叠）。
3. 确认样本模式不会误显示：`/api/health` 里 `dataSource` 应为 `live`。
4. 把域名写进提交材料的「可运行体验链接」。

## 如果 OAuth 凭证已下发

赛事项目创建后会分配 `App ID / App Key`。接入时：

1. 控制台环境变量新增 `ZHIHU_OAUTH_APP_ID`、`ZHIHU_OAUTH_APP_KEY`
2. `ZHIHU_OAUTH_REDIRECT_URI` 必须与赛事页面登记的回调地址**完全一致**（协议、域名、端口、路径、尾部斜杠）
3. 部署后先在自己的账号上完整走一遍：授权 → 回到站内 → 退出 → 再登录

## 常见问题

- **容器启动但 502**：检查监听端口是否为 `$PORT`（代码已读环境变量），以及健康检查路径是否 200
- **页面能开但生成失败**：`/api/health` 看 `hasSecret`；若为 false，说明环境变量没注入
- **生成很慢**：首次生成会多打几个「补空洞」的全网搜索，属正常；后续命中缓存是毫秒级
- **额度耗尽**：页面会显示降级提示；可把 `CACHE_TTL_MS` 调大，或提前用 prewarm 预热
