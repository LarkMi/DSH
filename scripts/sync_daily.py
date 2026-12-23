import json, sys
from pathlib import Path
from datetime import datetime, timezone, timedelta
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
daily_path = Path(sys.argv[1])
codes = {
    '牧原股份': 'sz002714', '天邦食品': 'sz002124', '巨星农牧': 'sh603477',
    '新五丰': 'sh600975', '神农集团': 'sh605296', '东瑞股份': 'sz001201',
    '正邦科技': 'sz002157', '新希望': 'sz000876', '唐人神': 'sz002567',
}
names = list(codes)
close = pd.read_csv(daily_path, index_col=0, parse_dates=True)[names].dropna()
hist = json.loads((DATA / 'history.json').read_text(encoding='utf-8'))
last = hist['dates'][-1]
for ts, row in close.iterrows():
    ds = ts.strftime('%Y-%m-%d')
    if ds <= last:
        continue
    hist['dates'].append(ds)
    for n in names:
        hist['prices'][codes[n]].append(round(float(row[n]), 2))

rel = close.div(close['牧原股份'], axis=0)
C20 = rel.pct_change(20); C40 = rel.pct_change(40)
score = (C20.rank(axis=1, pct=True) + C40.rank(axis=1, pct=True)) / 2
ma20 = close.rolling(20).mean()
d = close.index[-1]
rows = []
for n in names:
    rows.append({
        'code': codes[n], 'name': n, 'price': round(float(close.loc[d, n]), 2),
        'change_pct': round(float(close.loc[d, n] / close.iloc[-2][n] - 1) * 100, 2),
        'r20': round(float(C20.loc[d, n]) * 100, 2), 'r40': round(float(C40.loc[d, n]) * 100, 2),
        'score': round(float(score.loc[d, n]), 3), 'above_ma20': bool(close.loc[d, n] > ma20.loc[d, n]),
    })
rows.sort(key=lambda x: x['score'], reverse=True)
for i, r in enumerate(rows, 1):
    r['rank'] = i
now = datetime.now(timezone(timedelta(hours=8)))
latest = {
    'updated_at': now.strftime('%Y-%m-%dT%H:%M:%S+08:00'),
    'price_time': d.strftime('%Y-%m-%dT16:15:00+08:00'),
    'source': '新浪日线 · 同步至' + d.strftime('%Y-%m-%d'),
    'breadth': round(float((close.loc[d] > ma20.loc[d]).mean()) * 100, 1),
    'top': rows[0]['name'], 'ranking': rows,
}
(DATA / 'history.json').write_text(json.dumps(hist, ensure_ascii=False), encoding='utf-8')
(DATA / 'latest.json').write_text(json.dumps(latest, ensure_ascii=False, indent=2), encoding='utf-8')
print('appended to', hist['dates'][-1], 'rows', len(hist['dates']))
print('latest', latest['updated_at'], latest['price_time'], latest['breadth'], latest['top'])
for r in rows: print(r['rank'], r['name'], r['score'])
