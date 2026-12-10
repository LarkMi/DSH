// 部署 Worker 后，把这里改成你的 Worker 地址，例如：
// const API_BASE = 'https://pig-score-api.yourname.workers.dev';
const API_BASE = '';
const SEED = 'data/latest.json';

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

function render(data, offline = false) {
  const rows = data.ranking || [];
  $('updated').textContent = `${fmtTime(data.updated_at)}${offline ? ' · 离线种子' : ''}`;
  $('dot').className = 'dot' + (offline ? ' off' : '');
  $('source').textContent = data.source || '—';
  $('topName').textContent = data.top || rows[0]?.name || '—';
  const top = rows.find(r => r.name === data.top) || rows[0];
  $('topScore').textContent = top ? `评分 ${top.score.toFixed(3)} · 20日 ${pct(top.r20)}` : '—';
  $('breadth').textContent = data.breadth != null ? data.breadth.toFixed(1) + '%' : '—';
  $('mode').textContent = data.breadth < 30 ? '防御：切牧原' : '攻击：持有第1';
  $('count').textContent = `${rows.length} 只`;

  $('rows').innerHTML = rows.map(r => `
    <tr class="${r.rank === 1 ? 'top1' : ''}">
      <td class="num">${r.rank}</td>
      <td><span class="name">${r.name}</span></td>
      <td class="num">${r.price != null ? r.price.toFixed(2) : '—'}</td>
      <td class="num ${cls(r.change_pct)}">${pct(r.change_pct)}</td>
      <td class="num">${pct(r.r20)}</td>
      <td class="num">${pct(r.r40)}</td>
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

async function load() {
  try {
    const url = API_BASE ? `${API_BASE}/api/ranking` : SEED;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('http ' + res.status);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    render(data, false);
  } catch (err) {
    console.error(err);
    try {
      const res = await fetch(SEED, { cache: 'no-store' });
      render(await res.json(), true);
    } catch (e) {
      $('updated').textContent = '加载失败：' + err.message;
      $('dot').className = 'dot off';
    }
  }
}

load();
setInterval(load, 60_000);
