/**
 * 云函数入口（CommonJS，事件函数）
 *
 * 为什么是事件函数而不是 Web 函数：
 * 环境默认的 HTTP 路由把函数注册为 SCF（事件函数），Web 函数会因为
 * FUNCTIONS_PARAM_INVALID 被路由拒绝。事件函数经 API 网关转发时响应会被缓冲，
 * 因此 SSE 不可用——前端通过 /api/health 的 streaming=false 自动切换到一次性请求。
 *
 * 业务代码是 ESM，这里用动态 import 引入，保证线上与本地跑的是同一份代码。
 */
const path = require("node:path");

let handlerPromise = null;

function getHandler() {
  if (!handlerPromise) {
    handlerPromise = (async () => {
      const serverless = require("serverless-http");
      const { createApp } = await import("./server/src/app.js");
      const app = createApp({
        serveStatic: true,
        staticDir: path.join(__dirname, "web/dist")
      });
      // image/* 必须按二进制处理：否则网关会按文本截断，PNG 直接损坏
      return serverless(app, { binary: ["image/*", "font/*", "application/octet-stream"] });
    })();
  }
  return handlerPromise;
}

exports.main = async (event, context) => {
  // 调试用：仅在显式开启 DEBUG_ECHO=1 时回显网关事件，生产默认关闭
  if (process.env.DEBUG_ECHO === "1" && event && (event.path === "/api/echo" || event.requestContext?.path === "/api/echo")) {
    return {
      statusCode: 200,
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ eventKeys: Object.keys(event ?? {}), event, contextKeys: Object.keys(context ?? {}) })
    };
  }

  try {
    const handler = await getHandler();
    return await handler(event, context);
  } catch (error) {
    return {
      statusCode: 500,
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ error: "FUNCTION_ERROR", message: error.message })
    };
  }
};
