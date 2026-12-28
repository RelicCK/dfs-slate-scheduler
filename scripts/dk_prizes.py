#!/usr/bin/env python3
"""DraftKings prize tables for the Contests page, fetched from GitHub Actions.

DraftKings standings files carry no prizes, and DraftKings refuses its public contest details to web pages on other
sites (HTTP 403 "Denied"). So the workflow .github/workflows/dk-prizes.yml in the private History repo runs this
script: it reads the contest ledger there, asks DraftKings (public, no login) for the prize table of every finished
DraftKings contest you entered that isn't saved yet, and saves them for the page.

  ledger/index.json.gz       the contest ledger (read only)
  prizes/dk-<YYYY-MM>.json   {format, version, at, contests: {"<contestId>": {p: [[first place, last place, $ each], ...],
                             n: entries, t: total prizes, x: 1 when some prizes aren't cash (tickets; $ = their value)}
                             or {gone: 1} when DraftKings no longer has the contest}}, by the slate's month

Contests that aren't finished yet are left for a later run. The page asks for a run by writing
settings/dk-prizes.json; the workflow also runs every morning.

Environment: GITHUB_REPOSITORY, GH_TOKEN (the workflow's own token). Local use, nothing is written to GitHub:
  python3 scripts/dk_prizes.py --local <folder with ledger/index.json.gz>     (prizes/ is written there)
"""
import base64
import gzip
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.request

API = 'https://api.github.com'
DETAIL = 'https://api.draftkings.com/contests/v1/contests/%s?format=json'
INDEX = 'ledger/index.json.gz'


def wanted(ledger):
    """The DraftKings contests you entered: {month: [contest id, ...]}."""
    out = {}
    for r in ((ledger or {}).get('slates') or {}).values():
        month = str(r.get('date') or '')[:7]
        if r.get('site') != 'DK' or not re.match(r'^\d{4}-\d{2}$', month):
            continue
        for cid, c in (r.get('contests') or {}).items():
            if re.match(r'^\d+$', cid) and c.get('entries'):
                out.setdefault(month, set()).add(cid)
    return {m: sorted(s) for m, s in out.items()}


def table(detail):
    """DraftKings' contest detail -> the saved record, or None while the contest isn't finished."""
    if str(detail.get('contestStateDetail') or detail.get('contestState') or '') != 'Completed':
        return None
    p, other = [], False
    for t in detail.get('payoutSummary') or []:
        each = 0
        for d in t.get('payoutDescriptions') or []:
            each += d.get('value') or 0
        if any(k != 'Cash' for k in (t.get('tierPayoutDescriptions') or {})):
            other = True
        p.append([t['minPosition'], t['maxPosition'], round(each, 2)])
    if not p:
        return None
    rec = {'p': sorted(p), 'n': detail.get('entries') or 0, 't': detail.get('totalPayouts') or 0}
    if other:
        rec['x'] = 1
    return rec


def fetch(cid):
    for i in range(3):
        try:
            with urllib.request.urlopen(DETAIL % cid, timeout=30) as r:
                return table(json.load(r)['contestDetail'])
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                return {'gone': 1}
            if e.code in (401, 403) or i == 2:
                raise
        except (urllib.error.URLError, TimeoutError):
            if i == 2:
                raise
        time.sleep(3 * (i + 1))


def gh(path, method='GET', body=None, raw=False):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + os.environ['GH_TOKEN'],
                                          'Accept': 'application/vnd.github.raw+json' if raw else 'application/vnd.github+json',
                                          'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dfs-dk-prizes'})
    for i in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read() if raw else json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code < 500 or method != 'GET' or i == 3:
                raise
        except (urllib.error.URLError, TimeoutError):
            if method != 'GET' or i == 3:
                raise
        time.sleep(3 * (i + 1))


class Repo:
    def __init__(self, name):
        self.name = name

    def read(self, path):
        return gh(f'/repos/{self.name}/contents/{path}', raw=True)

    def save(self, path, contests):
        """Add contests to the file. The page commits to this repo while you upload, and GitHub then answers 409
        (the branch moved), so read again and retry with a growing pause."""
        for i in range(8):
            cur = gh(f'/repos/{self.name}/contents/{path}')
            old = json.loads(self.read(path)) if cur else None
            body = {'message': f'DraftKings prizes: {len(contests)} contests', 'content': base64.b64encode(pack(old, contests)).decode()}
            if cur:
                body['sha'] = cur['sha']
            try:
                gh(f'/repos/{self.name}/contents/{path}', method='PUT', body=body)
                return
            except urllib.error.HTTPError as e:
                if e.code not in (409, 422, 500, 502, 503, 504) or i == 7:
                    raise
                time.sleep(2 + 3 * i + random.random() * 2)


class Folder:
    def __init__(self, root):
        self.root = root

    def read(self, path):
        try:
            with open(os.path.join(self.root, path), 'rb') as f:
                return f.read()
        except FileNotFoundError:
            return None

    def save(self, path, contests):
        full, old = os.path.join(self.root, path), self.read(path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, 'wb') as f:
            f.write(pack(json.loads(old) if old else None, contests))


def pack(old, contests):
    all_ = dict((old or {}).get('contests') or {}, **contests)
    return json.dumps({'format': 'dk-prizes', 'version': 1, 'at': int(time.time() * 1000), 'contests': dict(sorted(all_.items()))},
                      separators=(',', ':')).encode()


def main():
    store = Folder(sys.argv[sys.argv.index('--local') + 1]) if '--local' in sys.argv else Repo(os.environ['GITHUB_REPOSITORY'])
    raw = store.read(INDEX)
    if not raw:
        print('no contest ledger in this repo yet')
        return 0
    failed, added = [], 0
    for month, ids in sorted(wanted(json.loads(gzip.decompress(raw))).items(), reverse=True):
        path = f'prizes/dk-{month}.json'
        old = store.read(path)
        have = (json.loads(old).get('contests') or {}) if old else {}
        new, open_ = {}, 0
        for cid in ids:
            if cid in have:
                continue
            try:
                rec = fetch(cid)
            except Exception as e:
                failed.append(f'{cid}: {e}')
                if len(failed) >= 5 and not new:
                    break  # DraftKings isn't answering: stop asking
                continue
            if rec:
                new[cid] = rec
            else:
                open_ += 1
            time.sleep(0.15)
        if new:
            store.save(path, new)
            added += len(new)
        print(f'{month}: {len(ids)} contests, {len(have)} saved before, {len(new)} added, {open_} not finished')
        if len(failed) >= 5 and not new:
            break
    for f in failed[:10]:
        print('failed', f, file=sys.stderr)
    return 1 if failed and not added else 0  # a few misses are picked up by the next run; only a full stop is a failure


if __name__ == '__main__':
    sys.exit(main())
