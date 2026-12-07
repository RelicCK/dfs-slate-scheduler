import json, urllib.request, sys
UA = {'User-Agent': 'Mozilla/5.0 (dfs-slate-scheduler contest capture)', 'Accept': 'application/json,text/csv,*/*'}
out = {}
def get(url, n=600):
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30)
        b = r.read()
        return {'status': r.status, 'url': r.geturl(), 'type': r.headers.get('Content-Type'), 'len': len(b), 'head': b[:n].decode('utf-8', 'replace')}, b
    except Exception as e:
        return {'error': repr(e)[:300]}, b''
info, b = get('https://www.draftkings.com/lobby/getcontests?sport=NBA', 300)
out['lobby'] = info
ids = []
try:
    j = json.loads(b); cs = j.get('Contests') or []
    info['count'] = len(cs); info['keys'] = list(cs[0].keys()) if cs else []
    info['sample'] = cs[:2]
    ids = sorted(c['id'] for c in cs)
except Exception as e:
    info['parse'] = repr(e)
old = '195677826'
for name, url in [('detail_old', f'https://api.draftkings.com/contests/v1/contests/{old}?format=json'),
                  ('leader_old', f'https://api.draftkings.com/scores/v1/leaderboards/{old}?format=json&embed=leaderboard'),
                  ('export_old', f'https://www.draftkings.com/contest/exportfullstandingscsv/{old}'),
                  ('gamecenter_old', f'https://www.draftkings.com/contest/gamecenter/{old}')]:
    out[name] = get(url)[0]
json.dump(out, open(sys.argv[1], 'w'), indent=1)
