"""三阶段趋势切换算法（2026-05起研究版）。

阶段选择：
- 等权指数60日涨幅 > 0 且 20日涨幅 > 0：20+40
- 等权指数60日涨幅 > 0 但 20日涨幅 <= 0：40+60
- 等权指数60日涨幅 <= 0：60+120
防御：市场宽度 < 30% 时空仓（不持有牧原）。
确认：连续2日目标不变才切换。
"""
CODES = ['sz002714', 'sz002124', 'sh603477', 'sh600975', 'sh605296', 'sz001201', 'sz002157', 'sz000876', 'sz002567']
NAMES = {
    'sz002714': '牧原股份', 'sz002124': '天邦食品', 'sh603477': '巨星农牧',
    'sh600975': '新五丰', 'sh605296': '神农集团', 'sz001201': '东瑞股份',
    'sz002157': '正邦科技', 'sz000876': '新希望', 'sz002567': '唐人神',
}
M = 'sz002714'
THRESHOLD = 30.0


def pct_change(series, n):
    if len(series) <= n or not series[-1 - n]:
        return None
    return series[-1] / series[-1 - n] - 1


def rank_pct(values):
    items = [(k, v) for k, v in values.items() if v is not None]
    items.sort(key=lambda x: x[1])
    n = len(items)
    out = {}
    i = 0
    while i < n:
        j = i
        while j + 1 < n and items[j + 1][1] == items[i][1]:
            j += 1
        r = ((i + 1) + (j + 1)) / 2 / n
        for k in range(i, j + 1):
            out[items[k][0]] = r
        i = j + 1
    return out


def equal_weight_momentum(history):
    """等权组合的20日、60日涨幅；每日再平衡，权重与历史起点无关。"""
    n = len(history['dates'])
    ew = [1.0]
    for k in range(1, n):
        rets = []
        for c in CODES:
            p = history['prices'][c]
            if p and k < len(p) and p[k - 1]:
                rets.append(p[k] / p[k - 1] - 1)
        ew.append(ew[-1] * (1 + (sum(rets) / len(rets) if rets else 0)))
    return pct_change(ew, 20), pct_change(ew, 60)


def select_stage(ew20, ew60):
    if ew60 is not None and ew60 > 0:
        return (20, 40) if ew20 is not None and ew20 > 0 else (40, 60)
    return (60, 120)


def compute_latest(history, quotes, updated_at, source, price_time):
    """quotes: code -> {price, change_pct}；history 已含最新交易日价格。"""
    ew20, ew60 = equal_weight_momentum(history)
    w1, w2 = select_stage(ew20, ew60)
    m = history['prices'][M]
    r1, r2, above = {}, {}, {}
    for c in CODES:
        s = history['prices'][c]
        rel = [s[k] / m[k] if m[k] else None for k in range(len(s))]
        r1[c] = pct_change(rel, w1)
        r2[c] = pct_change(rel, w2)
        ma = sum(s[-20:]) / min(20, len(s))
        above[c] = s[-1] > ma
    a, b = rank_pct(r1), rank_pct(r2)
    rows = []
    for c in CODES:
        q = quotes.get(c, {})
        rows.append({
            'code': c,
            'name': NAMES[c],
            'price': round(float(q.get('price', history['prices'][c][-1])), 2),
            'change_pct': round(q['change_pct'], 2) if q.get('change_pct') is not None else None,
            'r1': round(r1[c] * 100, 2) if r1[c] is not None else None,
            'r2': round(r2[c] * 100, 2) if r2[c] is not None else None,
            'score': round((a[c] + b[c]) / 2, 3),
            'above_ma20': bool(above[c]),
        })
    rows.sort(key=lambda x: x['score'], reverse=True)
    for i, r in enumerate(rows, 1):
        r['rank'] = i
    breadth = round(sum(1 for r in rows if r['above_ma20']) / len(rows) * 100, 1)
    defense = breadth < THRESHOLD
    rule = 'EW60>0且EW20>0 → 20+40' if (ew60 or 0) > 0 and (ew20 or 0) > 0 else (
        'EW60>0但EW20≤0 → 40+60' if (ew60 or 0) > 0 else 'EW60≤0 → 60+120')
    return {
        'updated_at': updated_at,
        'price_time': price_time,
        'source': source,
        'algorithm': '三阶段',
        'window': '%d+%d' % (w1, w2),
        'w1': w1,
        'w2': w2,
        'stage_rule': rule,
        'ew20_pct': round(ew20 * 100, 2) if ew20 is not None else None,
        'ew60_pct': round(ew60 * 100, 2) if ew60 is not None else None,
        'threshold': THRESHOLD,
        'confirm': 2,
        'breadth': breadth,
        'defense': bool(defense),
        'target': '空仓' if defense else rows[0]['name'],
        'target_code': None if defense else rows[0]['code'],
        'top': rows[0]['name'],
        'ranking': rows,
    }
