#!/usr/bin/env python3
"""Lock alert relay: sends the Slate Locks page's alerts to ntfy.sh from GitHub Actions.

Since 2026-12-16 ntfy.sh refuses publishes that come from a web page on another site (HTTP 403, seen in the
browser as "Failed to fetch"), even with an access token. So the page no longer publishes itself. It writes the
alerts it wants into your private History repo (settings/lock-alerts.json, through the History token), and the
workflow .github/workflows/ntfy-relay.yml in that repo runs this script, which publishes from a server.

  settings/lock-alerts.json  {format, version, at, value: {topic, alerts: [...], test: {id, title, body}}}
     alert: {lock: ms, seq: "lk-<sec>", sig, title, body, at: sec (0 = now), cancel: bool}
  relay/ntfy-sent.json       what this script last did per "topic|seq" (the page reads it to show status)

Rules, same as the page always had: exactly one alert per lock time. An alert is re-published under the same
sequence ID when its text or time changes (ntfy.sh replaces the scheduled message), deleted when there's no
work left at that lock, and never touched again once its time has passed (it has already gone out).
ntfy.sh holds scheduled messages for at most 3 days; alerts further out wait for a later run (the workflow
also runs every 6 hours).

Environment: GITHUB_REPOSITORY, GH_TOKEN (the workflow's own token), NTFY_TOKEN (optional ntfy.sh account token),
NTFY_BASE (default https://ntfy.sh). Run with --dry-run to print what would be sent.
"""
import base64
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = 'https://api.github.com'
PLAN_PATH = 'settings/lock-alerts.json'
STATE_PATH = 'relay/ntfy-sent.json'
MAX_DELAY = 3 * 86400 - 30 * 60  # ntfy.sh holds scheduled messages for at most 3 days
SAFE = re.compile(r'^[A-Za-z0-9_-]{1,64}$')


def decide(plan, state, now):
    """Pure decision step (tested): -> (actions, new_sent). Each action is
    ('publish', topic, seq, title, body, at_or_None) or ('delete', topic, seq)."""
    sent = dict((state or {}).get('sent') or {})
    actions = []
    topic = (plan or {}).get('topic') or ''
    if not SAFE.match(topic):
        return actions, sent
    for a in (plan.get('alerts') or []):
        seq = str(a.get('seq') or '')
        if not SAFE.match(seq):
            continue
        lock = (a.get('lock') or 0) / 1000
        if lock <= now:
            continue  # lock passed
        key = topic + '|' + seq
        prev = sent.get(key)
        if prev and prev.get('sig') == a.get('sig'):
            continue  # nothing changed
        if prev and not prev.get('cancel') and prev.get('sendAt', 0) <= now:
            continue  # already went out: one alert per lock, never a second
        if a.get('cancel'):
            if not prev and lock - now > MAX_DELAY + 3600:
                continue  # nothing could be scheduled that far out
            actions.append(('delete', topic, seq))
            sent[key] = {'sig': a.get('sig'), 'cancel': True, 'sendAt': lock, 'lock': lock, 'did': now}
            continue
        at = int(a.get('at') or 0)
        if at - now > MAX_DELAY:
            continue  # too far out for ntfy.sh; a later run sends it
        when = at if at > now + 15 else None
        actions.append(('publish', topic, seq, str(a.get('title') or 'Lock alert')[:200], str(a.get('body') or ''), when))
        sent[key] = {'sig': a.get('sig'), 'sendAt': when or now, 'lock': lock, 'did': now}
    # forget locks that passed more than a day ago
    sent = {k: v for k, v in sent.items() if (v.get('lock') or v.get('sendAt') or 0) > now - 86400}
    return actions, sent


def gh(path, method='GET', body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + os.environ['GH_TOKEN'], 'Accept': 'application/vnd.github+json',
                                          'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dfs-ntfy-relay'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def read(repo, path):
    for i in range(4):
        try:
            j = gh(f'/repos/{repo}/contents/{path}')
            break
        except urllib.error.HTTPError as e:
            if e.code >= 500 and i < 3:
                time.sleep(3 * (i + 1))
                continue
            raise
    if not j:
        return None, None
    return json.loads(base64.b64decode(j.get('content') or '').decode() or 'null'), j.get('sha')


def ntfy(url, method='POST', data=None):
    headers = {'User-Agent': 'dfs-ntfy-relay'}
    if os.environ.get('NTFY_TOKEN'):
        headers['Authorization'] = 'Bearer ' + os.environ['NTFY_TOKEN']
    for i in range(4):
        try:
            req = urllib.request.Request(url, method=method, data=data, headers=headers)
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status
        except urllib.error.HTTPError as e:
            if e.code == 404 and url.endswith('/delete'):
                return 404  # already gone
            if e.code in (429, 500, 502, 503, 504) and i < 3:
                time.sleep(5 * (i + 1))
                continue
            raise RuntimeError(f'ntfy {e.code}')
        except (urllib.error.URLError, TimeoutError) as e:
            if i < 3:
                time.sleep(5 * (i + 1))
                continue
            raise RuntimeError(f'ntfy unreachable: {e}')


def main():
    dry = '--dry-run' in sys.argv
    repo = os.environ['GITHUB_REPOSITORY']
    base = os.environ.get('NTFY_BASE', 'https://ntfy.sh').rstrip('/')
    wrapped, _ = read(repo, PLAN_PATH)
    plan = (wrapped or {}).get('value') or {}
    state, sha = read(repo, STATE_PATH)
    state = state or {}
    now = time.time()
    actions, sent = decide(plan, state, now)
    errors, done = [], 0
    for act in actions:
        topic, seq = act[1], act[2]
        q = urllib.parse.quote(topic, safe='')
        try:
            if act[0] == 'delete':
                url = f'{base}/{q}/{seq}/delete'
                print('cancel', seq)
                if not dry:
                    ntfy(url, method='GET')
            else:
                _, _, _, title, body, at = act
                p = {'title': title, 'tags': 'lock', 'priority': '5'}  # urgent: time-sensitive on iPhone
                if at:
                    p['at'] = str(at)
                print('send', seq, title, 'at', at or 'now')
                if not dry:
                    ntfy(f'{base}/{q}/{seq}?{urllib.parse.urlencode(p)}', data=body.encode())
            done += 1
        except Exception as e:  # leave it out of "sent" so the next run tries again
            errors.append(f'{seq}: {e}')
            key = topic + '|' + seq
            if key in (state.get('sent') or {}):
                sent[key] = state['sent'][key]
            else:
                sent.pop(key, None)
    test = plan.get('test') or {}
    test_id = state.get('testId')
    if test.get('id') and test.get('id') != test_id and SAFE.match(plan.get('topic') or ''):
        print('test alert')
        try:
            if not dry:
                ntfy(f"{base}/{urllib.parse.quote(plan['topic'], safe='')}?{urllib.parse.urlencode({'title': str(test.get('title') or 'Slate alerts connected')[:200], 'tags': 'lock'})}",
                     data=str(test.get('body') or 'Test from your slate schedule page.').encode())
            test_id = test['id']
            done += 1
        except Exception as e:
            errors.append(f'test: {e}')
    new_state = {'format': 'ntfy-relay', 'version': 1, 'ranAt': int(now * 1000), 'planAt': (wrapped or {}).get('at') or 0,
                 'sent': sent, 'testId': test_id, 'errors': errors[:10], 'did': done,
                 'waiting': sum(1 for v in sent.values() if not v.get('cancel') and v.get('sendAt', 0) > now)}
    print(json.dumps({k: v for k, v in new_state.items() if k != 'sent'}))
    if dry:
        return 0
    body = {'message': f'ntfy relay: {done} sent' + (f', {len(errors)} failed' if errors else ''),
            'content': base64.b64encode(json.dumps(new_state, separators=(',', ':')).encode()).decode()}
    if sha:
        body['sha'] = sha
    # The page commits entries files and settings to this repo several times a second while you upload, and
    # GitHub then refuses a contents write with 409 "is at <sha> but expected <sha>" (the branch moved). So keep
    # retrying with a growing pause, reading the file's sha again each time.
    for i in range(8):
        try:
            gh(f'/repos/{repo}/contents/{STATE_PATH}', method='PUT', body=body)
            break
        except urllib.error.HTTPError as e:
            print(f'saving {STATE_PATH} failed (GitHub {e.code}), try {i + 1} of 8', file=sys.stderr)
            if e.code in (409, 422, 500, 502, 503, 504) and i < 7:
                time.sleep(2 + 3 * i + random.random() * 2)
                try:
                    _, cur = read(repo, STATE_PATH)
                    if cur:
                        body['sha'] = cur
                except Exception:
                    pass
                continue
            raise
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
