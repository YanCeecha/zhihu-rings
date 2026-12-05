# 知乎 Hackathon Skill 安装与项目初始化记录

> 执行时间：2026-12-05　执行环境：Windows 11 + PowerShell 7 + Node 24 / 22
> 触发：赛事「编辑项目」弹窗要求「请下载并安装知乎 Hackathon Skill，然后按照 Skill 内的说明完成项目初始化」
> 结论：**官方 Skill 与 CLI 已装好并跑通真实接口；OAuth 凭证已下发到线上并 10/10 体检通过；只剩「用户本人点授权确认」这一步**。

## 一、装了什么、装在哪

| 组件 | 来源 | 版本 / 校验 | 落点 |
| --- | --- | --- | --- |
| `zhihu-hackathon`（编排层 Skill） | `https://zhstatic.zhihu.com/skill/zhihu-hackathon-skill_v2026s2.zip` | 解压后 `SKILL.md` 6,776 B | `.codex/skills/zhihu-hackathon/` |
| 官方 `zhihu` Skill | 随包 `assets/zhihu-cli-skill.zip` | manifest `version 0.2.1`；**sha256 `be08e10bbd8f7c554456599e1bdf9e4a4f9216a7624d0b29218e9e4dc1c2f9f3`（与 Skill 内置期望值一致）** | `.codex/skills/zhihu/` |
| `zhihu-cli` | 官方 `scripts/setup.ps1` 拉取 release manifest | **0.7.0**（≥ min_version 0.1.0） | `%LOCALAPPDATA%\ZhihuCLI\current\zhihu-cli.exe` |

压缩包安全校验：15 个条目，全部位于 `zhihu/` 前缀下、无 `..`、无绝对路径 —— 与 Skill 的校验逻辑一致，放行。

官方 Skill 的 Linux/macOS 脚本（`unzip`、`/bin/bash run.sh`、`security find-generic-password`）在 Windows 上不可用，
因此按 Windows 等价路径执行，**没有改 Skill 的任何内容**：

| Skill 规定动作 | Windows 等价实现 |
| --- | --- |
| `unzip -Z1` / `unzip -q` 校验并解包 | .NET `ZipFile` 列条目 + 解包（同样的 sha256 前置校验） |
| `/bin/bash run.sh status` | `pwsh -File .codex/skills/zhihu/scripts/run.ps1 status`（官方自带 PowerShell 版） |
| `bash setup.sh` 装 CLI | `pwsh -File .codex/skills/zhihu/scripts/setup.ps1` |
| `security` 钥匙串存 app_key | CLI 自带凭证存储（`auth set --secret-stdin`，写入本机凭据库，不回显） |

## 二、初始化验收证据

```text
pwsh .codex/skills/zhihu/scripts/run.ps1 status
→ {"installed":false,...,"next_action":"request_install_consent"}

pwsh .codex/skills/zhihu/scripts/setup.ps1
→ {"installed":true,"auth_configured":false,"downloaded_cli_version":"0.7.0",...}

<Access Secret 经标准输入传入>
zhihu-cli auth set --secret-stdin
→ {"ok":true,"status":"READY","credential":{"source":"keychain","masked":"<已打码>","verification":"valid"}}

zhihu-cli auth status --verify
→ {"ok":true,"verification":"valid","last_verified_at":"2026-12-05T07:23:45Z"}

zhihu-cli me contents --type all --limit 1
→ {"Code":0,"Data":{"Items":[{ContentType:"pin", Title:"【知乎年轮】一个问题，十年答案", Url:"https://www.zhihu.com/pin/2105241599202672976"}],"Paging":{"Totals":3}}}
```

最后一条是 Skill 要求的「最小业务请求验收」：真的打到了本人创作接口并返回了我们自己的作品想法贴，
说明 Access Secret 有效、额度可用、Skill 初始化完成。

## 三、OAuth：从 App ID / App Key 到线上生效

赛事弹窗给出的凭证（App ID `1165`）已通过 `node scripts/oauth-setup.mjs` 落进 `.env` 并随部署下发。
Skill 的 `app_key 只走 stdin / 不落源码` 约束同样成立：**密钥只存在于 `.env`（已 gitignore）与云函数环境变量**。
`.env` 里的 `app_key` 同时充当会话 Cookie 的 HMAC 密钥，因此线上任何实例都能验证登录态。

`node scripts/check-oauth.mjs` 线上实测：

```text
✓ 健康检查              dataSource=live
✓ OAuth 凭证已生效       appId 已配置，redirectUri=https://<域名>/api/auth/zhihu/callback
✓ 回调地址正确
✓ 授权入口跳转正确       https://openapi.zhihu.com/authorize?redirect_uri=…&app_id=1165&response_type=code&state=…
✓ 授权 URL 带 app_id     1165***
✓ 授权 URL 带 redirect_uri 与线上一致
✓ 授权 URL 带 state
✓ response_type=code
✓ 缺 code 时优雅回退     302 → /?login=failed&reason=no_code
✓ 前端包内无密钥泄漏

结果：10 通过 / 0 不通过
```

追加验证：直接用浏览器 UA 打开授权链接，知乎返回 **200 + 登录页**（验证码登录 / 密码登录），
没有出现 `redirect_uri` 不合法之类的报错 —— 说明回调地址已在知乎侧登记通过，匿名访问时停在登录门槛上。

## 四、还没做的一步（只能人工）

按 Skill 的 OAuth 验收条款，**最终授权的确认按钮必须由用户本人点击**，Agent 不代点。剩下的流程：

1. 无痕窗口打开 <https://zhihu-historygo-d7f63mdw43facb96-1318035811.ap-shanghai.app.tcloudbase.com/>
2. 右上角「知乎登录」→ 知乎登录并同意授权 → 回到站内显示昵称与头像
3. 点退出，确认头像消失（`/api/auth/status` 的 `loggedIn` 回到 `false`）

三条都走通即视为 OAuth 验收完成。**未完成也不影响评审**：年轮生成、决策卡、对质、分享卡全部匿名可用，
登录只是身份增强（`AuthButton` 在未登录时只显示入口，不阻断任何功能）。

## 五、与 Skill 默认流程的两处刻意偏离（及原因）

1. **没有生成 hello-world 脚手架。** `init_project.mjs` 要求 `--project-dir` 为**空目录**并复制
   `assets/hello-world-oauth/` 模板；本仓库是已有完整产品（提交作品本体），在它旁边再长一个 Demo 只会污染评审仓库。
   Skill 真正要交付的东西（官方 Skill 安装 + CLI 就绪 + 凭证安全配置 + 回调登记 + 五项验收）已经逐条落地。
2. **回调路径用 `/api/auth/zhihu/callback`，不是模板的 `/auth/callback`。** 前者是在赛事「编辑项目」里登记的那一串，
   必须一字不差；模板路径只适用于新建的 hello-world。

## 六、自检命令

```bash
node scripts/oauth-setup.mjs --show          # 看 .env 里的 OAuth 三项（密钥打码）
node scripts/check-oauth.mjs                 # 线上 10 项体检
pwsh .codex/skills/zhihu/scripts/run.ps1 status   # 官方 Skill / CLI 状态
zhihu-cli auth status                        # CLI 凭证 (masked)
```
