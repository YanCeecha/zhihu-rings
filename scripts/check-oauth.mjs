/**
 * 线上 OAuth 体检：把「授权 / 回调 / 退出 / 失败」四条路径里的三条半自动跑一遍，
 * 并逐条对齐官方《提交前检查》里关于登录的要求。
 *
 * 用法：
 *   node scripts/check-oauth.mjs
 *   node scripts/check-oauth.mjs https://<自定义域名>
 *
 * 只做无副作用的探测：不真的走知乎授权页（那需要人手点同意），
 * 但会验证授权入口是否把 app_id / redirect_uri / state 拼对了。
 */
const BASE = (process.argv[2] || "https://zhihu-historygo-d7f63mdw43facb96-1318035811.ap-shanghai.app.tcloudbase.com").replace(/\/$/, "");

let pass = 0;
let fail = 0;

function ok(name, detail = "") {
  pass += 1;
  console.log(`✓ ${name}${detail ? `　${detail}` : ""}`);
}
function bad(name, detail = "") {
  fail += 1;
  console.log(`✗ ${name}${detail ? `　${detail}` : ""}`);
}
function info(name, detail = "") {
  console.log(`· ${name}${detail ? `　${detail}` : ""}`);
}

async function get(path, { followRedirect = false } = {}) {
  const response = await fetch(`${BASE}${path}`, { redirect: followRedirect ? "follow" : "manual" });
  const text = await response.text();
  return { status: response.status, location: response.headers.get("location") || "", text, headers: response.headers };
}

console.log(`体检目标：${BASE}\n`);

// 1. 服务健康：数据源必须是 live，否则 OAuth 之外的部分也是假的
const health = await get("/api/health");
const healthJson = JSON.parse(health.text || "{}");
if (health.status === 200 && healthJson.dataSource === "live") ok("健康检查", "dataSource=live");
else bad("健康检查", `status=${health.status} dataSource=${healthJson.dataSource}`);

// 2. 凭证是否下发到运行环境
const status = await get("/api/auth/status");
const authJson = JSON.parse(status.text || "{}");
if (authJson.configured) ok("OAuth 凭证已生效", `appId 已配置，redirectUri=${authJson.redirectUri}`);
else bad("OAuth 凭证未生效", "configured=false —— 环境变量没下发或值为空");

// 3. 回调地址必须是线上 https 地址，且与提交表单里填的一致
const expected = `${BASE}/api/auth/zhihu/callback`;
if (authJson.redirectUri === expected) ok("回调地址正确", expected);
else bad("回调地址不匹配", `实际=${authJson.redirectUri || "(空)"}　期望=${expected}`);

// 4. 授权入口：必须 302 到 openapi.zhihu.com/authorize，且带全 app_id / redirect_uri / state
const start = await get("/api/auth/zhihu/start");
if (start.status >= 300 && start.status < 400 && start.location.startsWith("https://openapi.zhihu.com/authorize")) {
  const url = new URL(start.location);
  const appId = url.searchParams.get("app_id");
  const redirect = url.searchParams.get("redirect_uri");
  const state = url.searchParams.get("state");
  const responseType = url.searchParams.get("response_type");
  ok("授权入口跳转正确", start.location.slice(0, 96) + "…");
  appId ? ok("授权 URL 带 app_id", `${appId.slice(0, 6)}***`) : bad("授权 URL 缺 app_id");
  redirect === expected ? ok("授权 URL 带 redirect_uri", "与线上一致") : bad("授权 URL 的 redirect_uri 不符", redirect || "(空)");
  state && state.length >= 16 ? ok("授权 URL 带 state", `${state.slice(0, 8)}…`) : bad("授权 URL 缺 state");
  responseType === "code" ? ok("response_type=code") : bad("response_type 不是 code", String(responseType));
} else if (start.status === 503) {
  bad("授权入口返回 503", "OAUTH_NOT_CONFIGURED —— 就是你截图里那条错误");
} else {
  bad("授权入口异常", `status=${start.status} location=${start.location.slice(0, 80)}`);
}

// 5. 失败路径：不带 code 命中回调，应回到前端并带上 login=failed，而不是抛 500
const noCode = await get("/api/auth/zhihu/callback");
if (noCode.status === 503) {
  bad("回调失败路径", "503 OAUTH_NOT_CONFIGURED（凭证未配置）");
} else if (noCode.status >= 300 && noCode.status < 400 && noCode.location.includes("login=failed")) {
  ok("缺 code 时优雅回退", `302 → ${noCode.location}`);
} else {
  bad("缺 code 时未优雅回退", `status=${noCode.status} location=${noCode.location}`);
}

// 6. 单 Cookie 透传检查：确认 CloudBase 网关不会吞掉主会话 Cookie rings_sid
const logoutRes = await fetch(`${BASE}/api/auth/logout`, { method: "POST", redirect: "manual" });
const setCookies = logoutRes.headers.getSetCookie
  ? logoutRes.headers.getSetCookie()
  : [logoutRes.headers.get("set-cookie") || ""];
if (setCookies.some((c) => c.startsWith("rings_sid="))) {
  ok("主会话 Set-Cookie 透传正常", "rings_sid 未被网关吞掉");
} else {
  bad("主会话 Set-Cookie 丢失", `实际=${JSON.stringify(setCookies)}`);
}

// 7. 前端是否暴露登录入口（配置好之后应该是可见的）
const home = await get("/");
const bundle = (home.text.match(/src="(\/assets\/index-[^"]+\.js)"/) || [])[1];
if (bundle) {
  const js = await get(bundle);
  const hasAuthButton = /auth\/zhihu\/start/.test(js.text);
  hasAuthButton
    ? info("前端包内含登录入口", `${bundle}（配置生效后页面右上角出现「知乎登录」）`)
    : bad("前端包内没有登录入口", bundle);
  const leaked = /ZHIHU_OAUTH_APP_KEY|[0-9a-f]{32}/.test(js.text.replace(/[0-9a-f]{8}-[0-9a-f]{4}/g, ""));
  leaked ? bad("前端包内疑似出现密钥串") : ok("前端包内无密钥泄漏");
} else {
  bad("首页没有找到入口 bundle");
}

console.log(`\n结果：${pass} 通过 / ${fail} 不通过`);
console.log(
  [
    "",
    "剩余需要人手的四步（把浏览器当评委）：",
    "  1. 无痕窗口打开首页 → 右上角应出现「知乎登录」→ 点击 → 知乎授权页 → 同意",
    "  2. 回到站内应显示知乎昵称与头像（说明 authorization_code 换 token、拉用户信息都通了）",
    "  3. 点退出 → 头像消失，/api/auth/status 的 loggedIn 变回 false",
    "  4. 复制授权链接隔 11 分钟再访问（state 过期）→ 应回到 /?login=failed&reason=bad_state 而不是报错页"
  ].join("\n")
);

process.exit(fail ? 1 : 0);
