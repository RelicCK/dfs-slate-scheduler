import json, urllib.request, sys
UA = {'User-Agent': 'dfs-slate-scheduler contest capture (github.com/RelicCK/dfs-slate-scheduler)', 'Accept': 'application/json'}
out = {}
for name, url in [('fixture_lists', 'https://api.fanduel.com/fixture-lists'), ('contests', 'https://api.fanduel.com/contests?fixture_list=1'),
                  ('lobby_page', 'https://www.fanduel.com/lobby'), ('upcoming', 'https://www.fanduel.com/upcoming')]:
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30); b = r.read()
        out[name] = {'status': r.status, 'url': r.geturl(), 'len': len(b), 'head': b[:400].decode('utf-8', 'replace')}
    except urllib.error.HTTPError as e:
        out[name] = {'status': e.code, 'body': e.read()[:300].decode('utf-8', 'replace')}
    except Exception as e:
        out[name] = {'error': repr(e)[:300]}
json.dump(out, open(sys.argv[1], 'w'), indent=1)
