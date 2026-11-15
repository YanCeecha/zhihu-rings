# 生产镜像：一个容器同时提供 API 与静态前端
FROM node:20-alpine AS base
WORKDIR /app

# 只拷贝依赖清单，最大化利用构建缓存
COPY package.json package-lock.json* ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci --omit=dev --workspace server --include-workspace-root \
  || npm install --omit=dev --workspace server --include-workspace-root

# 构建前端需要 devDependencies
COPY web ./web
RUN npm install --workspace web --include-workspace-root && npm run build --workspace web

# 拷贝服务端源码
COPY server ./server

ENV NODE_ENV=production \
    PORT=8787 \
    DATA_SOURCE=auto \
    ZHIDA_MODEL=zhida-thinking-1p5

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
