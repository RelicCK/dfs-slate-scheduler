/* Contests page: calculation core (no DOM). Loaded by contests.html and by tests/contests-tests.js.

   Reads the contest ledger (js/ledger.js) and turns it into one row per slate and one row per contest, for the
   month calendar and the list.
   - Your contests: contests with at least one of your entry IDs. Extra contests the ledger added for backtests
     (contest.extra, no entries) are left out unless asked for.
   - Fees: entry fee x your entries in that contest (the fee text from the entries file, "$5" -> 5).
   - Results come from the saved finished standings file. Your entries are found there by entry ID:
     real rank and points, field size, top 1% / top 0.1% by rank, and your places with their ties (pos).
     DraftKings standings carry no prizes: applyPrizes() pays those places from DraftKings' own prize table
     (prizes/dk-<month>.json in the History repo, saved by scripts/dk_prizes.py), tied places sharing their prizes.
     Until a contest's table is there, its winnings are an estimate from the Dupe Checker payout model (13% rake,
     20% paid, 1st 30%, min cash 1.5x fee).
     FanDuel results files carry the real winnings ("Won" / "Prize Payout" column); those are used when present.
   - Bankroll change per day (bankroll.html, localStorage "bankroll"): each saved day minus the saved day before it
     (DK + FD). Days are dated the day whose games they reflect; a change that spans skipped days is marked.
*/
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const SN = isNode ? require('./slate-names.js') : root.SlateNames;
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;
const RAKE = 13, SUM_V = 2; // bump SUM_V when summarize() changes so cached results are redone

const money = s => { const v = parseFloat(String(s==null?'':s).replace(/[$,\s]/g,'')); return Number.isFinite(v) ? v : 0; };
const formatOf = r => { const n = ((r && r.games) || []).length; return n===1 ? 'showdown' : n > 1 ? 'classic' : (r && r.format) || 'showdown'; };
const xprize = c => { const x = c.xinfo || (c.extra && typeof c.extra==='object' ? c.extra : null); return x && x.prize ? money(x.prize) : 0; };
const sumKey = c => c && c.result ? c.result.hash+'|'+(c.entries||[]).length : '';

/* One finished contest: standings text + the ledger contest record -> what you did in it. */
function summarize(text, fileName, c){
  const std = DC.parseStandings(text, fileName);
  const fee = money(c.fee), field = std.entries.length;
  const A = DC.analyzeContest(std, null, {fee: fee>0 ? fee : 1, rakePct: RAKE, prizePool: xprize(c) || undefined});
  const mine = new Set((c.entries||[]).map(String));
  const my = std.entries.filter(e=>mine.has(String(e.id)));
  // FanDuel: the real winnings column, by entry ID
  const real = realWinnings(text);
  const t1 = Math.max(1, Math.floor(field*0.01)), t01 = field >= 1000 ? Math.floor(field*0.001) : 0;
  let est = 0, won = real ? 0 : null, cashed = 0, top1 = 0, top01 = 0, best = null, bestPts = null, users = new Set(), pos = new Map();
  for(const e of std.entries) users.add(e.user);
  for(const e of my){
    const p = DC.payoutFor(e.points, A.desc, A.table, false) || 0;
    const rank = e.rank!=null ? e.rank : DC.rankFor(e.points, A.desc);
    est += p;
    if(!real && Number.isFinite(e.points)){ const at = DC.rankFor(e.points, A.desc), q = pos.get(at); if(q) q[2]++; else pos.set(at, [at, tiedAt(A.desc, e.points), 1]); }
    if(real){ const w = real.get(String(e.id)) || 0; won += w; if(w > 0) cashed++; } else if(p > 0) cashed++;
    if(rank!=null && rank<=t1) top1++; if(rank!=null && t01 && rank<=t01) top01++;
    if(rank!=null && (best===null || rank<best)){ best = rank; bestPts = e.points; }
  }
  return {v: SUM_V, field, users: users.size, found: my.length, best, bestPts, cashed, top1, top01,
    est: Math.round(est*100)/100, won: won==null ? null : Math.round(won*100)/100, fee, winPts: A.desc.length ? A.desc[0] : null,
    ...(real ? {} : {pos: [...pos.values()].sort((a,b)=>a[0]-b[0])})}; // [place, entries tied there, of them yours]
}
function tiedAt(desc, p){ let i = DC.rankFor(p, desc) - 1, n = 0; while(i < desc.length && Math.abs(desc[i]-p) <= 1e-9){ i++; n++; } return Math.max(1, n); }
/* What your places won: pos from summarize(), table = [[first place, last place, $ each], ...]. Tied entries share the
   prizes of the places they take up. -> {won, cashed} */
function payPlaces(pos, table){
  let won = 0, cashed = 0;
  for(const [at, tied, n] of pos){
    let sum = 0; const last = at + tied - 1;
    for(const [a, b, each] of table){ const k = Math.min(b, last) - Math.max(a, at) + 1; if(k > 0) sum += k*each; }
    if(sum > 0){ won += sum/tied*n; cashed += n; }
  }
  return {won: Math.round(won*100)/100, cashed};
}
/* A DraftKings result still on an estimate + DraftKings' saved prize record -> the result with real winnings (the
   places are dropped, they've done their job). Anything else comes back as it was. */
function applyPrizes(s, rec){
  if(!s || s.won!=null || !s.pos || !rec || !rec.p) return s;
  const {pos, ...rest} = s;
  return Object.assign(rest, payPlaces(pos, rec.p));
}
/* Cached results made before SUM_V 2: FanDuel's (real winnings) are still right. DraftKings' lack the places, so they
   stay on screen as estimates (old) until the standings are read again. */
const usable = s => s && (s.v===SUM_V || s.v===1) ? s : null, isOld = s => !!s && s.v!==SUM_V && s.won==null;
function realWinnings(text){
  const rows = DC.parseCSV(String(text||'').split(/\r?\n/, 1)[0]);
  const h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase());
  const wi = h.findIndex(x=>x==='won' || x==='prize payout' || x==='winnings' || x==='prize');
  const ii = h.findIndex(x=>x==='entryid' || x==='entry id');
  if(wi < 0 || ii < 0) return null;
  const out = new Map();
  for(const r of DC.parseCSV(text).slice(1)){ const id = String(r[ii]||'').trim(); if(id && !out.has(id)) out.set(id, money(r[wi])); }
  return out;
}

/* The ledger as rows. sums: {sumKey -> summarize() result}. extras: include contests you didn't enter. */
function slateRows(L, sums, extras){
  sums = sums || {};
  const out = []; let locks = {}; try{ locks = JSON.parse(root.localStorage.getItem('slates')||'{}') || {}; }catch(e){}
  for(const [key, r] of Object.entries((L && L.slates) || {})){
    const contests = [];
    for(const c of Object.values(r.contests||{})){
      const n = (c.entries||[]).length;
      if(!n && !(extras && c.extra)) continue;
      if(c.id==='unknown' && !n) continue;
      const s = sums[sumKey(c)];
      contests.push({id: c.id, name: c.name || 'Contest '+c.id, entries: c.entries || [], xinfo: c.extra || null, fee: money(c.fee), n, cost: money(c.fee)*n, extra: !!c.extra && !n,
        result: c.result || null, skip: !!c.skip, sum: usable(s), old: isOld(s)});
    }
    if(!contests.length) continue;
    contests.sort((a,b)=>b.cost-a.cost || b.fee-a.fee || String(a.name).localeCompare(String(b.name)));
    const mine = contests.filter(c=>!c.extra);
    const row = {key, date: r.date || '', site: r.site || '', sport: r.sport || '', format: formatOf(r), label: r.label || 'slate', name: SN.ofLedger(r, locks), games: r.games || [], contests,
      nContests: mine.length, entries: mine.reduce((s,c)=>s+c.n, 0), fees: mine.reduce((s,c)=>s+c.cost, 0)};
    Object.assign(row, totals(mine));
    out.push(row);
  }
  out.sort((a,b)=>a.date<b.date ? 1 : a.date>b.date ? -1 : String(a.label).localeCompare(String(b.label)));
  return out;
}
/* Totals over your contests with results read: back = real winnings where known, else the estimate (estimated = how many). */
function totals(cs){
  const t = {withRes: 0, pending: 0, read: 0, back: 0, paidIn: 0, cashed: 0, top1: 0, top01: 0, entriesRead: 0, estimated: 0, real: true};
  for(const c of cs){
    if(c.result) t.withRes++; else if(!c.skip) t.pending++;
    if(!c.sum) continue;
    t.read++; t.paidIn += c.cost; t.entriesRead += c.n;
    t.back += c.sum.won!=null ? c.sum.won : c.sum.est; if(c.sum.won==null){ t.real = false; t.estimated++; }
    t.cashed += c.sum.cashed; t.top1 += c.sum.top1; t.top01 += c.sum.top01;
  }
  t.net = t.back - t.paidIn; t.roi = t.paidIn > 0 ? t.back/t.paidIn - 1 : null;
  if(!t.read) t.real = false;
  return t;
}
function addUp(rows){
  const cs = []; for(const r of rows) for(const c of r.contests) if(!c.extra) cs.push(c);
  return Object.assign({slates: rows.length, contests: cs.length, entries: cs.reduce((s,c)=>s+c.n, 0), fees: cs.reduce((s,c)=>s+c.cost, 0)}, totals(cs));
}
/* date -> addUp() of that day's rows */
function byDay(rows){
  const m = {}; for(const r of rows) (m[r.date] ||= []).push(r);
  const out = {}; for(const [d, rs] of Object.entries(m)){ out[d] = addUp(rs); out[d].sports = [...new Set(rs.map(r=>r.sport).filter(Boolean))]; out[d].sites = [...new Set(rs.map(r=>r.site).filter(Boolean))]; }
  return out;
}
/* bankroll {ymd: {dk, fd, at} | {del}} -> {ymd: {net, days}} (days > 1 when days in between weren't saved) */
function bankDays(bank){
  const rows = Object.entries(bank||{}).filter(([k,v])=>v && !v.del && /^\d{4}-\d{2}-\d{2}$/.test(k)).sort((a,b)=>a[0]<b[0]?-1:1);
  const tot = v => (v.dk||0) + (v.fd||0), out = {};
  for(let i=1;i<rows.length;i++){
    const [k, v] = rows[i], [pk, pv] = rows[i-1];
    out[k] = {net: Math.round((tot(v)-tot(pv))*100)/100, days: Math.round((Date.parse(k)-Date.parse(pk))/86400e3)};
  }
  return out;
}
/* Filters: {site, sport, format, q, from, to} (from/to 'YYYY-MM-DD', inclusive) */
function filterRows(rows, f){
  f = f || {}; const q = String(f.q||'').trim().toLowerCase();
  return rows.filter(r=>(!f.site || r.site===f.site) && (!f.sport || r.sport===f.sport) && (!f.format || r.format===f.format)
    && (!f.from || r.date>=f.from) && (!f.to || r.date<=f.to)
    && (!q || ((r.name||'')+' '+r.label+' '+r.games.join(' ')+' '+r.contests.map(c=>c.name).join(' ')).toLowerCase().includes(q)));
}

const api = {money, summarize, payPlaces, applyPrizes, realWinnings, slateRows, totals, addUp, byDay, bankDays, filterRows, sumKey, formatOf, SUM_V, RAKE};
if(isNode) module.exports = api; else root.ContestsCore = api;
})(typeof window!=='undefined' ? window : globalThis);
