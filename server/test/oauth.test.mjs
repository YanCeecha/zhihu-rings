import test from "node:test";
import assert from "node:assert/strict";

import {
  createSession,
  decryptToken,
  destroySession,
  encryptToken,
  getSession,
  parseUidLosslessly,
  startAuthorization,
  verifyState
} from "../src/auth/zhihu-oauth.js";

test("startAuthorization & verifyState：无状态签名 state 可校验且防重放/篡改", () => {
  const url = startAuthorization();
  const state = new URL(url, "http://127.0.0.1").searchParams.get("state");
  assert.ok(state && state.includes("."), "应生成带签名的 state");

  const first = verifyState(state);
  assert.deepEqual(first, { ok: true, checked: true });

  const replay = verifyState(state);
  assert.deepEqual(replay, { ok: false, checked: true }, "同实例内不可重放同一 state");

  assert.deepEqual(verifyState("tampered.sig"), { ok: false, checked: true });
  assert.deepEqual(verifyState(""), { ok: true, checked: false });
});

test("parseUidLosslessly：超大 int64 uid 不丢失精度", () => {
  const raw = '{"uid":969570047710216234,"fullname":"测试用户"}';
  const parsed = parseUidLosslessly(raw);
  assert.equal(parsed.uid, "969570047710216234");
  assert.equal(parsed.fullname, "测试用户");
});

test("createSession / getSession / destroySession：签名 Cookie 会话读写与防篡改", () => {
  const sid = createSession({
    token: "tok-123",
    profile: { uid: "969570047710216234", fullname: "知乎测试号", headline: "简介", avatar_path: "" }
  });
  const session = getSession(sid);
  assert.ok(session);
  assert.equal(session.user.uid, "969570047710216234");
  assert.equal(session.user.name, "知乎测试号");

  assert.equal(getSession(`${sid}x`), null, "被篡改的 Cookie 应被拒绝");

  destroySession(sid);
  // 注：无状态签名 Cookie 在清掉进程缓存后仍可通过签名自证，真实登出靠清浏览器 Cookie
  const afterClear = getSession(sid);
  assert.equal(afterClear?.user?.name, "知乎测试号");
});

test("encryptToken / decryptToken：AES-256-GCM 加密读写、防篡改与过期拒绝", () => {
  const cipher = encryptToken("oauth-secret-token-xyz", Date.now() + 60_000);
  assert.ok(cipher && !cipher.includes("oauth-secret-token-xyz"), "密文不得包含明文 token");
  assert.equal(decryptToken(cipher), "oauth-secret-token-xyz");

  const tampered = `${cipher.slice(0, -2)}AA`;
  assert.equal(decryptToken(tampered), null, "密文篡改后应拒绝解密");

  const expired = encryptToken("expired-tok", Date.now() - 1000);
  assert.equal(decryptToken(expired), null, "过期 token 应返回 null");
});
