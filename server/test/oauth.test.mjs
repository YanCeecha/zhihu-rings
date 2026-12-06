import test from "node:test";
import assert from "node:assert/strict";

import {
  createSession,
  decryptToken,
  destroySession,
  encryptToken,
  getSession,
  parseProfileResponse,
  parseTokenResponse,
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

test("createSession / getSession / destroySession：单条 AES-GCM 加密会话读写、跨实例还原与防篡改", () => {
  const sid = createSession({
    token: "tok-123",
    tokenExpiresIn: 3600,
    profile: { uid: "969570047710216234", fullname: "知乎测试号", headline: "简介", avatar_path: "" }
  });
  assert.ok(!sid.includes("tok-123"), "加密 Cookie 不得明文包含 OAuth token");
  const session = getSession(sid);
  assert.ok(session);
  assert.equal(session.user.uid, "969570047710216234");
  assert.equal(session.user.name, "知乎测试号");
  assert.equal(session.token, "tok-123");

  assert.equal(getSession(`${sid}x`), null, "被篡改的 Cookie 应被拒绝");

  // 清除进程内存后，模拟落到另一台 CloudBase 实例：单条加密 Cookie 仍能还原用户与 token
  destroySession(sid);
  const crossInstance = getSession(sid);
  assert.equal(crossInstance?.user?.name, "知乎测试号");
  assert.equal(crossInstance?.token, "tok-123");
});

test("parseTokenResponse & parseProfileResponse：兼容平铺与 {code:20000,data:{...}} 嵌套格式", () => {
  const flatTok = parseTokenResponse('{"access_token":"t1","expires_in":3600}', 200);
  assert.equal(flatTok.access_token, "t1");

  const wrappedTok = parseTokenResponse('{"code":20000,"data":{"access_token":"t2","expires_in":7200}}', 200);
  assert.equal(wrappedTok.access_token, "t2");

  assert.throws(
    () => parseTokenResponse('{"code":20001,"data":"Access denied: not exists"}', 200),
    /Access denied: not exists/
  );

  const flatProfile = parseProfileResponse('{"uid":969570047710216234,"fullname":"平铺用户"}');
  assert.equal(flatProfile.uid, "969570047710216234");
  assert.equal(flatProfile.fullname, "平铺用户");

  const wrappedProfile = parseProfileResponse(
    '{"code":20000,"data":{"uid":969570047710216235,"fullname":"嵌套用户"}}'
  );
  assert.equal(wrappedProfile.uid, "969570047710216235");
  assert.equal(wrappedProfile.fullname, "嵌套用户");

  assert.throws(
    () => parseProfileResponse('{"code":404,"data":"User don\'t exist"}'),
    /User don't exist/
  );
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
