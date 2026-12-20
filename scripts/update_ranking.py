import json, re, sys, urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
HISTORY = DATA / 'history.json'
LATEST = DATA / 'latest.json'

NAMES = {
    'sz002714': '牧原股份', 'sz002124': '天邦食品', 'sh603477': '巨星农牧',
    'sh600975': '新五丰', 'sh605296': '神农集团', 'sz001201': '东瑞股份',
    'sz002157': '正邦科技', 'sz000876': '新希望', 'sz002567': '唐人神',
}
CODES = list(NAMES)
M = 'sz002714'


def quote_time_iso(raw):
    if raw and re.fullmatch(r'\d{14}', raw):
        return '%s-%s-%sT%s:%s:%s+08:00' % (raw[:4], raw[4:6], raw[6:8], raw[8:10], raw[10:12], raw[12:14])
    return None


def _parse_tencent(raw):
    quotes = {}
    for code, body in re.findall(r'v_(\w+)="([^"]*)"', raw):
        p = body.split('~')
        if len(p) < 5:
            continue
        try:
            price = float(p[3]); prev = float(p[4])
        except ValueError:
            continue
        if price > 0:
            quotes[code] = {
                'price': price,
                'prev': prev if prev > 0 else None,
                'change_pct': (price / prev - 1) * 100 if prev > 0 else None,
                'time': quote_time_iso(p[30]) if len(p) > 30 else None,
            }
    return quotes


def _parse_sina(raw):
    quotes = {}
    for code, body in re.findall(r'hq_str_(\w+)="([^"]*)"', raw):
        p = body.split(',')
        if len(p) < 4:
            continue
        try:
            price = float(p[3]); prev = float(p[2])
        except ValueError:
            continue
        if price > 0:
            t = None
            if len(p) > 31 and p[30] and p[31]:
                t = '%sT%s+08:00' % (p[30], p[31])
            quotes[code] = {
                'price': price,
                'prev': prev if prev > 0 else None,
                'change_pct': (price / prev - 1) * 100 if prev > 0 else None,
                'time': t,
            }
    return quotes


def fetch_quotes():
    headers = {
        'Referer': 'https://finance.qq.com/',
        'User-Agent': 'Mozilla/5.0',
    }
    try:
        url = 'https://qt.gtimg.cn/q=' + ','.join(CODES)
        req = urllib.request.Request(url, headers=headers)
        raw = urllib.request.urlopen(req, timeout=20).read().decode('utf-8', 'ignore')
        quotes = _parse_tencent(raw)
        if len(quotes) >= 7:
            return quotes
    except Exception as e:
        print('tencent failed:', e, file=sys.stderr)

    # fallback: Sina
    url = 'https://hq.sinajs.cn/list=' + ','.join(CODES)
    req = urllib.request.Request(url, headers={
        'Referer': 'https://finance.sina.com.cn',
        'User-Agent': 'Mozilla/5.0',
    })
    raw = urllib.request.urlopen(req, timeout=20).read().decode('utf-8', 'ignore')
    quotes = _parse_sina(raw)
    if len(quotes) < 7:
        raise RuntimeError('行情抓取失败：腾讯/新浪都只拿到 %d 只' % len(quotes))
    return quotes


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


def main():
    tz = timezone(timedelta(hours=8))
    now = datetime.now(tz)
    quotes = fetch_quotes()
    times = [q['time'] for q in quotes.values() if q.get('time')]
    # 以行情自身日期为准，周末/收盘后运行不会误加非交易日
    today = max(times)[:10] if times else now.strftime('%Y-%m-%d')

    history = json.loads(HISTORY.read_text(encoding='utf-8'))

    last = history['dates'][-1] if history['dates'] else None
    if last == today:
        for c in CODES:
            if c in quotes:
                history['prices'][c][-1] = quotes[c]['price']
    else:
        history['dates'].append(today)
        for c in CODES:
            arr = history['prices'].setdefault(c, [])
            arr.append(quotes[c]['price'] if c in quotes else arr[-1])

    if len(history['dates']) > 180:
        history['dates'] = history['dates'][-180:]
        for c in CODES:
            history['prices'][c] = history['prices'][c][-180:]

    m = history['prices'][M]
    r20, r40, above = {}, {}, {}
    for c in CODES:
        s = history['prices'][c]
        rel = [s[k] / m[k] if m[k] else None for k in range(len(s))]
        r20[c] = rel[-1] / rel[-21] - 1 if len(rel) > 21 and rel[-21] else None
        r40[c] = rel[-1] / rel[-41] - 1 if len(rel) > 41 and rel[-41] else None
        above[c] = s[-1] > sum(s[-20:]) / min(20, len(s))

    a, b = rank_pct(r20), rank_pct(r40)
    rows = []
    for c in CODES:
        q = quotes.get(c, {})
        rows.append({
            'code': c,
            'name': NAMES[c],
            'price': round(q.get('price', history['prices'][c][-1]), 2),
            'change_pct': round(q['change_pct'], 2) if q.get('change_pct') is not None else None,
            'r20': round(r20[c] * 100, 2) if r20[c] is not None else None,
            'r40': round(r40[c] * 100, 2) if r40[c] is not None else None,
            'score': round((a[c] + b[c]) / 2, 3),
            'above_ma20': bool(above[c]),
        })
    rows.sort(key=lambda x: x['score'], reverse=True)
    for i, r in enumerate(rows, 1):
        r['rank'] = i

    latest = {
        'updated_at': now.strftime('%Y-%m-%dT%H:%M:%S+08:00'),
        'price_time': max(times) if times else None,
        'source': '腾讯行情 · GitHub Actions 手动更新',
        'breadth': round(sum(1 for r in rows if r['above_ma20']) / len(rows) * 100, 1),
        'top': rows[0]['name'],
        'ranking': rows,
    }

    HISTORY.write_text(json.dumps(history, ensure_ascii=False), encoding='utf-8')
    LATEST.write_text(json.dumps(latest, ensure_ascii=False, indent=2), encoding='utf-8')
    print('updated', latest['updated_at'], 'top', latest['top'], 'breadth', latest['breadth'])


if __name__ == '__main__':
    main()
