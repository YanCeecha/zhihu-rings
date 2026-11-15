# 生产镜像：一个容器同时提供 API 与静态前端
# 说明：单阶段构建，先装全量依赖再构建前端，牺牲一点镜像体积换取构建稳定性（黑客松 Demo 优先可用）
FROM node:20-alpine AS base
WORKDIR /app

# 只拷贝依赖清单，最大化利用构建缓存
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci --no-audit --no-fund

# 源码与构建
COPY . .
RUN npm run build --workspace web

ENV NODE_ENV=production \
    PORT=8787 \
    DATA_SOURCE=auto \
    ZHIDA_MODEL=zhida-fast-1p5

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
