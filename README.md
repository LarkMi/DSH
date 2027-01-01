# 猪企三阶段评分看板

9只猪企的三阶段趋势评分看板：

- **三阶段窗口**：等权60日/20日动量切换 20+40 / 40+60 / 60+120；
- **只用 GitHub 账号也能跑**：Pages 展示 + Actions 手动触发更新；
- 想自动每15分钟：加 Cloudflare Worker（可选）；
- **10日评分变化**：每只股票一张小趋势图；
- 浅色莫兰迪配色，手机端适配；
- 宽度<30% 时**空仓防御**，确认2天。

> 评分是排名，不是绝对涨跌；仅供研究，不构成投资建议。

## 目录

```
猪企评分看板/
├─ index.html          # GitHub Pages 首页
├─ styles.css
├─ app.js              # 前端：读 data/latest.json，60秒刷新
├─ data/
│  ├─ latest.json      # 最新排名
│  └─ history.json     # 历史收盘，供更新脚本使用
├─ scripts/
│  ├─ build_seed.py    # 重新生成初始 data/*.json
│  ├─ update_ranking.py # 抓行情、算评分、更新 data/*.json
│  ├─ sync_daily.py     # 用日线同步历史
│  └─ three_stage.py    # 三阶段算法核心
├─ .github/workflows/
│  └─ update-ranking.yml # 手动触发（可改定时）
└─ worker/             # 可选：Cloudflare 自动15分钟
   ├─ wrangler.toml
   └─ src/index.js
```

## 方案A：只用 GitHub（手动更新，推荐先用）

1. 新建 GitHub 仓库；
2. 把本目录**全部内容**（包括 `.github`）放到仓库根目录；
3. Settings → Pages → Deploy from a branch → `main` / `root`；
4. 打开仓库的 **Actions** 标签 → 左侧 **Update pig ranking** → **Run workflow**；
5. 等 1—2 分钟，Action 会抓最新行情、提交 `data/latest.json`，Pages 自动重建；
6. 刷新页面即可看到最新排名。

> 每次想更新，点一次 **Run workflow** 即可；不需要服务器、不需要 Cloudflare。

## 页面上的两个按钮

- **更新行情（本页）**：浏览器直接加载腾讯行情，重算三阶段评分并刷新当前页面。  
  - 不写入仓库；
  - 只影响当前浏览器；
  - 免费源被拦截时会提示失败。
- **运行 GitHub Action（写入仓库）**：打开 Actions 页面，手动 Run workflow。  
  - 会提交 `data/latest.json`；
  - 所有访客都能看到更新；
  - 持久化、可追溯。

> 想让“更新行情（本页）”也持久化，需要后端/Worker 代持 token；纯静态 Pages 做不到安全的一键写入仓库。

## 页面顶部的时间

- **行情**：腾讯报价时间（最新价格对应的时间）；
- **更新**：Action 或本页脚本实际执行/写入的时间。

两者可能不同：例如收盘后行情时间是 15:00/16:15，而 Action 可能在 22:00 才运行。

## 本地预览

```bash
cd 猪企评分看板
python -m http.server 8000
# 打开 http://localhost:8000
```

页面读取 `data/latest.json`；执行过 `scripts/update_ranking.py` 后就是最新数据。

## 方案B：Cloudflare 自动15分钟（可选）

### 部署 Cloudflare Worker

### 1. 安装并登录

```bash
cd worker
npx wrangler login
```

### 2. 创建 KV

```bash
npx wrangler kv namespace create SCORE_KV
```

把输出里的 `id` 填到 `wrangler.toml`：

```toml
[[kv_namespaces]]
binding = "SCORE_KV"
id = "你的KV_ID"
```

### 3. 部署

```bash
npx wrangler deploy
```

记下输出的 Worker URL，例如：

```
https://pig-score-api.yourname.workers.dev
```

### 4. 初始化历史数据

```bash
npx wrangler kv key put --binding=SCORE_KV history --path=../data/history.json --remote
```

可选：同时写入最新快照

```bash
npx wrangler kv key put --binding=SCORE_KV latest --path=../data/latest.json --remote
```

### 5. 前端接 Worker

编辑 `app.js` 第一行：

```js
const API_BASE = 'https://pig-score-api.yourname.workers.dev';
```

提交到 GitHub，Pages 自动更新。

### 6. 验证

```bash
curl https://pig-score-api.yourname.workers.dev/api/health
curl https://pig-score-api.yourname.workers.dev/api/ranking
```

## 更新频率

- Cron：`*/15 1-7 * * 1-5`（UTC）；
- Worker 内部再判断北京时间：
  - 09:25—11:35
  - 12:55—15:05
- 非交易时段不抓价、不写 KV；
- 页面每60秒读一次 Worker 缓存，不直接打行情源。

## 免费源的限制

- 腾讯行情免费、无 SLA；可能偶发空数据/限流；
- 15分钟是免费源下较稳的频率，5分钟容易触发限制；
- Worker 会保留上一次成功数据；失败时页面显示旧时间和“离线”状态；
- 生产/商用请换付费数据源，并确认接口条款。

## 重新生成种子

```bash
python scripts/build_seed.py
```

依赖同目录上级的 `ETF_单标的_多窗口相对_20261209/data/日线_最新.csv`。

## 评分口径

三阶段规则：

- 等权指数60日>0且20日>0 → 20+40；
- 等权指数60日>0但20日≤0 → 40+60；
- 等权指数60日≤0 → 60+120；
- 宽度<30%时为空仓防御，连续2天确认。

每个窗口内：

```
score = (rank(r短) + rank(r长)) / 2
```

- 用股价相对走势代替相对市值（股本不变假设）；
- 相对牧原的基准在变化率中会约掉，因此等价于自身动量排名；
- 宽度 = 9只中收盘价站上MA20的比例。

