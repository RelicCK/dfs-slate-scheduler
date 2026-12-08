"""Save DraftKings' public contest lobby (no login) so the contest ledger can offer standings for contests you
didn't enter. DK drops contests from its lobby at lock, so this runs every 2 hours (.github/workflows/dk-lobby.yml)
and keeps every contest it has seen.

Output: <out>/dk/<YYYY-MM-DD>.json (Eastern date of the contest start), on the contest-data branch:
  {"updated": <ms>, "dg": {"<draftGroupId>": {"sport", "type" (Classic, Showdown Captain Mode, ...), "start" (ms),
     "c": {"<contestId>": [name, fee, size (max entries), entered so far, max per user, prize pool, guaranteed 0/1]}}}}
Kept: paid contests with 20+ spots that pay like a GPP (no Boosters, multipliers, double ups, 50/50s, satellites, qualifiers, H2H).
Files older than 30 days are removed.
"""
import json, os, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ET = ZoneInfo('America/New_York')
SPORTS = ['NFL', 'NBA', 'NHL', 'MLB', 'CFB', 'CBB', 'WNBA', 'GOLF', 'MMA', 'NAS', 'SOC', 'F1', 'TEN', 'LOL', 'CS', 'CFL']
UA = {'User-Agent': 'dfs-slate-scheduler contest capture (github.com/RelicCK/dfs-slate-scheduler)', 'Accept': 'application/json'}
SKIP = re.compile(r'booster|multiplier|\b\d+(\.\d+)?x\b|double[\s-]*up|50/50|fifty|triple up|quadruple|quintuple|satellite|qualifier|\bsat\b|head-to-head|\bh2h\b|winner take all|beginner', re.I)

def lobby(sport):
    req = urllib.request.Request('https://www.draftkings.com/lobby/getcontests?sport=' + sport, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())

def ms(sd):
    m = re.search(r'(\d{10,})', str(sd or ''))
    return int(m.group(1)) if m else None

def main(out):
    os.makedirs(os.path.join(out, 'dk'), exist_ok=True)
    days, now = {}, int(time.time() * 1000)
    for sport in SPORTS:
        try:
            j = lobby(sport)
        except Exception as e:
            print(sport, 'failed:', e); continue
        if str(j.get('SelectedSport') or '').upper() != sport:
            continue  # an unknown sport code answers with another sport
        n = 0
        for c in j.get('Contests') or []:
            name, fee, size = str(c.get('n') or ''), c.get('a') or 0, c.get('m') or 0
            if not fee or size < 20 or SKIP.search(name) or not c.get('dg'):
                continue
            t = ms(c.get('sd'))
            if not t:
                continue
            day = datetime.fromtimestamp(t / 1000, timezone.utc).astimezone(ET).strftime('%Y-%m-%d')
            g = days.setdefault(day, {}).setdefault(str(c['dg']), {'sport': sport, 'type': c.get('gameType') or '', 'start': t, 'c': {}})
            g['start'] = min(g['start'], t)
            guar = 1 if str((c.get('attr') or {}).get('IsGuaranteed', '')).lower() == 'true' else 0
            g['c'][str(c['id'])] = [name, fee, size, c.get('nt') or 0, c.get('mec') or 1, c.get('po') or 0, guar]
            n += 1
        print(sport, n, 'contests kept')
        time.sleep(1)
    for day, groups in days.items():
        path = os.path.join(out, 'dk', day + '.json')
        old = {}
        if os.path.exists(path):
            with open(path) as f:
                old = json.load(f).get('dg', {})
        for dg, g in groups.items():
            o = old.get(dg)
            if o:  # keep contests seen earlier (they leave the lobby at lock); newer counts win
                o['c'].update(g['c']); o['start'] = min(o['start'], g['start']); o['type'] = g['type'] or o.get('type', '')
            else:
                old[dg] = g
        with open(path, 'w') as f:
            json.dump({'updated': now, 'dg': old}, f, separators=(',', ':'))
    cutoff = (datetime.now(ET) - timedelta(days=30)).strftime('%Y-%m-%d')
    for name in os.listdir(os.path.join(out, 'dk')):
        if name.endswith('.json') and name[:10] < cutoff:
            os.remove(os.path.join(out, 'dk', name))

if __name__ == '__main__':
    main(sys.argv[1])
