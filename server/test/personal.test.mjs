import test from "node:test";
import assert from "node:assert/strict";

import { buildPersonalRings, PersonalRingsError } from "../src/pipeline/personal.js";
import { ZhihuApiError } from "../src/zhihu/http.js";

const makeItem = (overrides) => ({
  id: `id-${Math.random().toString(36).slice(2, 8)}`,
  title: "测试标题",
  excerpt: "测试摘要内容",
  url: "https://www.zhihu.com/question/1/answer/1",
  author: "我的创作",
  votes: 120,
  comments: 5,
  authority: 2,
  ranking: 0,
  time: Date.UTC(2023, 5, 1),
  type: "answer",
  source: "zhihu",
  origin: "content",
  ...overrides
});

test("buildPersonalRings：缺少 oauthToken 时直接报 401 TOKEN_EXPIRED", async () => {
  let called = false;
  const client = {
    async userContents() {
      called = true;
      return { items: [], paging: { IsEnd: true } };
    }
  };
  await assert.rejects(
    () => buildPersonalRings({ client, oauthToken: "", user: { name: "测试号" }, source: "mock" }),
    (err) => err instanceof PersonalRingsError && err.code === "TOKEN_EXPIRED" && err.status === 401
  );
  assert.equal(called, false, "无 token 时不得调用任何用户数据接口");
});

test("buildPersonalRings：上游鉴权失败（20001）立即抛出 401，绝不静默降级", async () => {
  const client = {
    async userContents() {
      throw new ZhihuApiError("token invalid", { code: 20001, status: 200 });
    },
    async userCollections() {
      return [];
    },
    async userFavlists() {
      return [];
    }
  };
  await assert.rejects(
    () => buildPersonalRings({ client, oauthToken: "expired-tok", user: { name: "测试号" }, source: "mock" }),
    (err) => err instanceof PersonalRingsError && err.code === "TOKEN_EXPIRED" && err.status === 401
  );
});

test("buildPersonalRings：0 创作且 0 公开收藏时返回 422 EMPTY_PERSONAL_DATA", async () => {
  const client = {
    async userContents() {
      return { items: [], paging: { IsEnd: true } };
    },
    async userCollections() {
      return [];
    },
    async userFavlists() {
      return [];
    }
  };
  await assert.rejects(
    () => buildPersonalRings({ client, oauthToken: "valid-tok", user: { name: "潜水用户" }, source: "mock" }),
    (err) => err instanceof PersonalRingsError && err.code === "EMPTY_PERSONAL_DATA" && err.status === 422
  );
});

test("buildPersonalRings：合并公开创作与收藏、按 URL 去重并产出个人年轮与决策卡", async () => {
  const sharedUrl = "https://www.zhihu.com/question/100/answer/200";
  const client = {
    async userContents(tok) {
      assert.equal(tok, "tok-ok");
      return {
        items: [
          makeItem({ title: "2021 觉得值得冲一把", excerpt: "值得，建议趁早开始", url: sharedUrl, time: Date.UTC(2021, 4, 1), origin: "content" }),
          makeItem({ title: "2024 重新算账风险高", excerpt: "风险上升，不建议盲目", url: "https://www.zhihu.com/question/101/answer/201", time: Date.UTC(2024, 6, 1), origin: "content" })
        ],
        paging: { IsEnd: true }
      };
    },
    async userCollections(tok) {
      assert.equal(tok, "tok-ok");
      return [
        // 与创作同 URL 应去重
        makeItem({ title: "重复条目", url: sharedUrl, time: Date.UTC(2021, 4, 1), origin: "collection" }),
        makeItem({ title: "2026 取决于行业和时机", excerpt: "因人而异，取决于边界", url: "https://www.zhihu.com/question/102/answer/202", time: Date.UTC(2026, 2, 1), origin: "collection" })
      ];
    },
    async userFavlists() {
      return [];
    },
    async userFavlistContents() {
      return { items: [], paging: { IsEnd: true } };
    }
  };

  const result = await buildPersonalRings({
    client,
    oauthToken: "tok-ok",
    user: { uid: "123", name: "柚子茶" },
    source: "mock"
  });

  assert.equal(result.topic, "柚子茶的知乎年轮");
  assert.equal(result.meta.personal, true);
  assert.equal(result.years.length, 3);
  assert.equal(result.meta.stats.items, 3, "重复 URL 条目应去重");
  assert.ok(result.advice && result.advice.question.includes("柚子茶的知乎年轮"));
});
