"""Full-body fighter photos for the UFC board.

UFC.com has a full-body cutout of every fighter on their athlete page, but the
page can't be read from the board itself (no CORS), and the image path has a date
and a token in it, so it can't be guessed. This runs on GitHub (see
.github/workflows/ufc-photos.yml): it reads the next UFC cards from ESPN, looks
each fighter up on UFC.com, and writes data/ufc/photos.json, keyed by ESPN's
athlete id, which the board reads from its own site. A fighter it can't find is
tried again after a few days; the board falls back to ESPN's own cutouts.

Standard library only. Usage: python3 ufc/photos.py
"""
import json, os, re, sys, time, unicodedata, urllib.request
from datetime import datetime, timedelta, timezone

OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'ufc', 'photos.json')
SB = 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard'
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0 Safari/537.36')
KEEP_DAYS = 45      # look a found photo up again after this long (UFC.com swaps them after fights)
RETRY_DAYS = 3      # and a missing one after this long
LOOKUPS = 60        # at most this many UFC.com pages a run


def get(url, accept='application/json'):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': accept})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read().decode('utf-8', 'replace')


def slug(name):
    s = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"['.’]", '', s)
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def fighters():
    """ESPN id -> name, for the current card and the next ones on the calendar."""
    out, seen_dates = {}, set()
    first = json.loads(get(SB))
    pages = [first]
    now = datetime.now(timezone.utc)
    cal = ((first.get('leagues') or [{}])[0].get('calendar') or [])
    for c in cal:
        try:
            start = datetime.fromisoformat(str(c.get('startDate', '')).replace('Z', '+00:00'))
        except ValueError:
            continue
        if now - timedelta(days=1) <= start <= now + timedelta(days=22):
            d = (start - timedelta(hours=5)).strftime('%Y%m%d')     # ESPN dates are US Eastern
            if d not in seen_dates:
                seen_dates.add(d)
                try:
                    pages.append(json.loads(get(SB + '?dates=' + d)))
                except Exception as e:  # noqa: BLE001
                    print('skip', d, e)
    for p in pages:
        for ev in p.get('events') or []:
            for comp in ev.get('competitions') or []:
                for k in comp.get('competitors') or []:
                    a = k.get('athlete') or {}
                    aid = str(k.get('id') or a.get('id') or '')
                    nm = a.get('displayName') or a.get('fullName') or ''
                    if aid and nm:
                        out[aid] = nm
    return out


IMG = re.compile(r'''((?:https?:)?//[^"'\s>]*?athlete_bio_full_body[^"'\s>]+|/[^"'\s>]*?athlete_bio_full_body[^"'\s>]+)''')


def lookup(name):
    last = slug(name).split('-')[-1]
    base = slug(name)
    for s in (base, base + '-0', base + '-1'):
        url = 'https://www.ufc.com/athlete/' + s
        try:
            html = get(url, 'text/html')
        except Exception:  # noqa: BLE001
            time.sleep(1)
            continue
        time.sleep(1)
        if last and last not in slug(html[:20000] + html[-20000:]):
            continue                                  # somebody else's page
        m = IMG.search(html)
        if not m:
            continue
        src = m.group(1).replace('&amp;', '&')
        if src.startswith('//'):
            src = 'https:' + src
        elif src.startswith('/'):
            src = 'https://www.ufc.com' + src
        return {'full': src, 'page': url}
    return None


def main():
    try:
        with open(OUT) as f:
            db = json.load(f)
    except (OSError, ValueError):
        db = {}
    db.setdefault('fighters', {})
    before = json.dumps(db['fighters'], sort_keys=True)
    now = datetime.now(timezone.utc)
    want = fighters()
    print(len(want), 'fighters on the coming cards')
    done = 0
    for aid, name in sorted(want.items(), key=lambda x: x[1]):
        cur = db['fighters'].get(aid) or {}
        at = cur.get('at')
        age = (now - datetime.fromisoformat(at)).days if at else 10 ** 6
        if cur.get('full') and age < KEEP_DAYS:
            continue
        if not cur.get('full') and age < RETRY_DAYS:
            continue
        if done >= LOOKUPS:
            break
        done += 1
        hit = lookup(name)
        rec = {'name': name, 'at': now.isoformat(timespec='seconds')}
        if hit:
            rec.update(hit)
        elif cur.get('full'):
            rec.update({'full': cur['full'], 'page': cur.get('page', '')})   # keep the old one
        db['fighters'][aid] = rec
        print(('found ' if hit else 'none  ') + name)
    if json.dumps(db['fighters'], sort_keys=True) == before:
        print('nothing new')
        return 0
    db['updated'] = now.isoformat(timespec='seconds')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(db, f, indent=1, sort_keys=True)
        f.write('\n')
    print('looked up', done)


if __name__ == '__main__':
    sys.exit(main())
