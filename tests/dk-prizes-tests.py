# DraftKings prize table checks.   python3 tests/dk-prizes-tests.py
import gzip, json, os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts'))
import dk_prizes as D
P = F = 0
def t(name, cond):
    global P, F
    if cond: P += 1; print('  ok  ', name)
    else: F += 1; print('  FAIL', name)
tier = lambda a, b, v, kind='Cash': {'minPosition': a, 'maxPosition': b, 'tierPayoutDescriptions': {kind: str(v)}, 'payoutDescriptions': [{'value': v}]}
detail = {'contestStateDetail': 'Completed', 'entries': 100, 'totalPayouts': 60.0, 'payoutSummary': [tier(2, 5, 10.0), tier(1, 1, 20.0)]}
t('table: tiers in order with $ per place', D.table(detail) == {'p': [[1, 1, 20.0], [2, 5, 10.0]], 'n': 100, 't': 60.0})
t('not finished: left for later', D.table({**detail, 'contestStateDetail': 'InProgress'}) is None)
t('ticket prizes are marked', D.table({**detail, 'payoutSummary': [tier(1, 1, 20.0, 'Ticket')]})['x'] == 1)
led = {'slates': {
    'a': {'site': 'DK', 'date': '2026-12-01', 'contests': {'11': {'entries': ['1']}, '12': {'entries': [], 'extra': {}}, 'unknown': {'entries': ['2']}, '13': {'entries': ['3']}}},
    'b': {'site': 'FD', 'date': '2026-12-01', 'contests': {'14': {'entries': ['4']}}},
    'c': {'site': 'DK', 'date': '', 'contests': {'15': {'entries': ['5']}}}}}
t('only DraftKings contests you entered, by month', D.wanted(led) == {'2026-12': ['11', '13']})
with tempfile.TemporaryDirectory() as d:
    os.makedirs(d + '/ledger')
    with open(d + '/ledger/index.json.gz', 'wb') as f: f.write(gzip.compress(json.dumps(led).encode()))
    asked = []
    def fake(cid): asked.append(cid); return {'p': [[1, 1, 5]], 'n': 2, 't': 5} if cid == '11' else None
    D.fetch, D.time.sleep, sys.argv = fake, lambda s: None, ['x', '--local', d]
    r1 = D.main(); r2 = D.main()
    saved = json.load(open(d + '/prizes/dk-2026-12.json'))['contests']
    t('finished one saved, unfinished one asked again next run', (r1, r2) == (0, 0) and list(saved) == ['11'] and asked == ['11', '13', '13'])
    def down(cid): raise RuntimeError('403')
    D.fetch = down
    t('DraftKings refusing everything is a failure, saved tables stay', D.main() == 1 and list(json.load(open(d + '/prizes/dk-2026-12.json'))['contests']) == ['11'])
print(f'\n{P} passed, {F} failed'); sys.exit(1 if F else 0)
