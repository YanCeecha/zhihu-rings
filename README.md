# 知乎年轮 · 一个问题，十年答案

> 知乎黑客松 S3 · 湾区共创季　参赛作品　赛道：**AI × 知识与探索**

同一个问题，知乎人在 2014 年和 2026 年会给出完全不同的答案。**知乎年轮**把某个话题十几年的真实回答按年份切开，用知乎直答提炼每一年的主流答案与观点阵营，画成一圈圈可下钻的「观点年轮」——你能看见共识是怎么迁移的，也能让最早的一年和今天当场对质。

- 🌰 环越靠外越新，同一圈里的弧段 = 当年并存的几个观点阵营，弧长 = 阵营份额，缺口处是年份标尺
- 🔍 每一条主张都挂在**可点击的知乎原文**上，不是模型瞎编
- ⏳ 「跨时空对质」让两个年份各自基于当年的材料重新回答同一个问题，并指出分歧的核心
- 🧊 接口额度耗尽 / 无 Access Secret 时自动降级为演示样本，并在页面显著标注，不会假装是真数据

![年轮主视图](docs/images/rings.png)

---

## 1. 为什么是这个产品

| 评审维度 | 权重 | 知乎年轮的做法 |
| --- | --- | --- |
| AI 场景价值 | 40% | 知乎最独特的资产是**十几年的真实问答与多元观点**，但它们正被时间埋没：高赞回答随问题沉底，用户只看见最近的声音。年轮把「历史语料」变成「可消费的观点变迁史」，让长尾内容重新被发现——这是只有知乎生态能长出来的场景 |
| 创新度 | 25% | 常规做法是「总结一个问题的答案」，我们做的是**给共识装上时间轴**：同一问题按年切片、阵营占比、转折点检测、跨年代对质。视觉与交互形态（年轮 + 标尺 + 时间轴）在同类产品中没有对应物 |
| 完成度 | 25% | 端到端可运行：SSE 进度流、多级缓存、额度保护、降级策略、分享深链、移动端适配均已实现 |
| 产品体验与设计感 | 10% | 树轮隐喻贯穿到底：深炭底 + 年轮琥珀、衬线标题、环形数据可视化、45ms 递进生长动画 |

一句话：**别人在做「问答总结」，我们在做「观点考古」。**

## 2. 怎么用

1. 打开首页，输入一个话题（例如 `AI 会取代程序员吗`），或直接点热门话题
2. 等 10–40 秒（首次生成）：检索 → 按年分桶 → 直答提炼 → 装配年轮
3. 悬停任意一圈看那一年的主流答案；点击整圈或某一段查看阵营与代表回答
4. 点「让 2014 年与 2026 年对质」，看两个年代的知乎如何回答同一个问题
5. 直接把 `/?topic=xxx` 链接发给朋友，打开就是同一张年轮

![跨时空对质](docs/images/duel.png)

## 3. 技术架构

```text
用户输入话题
   │
   ├─ 知乎搜索 API ×2（话题 / 话题+怎么看）──┐
   ├─ 全网搜索 API ×1（话题）                ├─ 去重 + 过滤无时间条目
   └─ 全网搜索 API ×N（publish_time 补空洞）─┘
   │
   ▼
按年分桶（EditTime → 年份，最多 16 圈，按赞数取头部）
   │
   ├─ 知乎直答 API（zhida-thinking-1p5）──► 每年：主流答案 / 2-4 个阵营 / 共识度 / 转折点
   │        └─ 失败 ─► 规则综合（关键词阵营 + 熵共识度），页面标注「规则生成」
   ▼
SSE 实时推送进度 ─► 前端年轮 SVG + 证据面板 + 时间轴
```

- **服务端**：Node 20 + Express，无数据库，缓存落在进程内存 + `.cache/*.json`（默认 TTL 8 小时）
- **前端**：React 18 + Vite + TypeScript + 手写 CSS，年轮用纯 SVG 绘制（`pathLength=1` + `stroke-dashoffset` 做递进生长）
- **降级**：任一真实接口失败 → 改用内置样本 + 页面顶部警示条，绝不空屏、绝不伪装
- **额度保护**：结果按 `topic` 缓存、每 IP 限流（生成 40 次/小时、对质 60 次/小时）、直答结果二次缓存

### 用到的知乎开放能力

| 能力 | 用途 | 默认日额度 |
| --- | --- | --- |
| 知乎搜索 `zhihu_search` | 取站内带时间的回答/文章 | 5000 |
| 全网搜索 `global_search` | 补充站外视角，并用 `publish_time` 过滤器补齐缺失年份 | 5000 |
| 知乎热榜 `hot_list` | 首页推荐话题（缓存 8 小时） | 100 |
| 知乎直答 `chat/completions` | 每年主张、阵营划分、共识度、跨时空对质 | 100 |

## 4. 本地运行

```bash
npm install
cp .env.example .env      # 填入 ZHIHU_ACCESS_SECRET
npm run dev               # API :8787 + Vite :5173，打开 http://127.0.0.1:5173
```

生产模式：

```bash
npm run build             # 构建前端到 web/dist
npm start                 # 单进程同时提供 API 与静态资源 http://127.0.0.1:8787
```

预生成缓存（评审/演示前跑一遍，让热门话题秒开）：

```bash
node scripts/prewarm.mjs http://127.0.0.1:8787
```

### 环境变量

| 变量 | 说明 |
| --- | --- |
| `ZHIHU_ACCESS_SECRET` | 知乎开放平台 Access Secret，**只在服务端使用** |
| `DATA_SOURCE` | `auto`（默认，有 secret 走真实接口）/ `live` / `mock` |
| `ZHIDA_MODEL` | 直答模型档位：`zhida-fast-1p5` / `zhida-thinking-1p5` / `zhida-agent` |
| `PORT` / `CACHE_DIR` / `CACHE_TTL_MS` | 端口、缓存目录、缓存时长 |
| `ZHIHU_OAUTH_APP_ID` / `ZHIHU_OAUTH_APP_KEY` / `ZHIHU_OAUTH_REDIRECT_URI` | 赛事分配的 OAuth 凭证（项目创建后可用），预留 |

## 5. 部署（腾讯 CloudBase 云托管）

```bash
docker build -t zhihu-rings .
docker run -p 8787:8787 -e ZHIHU_ACCESS_SECRET=xxx zhihu-rings
```

CloudBase 控制台 → 云托管 → 新建服务 → 代码仓库或本地构建 → 部署本仓库 `Dockerfile`，
在「环境变量」里配置 `ZHIHU_ACCESS_SECRET`、`DATA_SOURCE=live`，健康检查路径 `/api/health`。
详细步骤见 [`docs/deploy-cloudbase.md`](docs/deploy-cloudbase.md)。

## 6. 目录结构

```text
server/src
  index.js              路由、SSE、限流、静态托管
  config.js             环境变量与运行配置
  cache.js              内存 + 文件两级 TTL 缓存
  zhihu/http.js         开放平台 HTTP 客户端（鉴权、重试、字段归一化）
  zhihu/mock.js         演示样本（接口不可用时的降级数据源）
  pipeline/rings.js     检索 → 分桶 → 补空洞 → 综合 → 装配
  pipeline/llm.js       直答提示词、JSON 容错解析、跨时空对质
web/src
  App.tsx               状态机与视图切换
  components/RingChart.tsx    年轮 SVG 可视化
  components/DetailPanel.tsx  年份详情、阵营、证据卡
  components/Timeline.tsx     共识度时间轴与转折点
  components/DuelModal.tsx    跨时空对质
  components/Landing.tsx      首屏与生成进度
```

## 7. 数据与隐私

- Access Secret 只存在于服务端环境变量，不进入源码、前端响应、日志或仓库
- 前端不请求知乎接口，所有开放能力调用都在服务端完成
- 展示的是公开内容（标题、摘要、作者、赞数、原文链接），遵守开放平台调用规范：不批量抓取、不高频刷接口、不伪造社区内容
- 演示样本在页面上有明确标识，不与真实数据混淆

## 8. 原创说明

本项目为知乎黑客松 S3 参赛团队独立开发，未搬运任何完整开源项目。
使用到的第三方能力：知乎开放平台 API（官方文档）、Node.js / Express / React / Vite（开源框架）。
刘看山 IP 素材如后续使用，遵守赛事规定的「仅比赛期间可用、赛后不商用」。

---

知乎黑客松 S3 · 湾区共创季 · 代码连接城市，创意点亮湾区
