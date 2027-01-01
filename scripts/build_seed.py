import os, sys, json
import pandas as pd
from three_stage import compute_latest, CODES, NAMES

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(BASE), 'ETF_单标的_多窗口相对_20261209', 'data', '日线_最新.csv')
DATA = os.path.join(BASE, 'data')
os.makedirs(DATA, exist_ok=True)

name_by_code = {v: k for k, v in NAMES.items()}
names = [NAMES[c] for c in CODES]
close = pd.read_csv(SRC, index_col=0, parse_dates=True)[names].dropna().tail(180)
history = {
    'dates': [x.strftime('%Y-%m-%d') for x in close.index],
    'prices': {c: [round(float(x), 2) for x in close[NAMES[c]].tolist()] for c in CODES},
}
d = close.index[-1]
quotes = {}
for c in CODES:
    n = NAMES[c]
    quotes[c] = {
        'price': round(float(close.loc[d, n]), 2),
        'change_pct': round(float(close.loc[d, n] / close.iloc[-2][n] - 1) * 100, 2),
    }
latest = compute_latest(
    history, quotes,
    d.strftime('%Y-%m-%dT15:00:00+08:00'),
    'seed（' + d.strftime('%Y-%m-%d') + '收盘）',
    d.strftime('%Y-%m-%dT16:15:00+08:00'),
)
with open(os.path.join(DATA, 'history.json'), 'w', encoding='utf-8') as f:
    json.dump(history, f, ensure_ascii=False)
with open(os.path.join(DATA, 'latest.json'), 'w', encoding='utf-8') as f:
    json.dump(latest, f, ensure_ascii=False, indent=2)
print('latest', latest['updated_at'], 'window', latest['window'], 'target', latest['target'], 'breadth', latest['breadth'])
print('history', len(history['dates']), history['dates'][0], history['dates'][-1])
