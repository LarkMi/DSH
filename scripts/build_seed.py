import os, sys, json
import pandas as pd
import numpy as np

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(BASE), 'ETF_单标的_多窗口相对_20261209', 'data', '日线_最新.csv')
DATA = os.path.join(BASE, 'data')
os.makedirs(DATA, exist_ok=True)

names = ['牧原股份', '天邦食品', '巨星农牧', '新五丰', '神农集团', '东瑞股份', '正邦科技', '新希望', '唐人神']
codes = {
    '牧原股份': 'sz002714', '天邦食品': 'sz002124', '巨星农牧': 'sh603477',
    '新五丰': 'sh600975', '神农集团': 'sh605296', '东瑞股份': 'sz001201',
    '正邦科技': 'sz002157', '新希望': 'sz000876', '唐人神': 'sz002567',
}
close = pd.read_csv(SRC, index_col=0, parse_dates=True)[names].loc['2026-03-01':]
close = close.tail(100)

# 20/40日收益（相对牧原的比值再取变化率 = 自身收益，基准约掉）
rel = close.div(close['牧原股份'], axis=0)
C20 = rel.pct_change(20)
C40 = rel.pct_change(40)

score = (C20.rank(axis=1, pct=True) + C40.rank(axis=1, pct=True)) / 2
ma20 = close.rolling(20).mean()
d = close.index[-1]
ranking = []
for n in names:
    ranking.append({
        'code': codes[n],
        'name': n,
        'price': round(float(close.loc[d, n]), 2),
        'change_pct': round(float(close.loc[d, n] / close.iloc[-2][n] - 1) * 100, 2),
        'r20': round(float(C20.loc[d, n]) * 100, 2),
        'r40': round(float(C40.loc[d, n]) * 100, 2),
        'score': round(float(score.loc[d, n]), 3),
        'above_ma20': bool(close.loc[d, n] > ma20.loc[d, n]),
    })
ranking.sort(key=lambda x: x['score'], reverse=True)
for i, r in enumerate(ranking, 1):
    r['rank'] = i

latest = {
    'updated_at': d.strftime('%Y-%m-%dT15:00:00+08:00'),
    'source': 'seed（2026-12-10收盘）',
    'breadth': round(float((close.loc[d] > ma20.loc[d]).mean()) * 100, 1),
    'top': ranking[0]['name'],
    'ranking': ranking,
}
with open(os.path.join(DATA, 'latest.json'), 'w', encoding='utf-8') as f:
    json.dump(latest, f, ensure_ascii=False, indent=2)

history = {
    'dates': [x.strftime('%Y-%m-%d') for x in close.index],
    'prices': {codes[n]: [round(float(x), 2) for x in close[n].tolist()] for n in names},
}
with open(os.path.join(DATA, 'history.json'), 'w', encoding='utf-8') as f:
    json.dump(history, f, ensure_ascii=False)
print('latest', latest['updated_at'], 'top', latest['top'], 'breadth', latest['breadth'])
print('history', len(history['dates']), history['dates'][0], history['dates'][-1])


