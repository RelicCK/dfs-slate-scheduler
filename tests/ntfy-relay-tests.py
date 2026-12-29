# Lock alert relay decision checks.   python3 tests/ntfy-relay-tests.py
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts'))
from ntfy_relay import decide
P = F = 0
def t(name, cond):
    global P, F
    if cond: P += 1; print('  ok  ', name)
    else: F += 1; print('  FAIL', name)
now = 1_800_000_000
lock = (now + 3600) * 1000
A = lambda **k: dict({'lock': lock, 'seq': 'lk-%d' % (lock // 1000), 'sig': 'a', 'title': 'First Lock at 7:00 PM ET', 'body': 'x', 'at': now + 1800}, **k)
plan = {'topic': 'slates-abc', 'alerts': [A()]}
acts, sent = decide(plan, {}, now)
t('new alert is published, scheduled', len(acts) == 1 and acts[0][0] == 'publish' and acts[0][5] == now + 1800)
acts2, _ = decide(plan, {'sent': sent}, now + 10)
t('same alert again: nothing sent', acts2 == [])
acts3, sent3 = decide({'topic': 'slates-abc', 'alerts': [A(sig='b', at=now + 2400)]}, {'sent': sent}, now + 10)
t('changed alert is re-published under the same seq (moves it)', len(acts3) == 1 and acts3[0][2] == 'lk-%d' % (lock // 1000) and acts3[0][5] == now + 2400)
acts4, sent4 = decide({'topic': 'slates-abc', 'alerts': [A(sig='cancel', cancel=True)]}, {'sent': sent3}, now + 20)
t('all done: alert cancelled', len(acts4) == 1 and acts4[0][0] == 'delete')
acts5, _ = decide({'topic': 'slates-abc', 'alerts': [A(sig='cancel', cancel=True)]}, {'sent': sent4}, now + 30)
t('cancel only once', acts5 == [])
acts6, _ = decide({'topic': 'slates-abc', 'alerts': [A(sig='c')]}, {'sent': sent4}, now + 30)
t('unchecked again after cancel: published again', len(acts6) == 1 and acts6[0][0] == 'publish')
acts7, _ = decide({'topic': 'slates-abc', 'alerts': [A(sig='z')]}, {'sent': sent}, now + 1900)
t('alert already went out: never a second one', acts7 == [])
acts8, _ = decide({'topic': 'slates-abc', 'alerts': [A(sig='z', at=0)]}, {}, now)
t('late alert goes out right away', acts8[0][5] is None)
far = (now + 5 * 86400) * 1000
acts9, _ = decide({'topic': 'slates-abc', 'alerts': [A(lock=far, seq='lk-1', at=now + 5 * 86400 - 600)]}, {}, now)
t('more than 3 days out waits for a later run', acts9 == [])
acts10, _ = decide({'topic': 'bad topic/../x', 'alerts': [A()]}, {}, now)
t('unsafe topic ignored', acts10 == [])
acts11, _ = decide({'topic': 'slates-abc', 'alerts': [A(lock=(now - 60) * 1000)]}, {}, now)
t('passed lock ignored', acts11 == [])
_, s12 = decide({'topic': 'slates-abc', 'alerts': []}, {'sent': {'slates-abc|lk-1': {'sig': 'a', 'lock': now - 2 * 86400}}}, now)
t('old records pruned', s12 == {})
up = lambda **k: A(**dict({'seq': 'up-%d' % (lock // 1000), 'sig': 'u', 'title': 'Not uploaded', 'at': now + 3000}, **k))
both, s13 = decide({'topic': 'slates-abc', 'alerts': [A(), up()]}, {}, now)
t('not-uploaded alert goes next to the lock alert', [a[2][:3] for a in both] == ['lk-', 'up-'])
one, s14 = decide({'topic': 'slates-abc', 'alerts': [A(sig='z'), up(sig='cancel', cancel=True)]}, {'sent': s13}, now + 2000)
t('lock alert out, then marked: only the not-uploaded one is cancelled', [(a[0], a[2][:3]) for a in one] == [('delete', 'up-')])
back, _ = decide({'topic': 'slates-abc', 'alerts': [up(sig='v', at=0)]}, {'sent': s14}, now + 3300)
t('new lineups after its time: goes out right away', len(back) == 1 and back[0][5] is None)
print(f'\n{P} passed, {F} failed'); sys.exit(1 if F else 0)
