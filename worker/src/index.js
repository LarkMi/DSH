const NAMES = {
  sz002714: '牧原股份',
  sz002124: '天邦食品',
  sh603477: '巨星农牧',
  sh600975: '新五丰',
  sh605296: '神农集团',
  sz001201: '东瑞股份',
  sz002157: '正邦科技',
  sz000876: '新希望',
  sz002567: '唐人神',
};
const CODES = Object.keys(NAMES);
const M = 'sz002714';
const HISTORY_KEY = 'history';
const LATEST_KEY = 'latest';

function shanghai() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const date = d.toISOString().slice(0, 10);
  const hh = d.getUTCHours();
  const mm = d.getUTCMinutes();
  const wd = d.getUTCDay();
  return { date, hh, mm, wd, minute: hh * 60 + mm };
}

function isTradingTime() {
  const t = shanghai();
  if (t.wd === 0 || t.wd === 6) return false;
  return (t.minute >= 9 * 60 + 25 && t.minute <= 11 * 60 + 35) ||
         (t.minute >= 12 * 60 + 55 && t.minute <= 15 * 60 + 5);
}

function percentileRanks(values) {
  const arr = Object.entries(values).filter(([, v]) => v !== null && Number.isFinite(v));
  arr.sort((a, b) => a[1] - b[1]);
  const n = arr.length;
  const out = {};
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && arr[j + 1][1] === arr[i][1]) j++;
    const rank = ((i + 1) + (j + 1)) / 2 / n;
    for (let k = i; k <= j; k++) out[arr[k][0]] = rank;
    i = j + 1;
  }
  return out;
}

function pct(series, n) {
  if (!series || series.length <= n) return null;
  const last = series[series.length - 1];
  const prev = series[series.length - 1 - n];
  if (!prev) return null;
  return last / prev - 1;
}

async function fetchQuotes() {
  const url = 'https://qt.gtimg.cn/q=' + CODES.join(',');
  const res = await fetch(url, {
    headers: {
      'Referer': 'https://finance.qq.com/',
      'User-Agent': 'Mozilla/5.0',
    },
  });
  if (!res.ok) throw new Error('quote http ' + res.status);
  const text = await res.text();
  const quotes = {};
  for (const m of text.matchAll(/v_(\w+)="([^"]*)"/g)) {
    const code = m[1];
    const parts = m[2].split('~');
    const price = parseFloat(parts[3]);
    const prev = parseFloat(parts[4]);
    if (Number.isFinite(price) && price > 0) {
      quotes[code] = {
        price,
        prev: Number.isFinite(prev) ? prev : null,
        change_pct: Number.isFinite(prev) && prev > 0 ? (price / prev - 1) * 100 : null,
        time: /^\d{14}$/.test(parts[30] || '') ? `${parts[30].slice(0,4)}-${parts[30].slice(4,6)}-${parts[30].slice(6,8)}T${parts[30].slice(8,10)}:${parts[30].slice(10,12)}:${parts[30].slice(12,14)}+08:00` : null,
      };
    }
  }
  if (!Object.keys(quotes).length) throw new Error('no quotes parsed');
  return quotes;
}

async function loadHistory(env) {
  const raw = await env.SCORE_KV.get(HISTORY_KEY);
  if (!raw) return null;
  return JSON.parse(raw);
}

function appendHistory(history, quotes, date) {
  const h = history || { dates: [], prices: {} };
  for (const code of CODES) {
    if (!h.prices[code]) h.prices[code] = [];
  }
  const lastDate = h.dates[h.dates.length - 1];
  if (lastDate === date) {
    for (const code of CODES) {
      const arr = h.prices[code];
      if (quotes[code]) arr[arr.length - 1] = quotes[code].price;
    }
  } else {
    h.dates.push(date);
    for (const code of CODES) {
      const arr = h.prices[code];
      const prev = arr.length ? arr[arr.length - 1] : 0;
      arr.push(quotes[code] ? quotes[code].price : prev);
    }
  }
  if (h.dates.length > 180) {
    h.dates = h.dates.slice(-180);
    for (const code of CODES) h.prices[code] = h.prices[code].slice(-180);
  }
  return h;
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
  return [pct(ew, 20), pct(ew, 60)];
}

function computeRanking(history, quotes) {
  const mSeries = history.prices[M] || [];
  const [ew20, ew60] = equalWeightMomentum(history);
  let w1, w2;
  if (ew60 != null && ew60 > 0) { w1 = ew20 != null && ew20 > 0 ? 20 : 40; w2 = w1 === 20 ? 40 : 60; }
  else { w1 = 60; w2 = 120; }
  const r1 = {}, r2 = {}, ma20ok = {};
  for (const code of CODES) {
    const series = history.prices[code] || [];
    const rel = series.map((p, k) => (mSeries[k] ? p / mSeries[k] : null));
    r1[code] = pct(rel, w1);
    r2[code] = pct(rel, w2);
    const last = series[series.length - 1];
    const ma = series.slice(-20).reduce((a, b) => a + b, 0) / Math.min(20, series.length);
    ma20ok[code] = last > ma;
  }
  const rank1 = percentileRanks(r1);
  const rank2 = percentileRanks(r2);
  const rows = [];
  for (const code of CODES) {
    const s = (rank1[code] + rank2[code]) / 2;
    const q = quotes[code] || {};
    rows.push({
      code,
      name: NAMES[code],
      price: q.price ?? null,
      change_pct: q.change_pct != null ? +q.change_pct.toFixed(2) : null,
      r1: r1[code] != null ? +(r1[code] * 100).toFixed(2) : null,
      r2: r2[code] != null ? +(r2[code] * 100).toFixed(2) : null,
      score: +s.toFixed(3),
      above_ma20: !!ma20ok[code],
    });
  }
  rows.sort((a, b) => b.score - a.score);
  rows.forEach((r, i) => { r.rank = i + 1; });
  const breadth = rows.filter(r => r.above_ma20).length / rows.length * 100;
  const defense = breadth < 30;
  const t = shanghai();
  const times = Object.values(quotes).map(q => q.time).filter(Boolean).sort();
  const rule = (ew60 != null && ew60 > 0)
    ? (ew20 != null && ew20 > 0 ? 'EW60>0且EW20>0 → 20+40' : 'EW60>0但EW20≤0 → 40+60')
    : 'EW60≤0 → 60+120';
  return {
    updated_at: `${t.date}T${String(t.hh).padStart(2, '0')}:${String(t.mm).padStart(2, '0')}:00+08:00`,
    price_time: times.length ? times[times.length - 1] : null,
    source: '腾讯行情 · 15分钟',
    algorithm: '三阶段',
    window: `${w1}+${w2}`,
    w1, w2,
    stage_rule: rule,
    ew20_pct: ew20 != null ? +(ew20 * 100).toFixed(2) : null,
    ew60_pct: ew60 != null ? +(ew60 * 100).toFixed(2) : null,
    threshold: 30,
    confirm: 2,
    breadth: +breadth.toFixed(1),
    defense,
    target: defense ? '空仓' : rows[0]?.name || null,
    target_code: defense ? null : rows[0]?.code || null,
    top: rows[0]?.name || null,
    ranking: rows,
  };
}

async function refresh(env, force = false) {
  const t = shanghai();
  if (!force && !isTradingTime()) return null;
  const quotes = await fetchQuotes();
  const history = await loadHistory(env);
  if (!history) throw new Error('KV history 未初始化，请先上传 data/history.json');
  const next = appendHistory(history, quotes, t.date);
  const latest = computeRanking(next, quotes);
  await env.SCORE_KV.put(HISTORY_KEY, JSON.stringify(next));
  await env.SCORE_KV.put(LATEST_KEY, JSON.stringify(latest));
  return latest;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refresh(env).catch(err => console.error('scheduled failed', err)));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, time: new Date().toISOString() }), {
        headers: { 'Content-Type': 'application/json', ...CORS },
      });
    }
    if (url.pathname === '/api/ranking') {
      try {
        const cached = await env.SCORE_KV.get(LATEST_KEY);
        if (cached) {
          return new Response(cached, { headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
        }
        const latest = await refresh(env, true);
        return new Response(JSON.stringify(latest), {
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: String(err) }), {
          status: 500,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
        });
      }
    }
    return new Response('pig score api', { headers: CORS });
  },
};

