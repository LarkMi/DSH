import json, sys
from pathlib import Path
from datetime import datetime, timezone, timedelta
import pandas as pd
from three_stage import compute_latest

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
hist = {'dates': [], 'prices': {codes[n]: [] for n in names}}
for ts, row in close.tail(180).iterrows():
    hist['dates'].append(ts.strftime('%Y-%m-%d'))
    for n in names:
        hist['prices'][codes[n]].append(round(float(row[n]), 2))

d = close.index[-1]
quotes = {}
for n in names:
    quotes[codes[n]] = {
        'price': round(float(close.loc[d, n]), 2),
        'change_pct': round(float(close.loc[d, n] / close.iloc[-2][n] - 1) * 100, 2),
    }
now = datetime.now(timezone(timedelta(hours=8)))
latest = compute_latest(
    hist, quotes,
    now.strftime('%Y-%m-%dT%H:%M:%S+08:00'),
    '新浪日线 · 同步至' + d.strftime('%Y-%m-%d'),
    d.strftime('%Y-%m-%dT16:15:00+08:00'),
)
(DATA / 'history.json').write_text(json.dumps(hist, ensure_ascii=False), encoding='utf-8')
(DATA / 'latest.json').write_text(json.dumps(latest, ensure_ascii=False, indent=2), encoding='utf-8')
print('synced to', hist['dates'][-1], 'rows', len(hist['dates']))
print('latest', latest['updated_at'], latest['window'], latest['target'], latest['breadth'],
      'ew20', latest['ew20_pct'], 'ew60', latest['ew60_pct'])
for r in latest['ranking']:
    print(r['rank'], r['name'], r['score'])
