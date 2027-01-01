// 部署 Worker 后，把这里改成你的 Worker 地址，例如：
// const API_BASE = 'https://pig-score-api.yourname.workers.dev';
const API_BASE = '';
const SEED = 'data/latest.json';

const NAMES = {
  sz002714: '牧原股份', sz002124: '天邦食品', sh603477: '巨星农牧',
  sh600975: '新五丰', sh605296: '神农集团', sz001201: '东瑞股份',
  sz002157: '正邦科技', sz000876: '新希望', sz002567: '唐人神',
};
const CODES = Object.keys(NAMES);
const M = 'sz002714';
const THRESHOLD = 30;

let currentWindow = '20+40';
let historyCache = null;

const $ = (id) => document.getElementById(id);

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    hour12: false,
  });
}

function cls(v) {
  if (v == null) return '';
  return v > 0 ? 'pos' : (v < 0 ? 'neg' : '');
}

function pct(v) {
  if (v == null) return '—';
  return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
}

function windowPair(label) {
  const p = String(label || '20+40').split('+').map(Number);
  if (p.length === 2 && p.every(v => Number.isFinite(v) && v > 0)) return p;
  return [20, 40];
}

function changePct(series, n) {
  if (!series || series.length <= n) return null;
  const prev = series[series.length - 1 - n];
  return prev ? series[series.length - 1] / prev - 1 : null;
}

function rankPct(values) {
  const items = Object.entries(values).filter(([, v]) => v !== null && Number.isFinite(v));
  items.sort((a, b) => a[1] - b[1]);
  const n = items.length;
  const out = {};
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && items[j + 1][1] === items[i][1]) j++;
    const r = ((i + 1) + (j + 1)) / 2 / n;
    for (let k = i; k <= j; k++) out[items[k][0]] = r;
    i = j + 1;
  }
  return out;
}

function equalWeightMomentum(history) {
  const n = history.dates.length;
  const ew = [1];
  for (let k = 1; k < n; k++) {
    let sum = 0, cnt = 0;
    for (const code of CODES) {
      const p = history.prices[code];
      if (p && p[k - 1] && p[k] != null) { sum += p[k] / p[k - 1] - 1; cnt++; }
    }
    ew.push(ew[ew.length - 1] * (1 + (cnt ? sum / cnt : 0)));
  }
  return [changePct(ew, 20), changePct(ew, 60)];
}

function selectWindow(ew20, ew60) {
  if (ew60 != null && ew60 > 0) return ew20 != null && ew20 > 0 ? [20, 40] : [40, 60];
  return [60, 120];
}

function buildRanking(history, quotes, w1, w2) {
  const m = history.prices[M] || [];
  const r1 = {}, r2 = {}, above = {};
  for (const code of CODES) {
    const s = history.prices[code] || [];
    const rel = s.map((p, k) => (m[k] ? p / m[k] : null));
    r1[code] = changePct(rel, w1);
    r2[code] = changePct(rel, w2);
    const ma = s.slice(-20).reduce((a, b) => a + b, 0) / Math.min(20, s.length);
    above[code] = s[s.length - 1] > ma;
  }
  const a = rankPct(r1), b = rankPct(r2);
  const rows = CODES.map(code => {
    const q = quotes[code] || {};
    return {
      code,
      name: NAMES[code],
      price: q.price ?? history.prices[code][history.prices[code].length - 1],
      change_pct: q.change_pct != null ? +q.change_pct.toFixed(2) : null,
      r1: r1[code] != null ? +(r1[code] * 100).toFixed(2) : null,
      r2: r2[code] != null ? +(r2[code] * 100).toFixed(2) : null,
      score: +((a[code] + b[code]) / 2).toFixed(3),
      above_ma20: !!above[code],
    };
  });
  rows.sort((x, y) => y.score - x.score);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

function computeLatest(history, quotes) {
  const [ew20, ew60] = equalWeightMomentum(history);
  const [w1, w2] = selectWindow(ew20, ew60);
  const rows = buildRanking(history, quotes, w1, w2);
  const breadth = +(rows.filter(r => r.above_ma20).length / rows.length * 100).toFixed(1);
  const defense = breadth < THRESHOLD;
  const times = Object.values(quotes).map(q => q.time).filter(Boolean).sort();
  const t = shanghaiNow();
  const rule = (ew60 != null && ew60 > 0)
    ? (ew20 != null && ew20 > 0 ? 'EW60>0且EW20>0 → 20+40' : 'EW60>0但EW20≤0 → 40+60')
    : 'EW60≤0 → 60+120';
  return {
    updated_at: t.iso,
    price_time: times.length ? times[times.length - 1] : null,
    source: '腾讯行情 · 本页更新',
    algorithm: '三阶段',
    window: `${w1}+${w2}`,
    w1, w2,
    stage_rule: rule,
    ew20_pct: ew20 != null ? +(ew20 * 100).toFixed(2) : null,
    ew60_pct: ew60 != null ? +(ew60 * 100).toFixed(2) : null,
    threshold: THRESHOLD,
    confirm: 2,
    breadth,
    defense,
    target: defense ? '空仓' : rows[0].name,
    target_code: defense ? null : rows[0].code,
    top: rows[0].name,
    ranking: rows,
  };
}

function render(data, offline = false) {
  const rows = data.ranking || [];
  const [w1, w2] = windowPair(data.window);
  const label = data.window || `${w1}+${w2}`;
  const defense = !!data.defense;
  const top = rows.find(r => r.name === data.top) || rows[0];

  $('updated').textContent = `更新 ${fmtTime(data.updated_at)}${offline ? ' · 离线种子' : ''}`;
  $('priceTime').textContent = `行情 ${fmtTime(data.price_time || data.updated_at)}`;
  $('dot').className = 'dot' + (offline ? ' off' : '');
  $('source').textContent = data.source || '—';
  $('topName').textContent = data.target || (defense ? '空仓' : data.top) || '—';
  $('topScore').textContent = top
    ? (defense ? `第1名 ${data.top} · 评分 ${top.score.toFixed(3)}` : `评分 ${top.score.toFixed(3)} · ${w1}日 ${pct(top.r1)}`)
    : '—';
  $('stageName').textContent = label;
  $('stageRule').textContent = `${data.stage_rule || ''} · EW20 ${pct(data.ew20_pct)} / EW60 ${pct(data.ew60_pct)}`;
  $('breadth').textContent = data.breadth != null ? data.breadth.toFixed(1) + '%' : '—';
  $('mode').textContent = defense ? '防御：空仓' : '攻击：持有第1';
  $('rankWindow').textContent = `· 当前窗口 ${label}`;
  $('colR1').textContent = `${w1}日`;
  $('colR2').textContent = `${w2}日`;
  $('count').textContent = `${rows.length} 只`;

  $('rows').innerHTML = rows.map(r => `
    <tr class="${!defense && r.rank === 1 ? 'top1' : ''}">
      <td class="num">${r.rank}</td>
      <td><span class="name">${r.name}</span></td>
      <td class="num">${r.price != null ? r.price.toFixed(2) : '—'}</td>
      <td class="num ${cls(r.change_pct)}">${pct(r.change_pct)}</td>
      <td class="num">${pct(r.r1)}</td>
      <td class="num">${pct(r.r2)}</td>
      <td>
        <div class="score-cell">
          <div class="bar"><i style="width:${Math.max(2, r.score * 100)}%"></i></div>
          <span>${r.score.toFixed(3)}</span>
        </div>
      </td>
      <td class="num flag">${r.above_ma20 ? '是' : '否'}</td>
    </tr>
  `).join('');
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('http ' + res.status);
  return res.json();
}

function scoreAt(history, idx, w1, w2) {
  const m = history.prices[M] || [];
  const r1 = {}, r2 = {};
  for (const code of CODES) {
    const s = history.prices[code] || [];
    if (idx < w2 || !m[idx] || !m[idx - w1] || !m[idx - w2]) continue;
    const relNow = s[idx] / m[idx];
    r1[code] = relNow / (s[idx - w1] / m[idx - w1]) - 1;
    r2[code] = relNow / (s[idx - w2] / m[idx - w2]) - 1;
  }
  const a = rankPct(r1), b = rankPct(r2);
  const out = {};
  for (const code of CODES) {
    if (a[code] != null && b[code] != null) out[code] = (a[code] + b[code]) / 2;
  }
  return out;
}

function shortDate(s) {
  return s ? s.slice(5).replace('-', '/') : '';
}

function renderTrend(history, windowLabel = currentWindow, days = 10) {
  const [w1, w2] = windowPair(windowLabel);
  const end = history.dates.length - 1;
  const start = Math.max(w2, end - days + 1);
  const idxs = [];
  for (let i = start; i <= end; i++) idxs.push(i);
  if (idxs.length < 2) {
    $('trendRange').textContent = '数据不足';
    return;
  }
  const seriesByDate = idxs.map(i => scoreAt(history, i, w1, w2));
  const dates = idxs.map(i => history.dates[i]);
  const lastScores = seriesByDate[seriesByDate.length - 1] || {};
  const codes = CODES.filter(c => lastScores[c] != null)
    .sort((a, b) => lastScores[b] - lastScores[a]);

  const palette = ['#8fa08e', '#8fa3b5', '#bf8f7d', '#c9b79c', '#a99aa6', '#9aab9a', '#b0a6a0', '#8d9d9a', '#c2a68f'];
  $('trendRange').textContent = `${windowLabel} · ${shortDate(dates[0])}—${shortDate(dates[dates.length - 1])} · ${idxs.length}个交易日`;

  $('trendGrid').innerHTML = codes.map((code, i) => {
    const vals = seriesByDate.map(s => s[code]).filter(v => v != null);
    const first = vals[0], last = vals[vals.length - 1];
    const delta = last - first;
    const color = palette[i % palette.length];
    const w = 100, h = 30, pad = 3;
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const span = (hi - lo) || 1;
    const pts = vals.map((v, k) => {
      const x = pad + k * (w - 2 * pad) / Math.max(1, vals.length - 1);
      const y = h - pad - (v - lo) / span * (h - 2 * pad);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const dirClass = delta > 0.0001 ? 'up' : (delta < -0.0001 ? 'down' : '');
    return `
      <div class="trend-card">
        <div class="trend-top">
          <span class="name">${NAMES[code]}</span>
          <span class="score">${last.toFixed(3)}</span>
        </div>
        <div class="trend-meta">
          <span class="${dirClass}">${delta >= 0 ? '+' : ''}${delta.toFixed(3)}</span>
          <span>${shortDate(dates[0])} → ${shortDate(dates[dates.length - 1])}</span>
        </div>
        <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="${NAMES[code]}评分走势">
          <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></polyline>
          <circle cx="${pts.split(' ').pop().split(',')[0]}" cy="${pts.split(' ').pop().split(',')[1]}" r="1.8" fill="${color}"></circle>
        </svg>
      </div>
    `;
  }).join('');
}

async function loadTrend(windowLabel = currentWindow) {
  try {
    const h = await getJson('data/history.json?t=' + Date.now());
    historyCache = h;
    renderTrend(h, windowLabel);
  } catch (err) {
    console.error(err);
    $('trendRange').textContent = '历史数据不可用';
  }
}

async function load() {
  try {
    const url = API_BASE ? `${API_BASE}/api/ranking` : SEED;
    const data = await getJson(url);
    if (data.error) throw new Error(data.error);
    currentWindow = data.window || '20+40';
    render(data, false);
    if (historyCache) renderTrend(historyCache, currentWindow);
    else await loadTrend(currentWindow);
  } catch (err) {
    console.error(err);
    try {
      const data = await getJson(SEED);
      currentWindow = data.window || '20+40';
      render(data, true);
      if (historyCache) renderTrend(historyCache, currentWindow);
      else await loadTrend(currentWindow);
    } catch (e) {
      $('updated').textContent = '加载失败：' + err.message;
      $('dot').className = 'dot off';
    }
  }
}

// ---------- 本页更新：腾讯行情 script 注入，无 CORS ----------
function quoteIso(raw) {
  if (!raw || !/^\d{14}$/.test(raw)) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T${raw.slice(8, 10)}:${raw.slice(10, 12)}:${raw.slice(12, 14)}+08:00`;
}

function shanghaiNow() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const date = d.toISOString().slice(0, 10);
  const time = d.toISOString().slice(11, 19);
  return { date, iso: `${date}T${time}+08:00` };
}

function loadTencentQuotes() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://qt.gtimg.cn/q=' + CODES.join(',') + '&_=' + Date.now();
    script.async = true;
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      script.remove();
      fn(val);
    };
    script.onload = () => {
      const quotes = {};
      for (const code of CODES) {
        const raw = window['v_' + code];
        if (typeof raw !== 'string') continue;
        const p = raw.split('~');
        const price = parseFloat(p[3]);
        const prev = parseFloat(p[4]);
        if (Number.isFinite(price) && price > 0) {
          quotes[code] = {
            price,
            change_pct: Number.isFinite(prev) && prev > 0 ? (price / prev - 1) * 100 : null,
            time: quoteIso(p[30]),
          };
        }
      }
      if (Object.keys(quotes).length >= 7) finish(resolve, quotes);
      else finish(reject, new Error('腾讯行情返回不完整'));
    };
    script.onerror = () => finish(reject, new Error('腾讯行情加载失败'));
    document.head.appendChild(script);
    setTimeout(() => finish(reject, new Error('腾讯行情超时')), 10000);
  });
}

function appendHistory(history, quotes, date) {
  const h = JSON.parse(JSON.stringify(history));
  for (const code of CODES) if (!h.prices[code]) h.prices[code] = [];
  const last = h.dates[h.dates.length - 1];
  if (last === date) {
    for (const code of CODES) {
      if (quotes[code]) h.prices[code][h.prices[code].length - 1] = quotes[code].price;
    }
  } else if (date > last) {
    h.dates.push(date);
    for (const code of CODES) {
      const arr = h.prices[code];
      arr.push(quotes[code] ? quotes[code].price : arr[arr.length - 1]);
    }
  }
  return h;
}

async function refreshLocal() {
  const btn = $('refreshBtn');
  const note = $('localNote');
  btn.disabled = true;
  btn.textContent = '更新中…';
  note.textContent = '';
  try {
    if (!historyCache) historyCache = await getJson('data/history.json?t=' + Date.now());
    const quotes = await loadTencentQuotes();
    const times = Object.values(quotes).map(q => q.time).filter(Boolean).sort();
    const date = times.length ? times[times.length - 1].slice(0, 10) : shanghaiNow().date;
    const next = appendHistory(historyCache, quotes, date);
    const data = computeLatest(next, quotes);
    historyCache = next;
    currentWindow = data.window;
    renderTrend(next, currentWindow);
    render(data, false);
    note.textContent = '已更新当前页面（未写入仓库）；要持久化请点右侧 GitHub Action。';
  } catch (err) {
    console.error(err);
    note.textContent = '更新失败：' + err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = '更新行情（本页）';
  }
}

$('refreshBtn').addEventListener('click', refreshLocal);
load();
setInterval(load, 60_000);
