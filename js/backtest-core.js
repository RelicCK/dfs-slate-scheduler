/* Backtest: calculation core (no DOM). Loaded by backtest.html and by tests/backtest-tests.js.

   For every slate in the contest ledger that has finished standings, rerun the Lineup Picker on the
   saved Sim Savant pool with a set of rules, score those lineups against the real contest, and compare
   with what you actually played in the same contests.

   - Your lineups: your entry IDs (from the saved entries file) looked up in the standings. Their real
     points; estimated payout from the standings as they are.
   - Picker lineups: points from the standings' player results (DraftKings CPT = 1.5x when nobody
     captained that player; a player nobody drafted scores 0 and is counted). Each one takes the place of
     one of your entries: your own entries in that contest are taken out of the field, then each Picker
     lineup is ranked and paid as one extra entry (ties split).
   - Lineup count, "Your entries" mode: one Picker run per slate for all your entries on the slate (as the
     Picker's upload file does), then handed out the same way: contests where you have fewer entries get
     the top lineups first. "Contest max" mode: a separate run per contest at the largest "(k/M)" entry
     count anyone had in the standings.
   - Payouts are the Dupe Checker model (DupeCore.payoutTable: 13% rake by default, 20% paid, 1st 30%,
     min cash 1.5x). Estimates, never real winnings; your lineups and the Picker's use the same model.
   - ROI = total estimated payout / total entry fees - 1. Contests with no fee are weighted as $1.
*/
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;
const PC = isNode ? require('./picker-core.js') : root.PickerCore;

// Picker defaults (same as picker.html): NFL / NHL / anything else use BASE; NBA from the NBA backtest.
const BASE = {cap:35, player:90, uniques:2, floor:20, fieldMult:3, fieldPlus:null, fieldFloor:5, minSal:null};
const SPORT = {NBA:{cap:75, floor:0, fieldMult:null}, NFL:{fieldMult:2}}; // same as picker.html SPORT_DEF
const defaults = sp => Object.assign({}, BASE, SPORT[sp]||{});
const RAKE = 13;

const money = s => { const v = DC.num(String(s||'').replace(/[$,]/g,'')); return Number.isFinite(v) ? v : null; };
// largest "(k/M)" in the entry names: the contest's max entries per user
function maxEntries(std){ let m = 1; for(const e of std.entries){ const x = /\((\d+)\s*\/\s*(\d+)\)\s*$/.exec(e.name||''); if(x) m = Math.max(m, +x[2]); } return m; }

/* slate: {pool, ent, projText} -> prepared slate, or {skip: reason} */
function prepareSlate({poolText, poolName, entText, projText, sport}){
  const pool = PC.parsePool(poolText);
  if(!entText) return {skip:'no entries file saved, so the pool IDs have no player names'};
  const ent = PC.parseEntries(entText);
  const idf = PC.identity(pool, ent);
  if(idf.how!=='names') return {skip:'the entries file\'s player list doesn\'t cover the pool'};
  let own = null, projErr = '';
  if(projText){ try{ own = PC.parseProjections(projText, idf.key); }catch(e){ projErr = e.message; } }
  const sp = sport || PC.detectSport(poolName, pool, ent);
  return {pool, ent, own, projErr, sport: sp, key: idf.key};
}

/* contest: standings text + the ledger contest record -> prepared contest */
function prepareContest(stdText, fileName, rec){
  const std = DC.parseStandings(stdText, fileName);
  let fee = money(rec.fee); const free = !(fee>0); if(free) fee = 1;
  const A = DC.analyzeContest(std, null, {fee, rakePct: RAKE});
  const mine = new Set((rec.entries||[]).map(String));
  const my = std.entries.filter(e=>mine.has(String(e.id)));
  // the field without your entries, for ranking Picker lineups in their place
  const descEx = DC.sortedDesc(std.entries.filter(e=>!mine.has(String(e.id))).map(e=>e.points).filter(v=>v!==null && Number.isFinite(v)));
  return {id: rec.id, name: rec.name, fee, free, entries: (rec.entries||[]).length, std, A, my, descEx, maxN: maxEntries(std), format: std.format};
}

// points of a pool lineup in a contest, from the standings' player results
function lineupPoints(row, slate, C){
  const pool = slate.pool, names = slate.ent.idName; let pts = 0, missing = 0;
  const slots = row.ids.map((id, j)=>({role: j===0 && pool.capIdx===0 ? 'CPT' : 'FLEX', name: names.get(id) || id}));
  return slotsPoints(slots, C);
}
function slotsPoints(slots, C){
  let pts = 0, missing = 0;
  // exact: the same lineup in the field
  const g = C.A.groups.get(DC.lineupKey(slots, s=>DC.normName(s.name)));
  if(g && g.points!==null) return {points: g.points, missing: 0};
  for(const s of slots){
    const n = DC.normName(s.name), hit = C.A.results.get(n+'|'+s.role);
    if(hit && hit.fpts!==null){ pts += hit.fpts; continue; }
    if(s.role==='CPT'){ const fx = C.A.results.get(n+'|FLEX'); if(fx && fx.fpts!==null){ pts += Math.round(fx.fpts*1.5*100)/100; continue; } }
    missing++;
  }
  return {points: Math.round(pts*100)/100, missing};
}

/* A Sim Savant set (DraftKings upload file filled by Sim Savant): its lineups for this contest, scored like
   Picker lineups (each takes the place of one of your entries). Player names from the set's own player list,
   else the slate's entries file. Returns a scoreRows result plus .missing, or null when the set has no
   lineups for this contest. */
const CAPS = ['CPT','MVP','CAPTAIN'];
function parseSet(text){ return PC.parseEntries(text); }
function scoreSet(set, C, slate){
  const s0 = set.head.length, names = id => set.idName.get(id) || (slate && slate.ent && slate.ent.idName.get(id)) || id;
  const list = []; let missing = 0;
  for(const e of set.entries){
    if(String(e.contestId).trim()!==String(C.id)) continue;
    const ids = set.slots.map((_, j)=>String(e.cells[s0+j]==null?'':e.cells[s0+j]).trim());
    if(ids.some(x=>!x)) continue; // an entry Sim Savant left empty
    const p = slotsPoints(set.slots.map((sl, j)=>({role: CAPS.includes(String(sl).toUpperCase()) ? 'CPT' : 'FLEX', name: names(ids[j])})), C);
    missing += p.missing; list.push(p);
  }
  if(!list.length) return null;
  const r = scoreRows(list, C, true); r.missing = missing; return r;
}

function scoreRows(list, C, inserted){
  const N1 = C.std.entries.length + (inserted ? 1 : 0), t1 = Math.floor(N1*0.01);
  let pay = 0, cashed = 0, top1 = 0, best = null;
  for(const x of list){
    const desc = inserted ? C.descEx : C.A.desc;
    const p = DC.payoutFor(x.points, desc, C.A.table, inserted) || 0;
    const rank = DC.rankFor(x.points, desc);
    pay += p; if(p>0) cashed++; if(rank!==null && rank<=t1) top1++; if(rank!==null && (best===null || rank<best)) best = rank;
  }
  const n = list.length, cost = n*C.fee;
  return {n, cost, pay, roi: cost ? pay/cost-1 : null, cashed, top1, best};
}

function playedResult(C){ return C._played || (C._played = scoreRows(C.my.map(e=>({points:e.points})), C, false)); }

function pickOpts(slate, rules, n){
  const r = Object.assign({}, defaults(slate.sport), rules||{});
  const fieldOn = slate.own && (r.fieldMult!=null || r.fieldPlus!=null);
  return {n, capPct: Number(r.cap)||35, playerPct: Number(r.player)||90, uniques: r.uniques==null||r.uniques==='' ? 2 : Number(r.uniques), uFloor: Number(r.floor)||0, minSal: Number(r.minSal)||0,
    limits: null, fieldPlus: fieldOn ? r.fieldPlus : null, fieldMult: fieldOn ? r.fieldMult : null, fieldFloor: r.fieldFloor==null ? 5 : Number(r.fieldFloor), own: slate.own};
}

/* Run the Picker on one slate and score each contest. contests: prepared contests that have results;
   allRecs: every contest record on the slate (for the hand-out order in "entries" mode).
   cache (optional Map): reuses Picker runs whose effective options are the same (settings search).
   Returns [{contest C, played, picker, missing, fieldRule}] */
function effKey(slate, o){ return [o.n, slate.pool.capIdx===0 ? o.capPct : '-', o.playerPct, o.uniques, o.uFloor, o.minSal||0, o.fieldPlus, o.fieldMult, o.fieldMult!=null||o.fieldPlus!=null ? o.fieldFloor : '-'].join('|'); }
function pickCached(slate, o, cache){
  if(!cache) return PC.pick(slate.pool, slate.ent, o);
  const k = effKey(slate, o); if(!cache.has(k)) cache.set(k, PC.pick(slate.pool, slate.ent, o)); return cache.get(k);
}
// lineup points per pool row, kept on the contest (the same row is scored many times in a search)
function rowPoints(r, slate, C){ const m = C._pts || (C._pts = new Map()); if(!m.has(r.i)) m.set(r.i, lineupPoints(r, slate, C)); return m.get(r.i); }
function runSlate(slate, contests, allRecs, rules, mode, cache){
  const out = [];
  const fieldRule = !!slate.own;
  if(mode==='max'){
    for(const C of contests){
      const res = pickCached(slate, pickOpts(slate, rules, C.maxN), cache);
      const sc = res.picks.map(r=>rowPoints(r, slate, C));
      out.push({C, played: playedResult(C), picker: scoreRows(sc, C, true), want: C.maxN, missing: sc.reduce((s,x)=>s+x.missing,0), fieldRule});
    }
    return out;
  }
  // entries mode: as the Picker's upload file. Order contests by your entry count (fewest first), then file order.
  const recs = (allRecs||[]).filter(r=>r.entries && r.entries.length);
  const total = recs.reduce((s,r)=>s+r.entries.length, 0);
  if(!total) return out;
  const res = pickCached(slate, pickOpts(slate, rules, total), cache);
  const order = recs.map((r,i)=>({r,i})).sort((a,b)=>a.r.entries.length-b.r.entries.length || a.i-b.i);
  const given = new Map(); let k = 0;
  for(const {r} of order){ given.set(String(r.id), res.picks.slice(k, k+r.entries.length)); k += r.entries.length; }
  for(const C of contests){
    const mine = given.get(String(C.id)) || [];
    const sc = mine.map(r=>rowPoints(r, slate, C));
    out.push({C, played: playedResult(C), picker: scoreRows(sc, C, true), want: C.entries, missing: sc.reduce((s,x)=>s+x.missing,0), fieldRule});
  }
  return out;
}

/* Aggregate rows {played, picker} into a summary. */
function summarize(rows, side){
  let cost = 0, pay = 0, n = 0, top1 = 0, cashed = 0; const rois = [];
  for(const x of rows){ const s = x[side]; if(!s || !s.n) continue; cost += s.cost; pay += s.pay; n += s.n; top1 += s.top1; cashed += s.cashed; rois.push(s.roi); }
  rois.sort((a,b)=>a-b);
  const med = rois.length ? (rois.length%2 ? rois[(rois.length-1)/2] : (rois[rois.length/2-1]+rois[rois.length/2])/2) : null;
  return {contests: rois.length, n, cost, pay, roi: cost ? pay/cost-1 : null, median: med, top1, cashed};
}
// contests where the Picker's ROI beat yours (both scored)
function wins(rows, side){ let w = 0, of = 0; for(const x of rows){ const a = x.played, b = x[side]; if(!a || !a.n || !b || !b.n) continue; of++; if(b.roi > a.roi + 1e-9) w++; } return {w, of}; }


/* ---------- settings search ----------
   Grid of Picker rules for one sport. Captain cap only matters on showdown slates and the field rule only
   with a projections file; identical Picker runs are reused, so those cost nothing extra. */
const GRID = {cap:[25,35,50,75,100], player:[70,90,100], uniques:[1,2,3], floor:[0,20,40], fieldMult:[null,2,3,4]};
function grid(sport){
  const d = defaults(sport), out = [];
  for(const cap of GRID.cap) for(const player of GRID.player) for(const uniques of GRID.uniques) for(const floor of GRID.floor) for(const fieldMult of GRID.fieldMult)
    out.push({cap, player, uniques, floor, fieldMult, fieldPlus:null, fieldFloor: d.fieldFloor});
  return out;
}
const ruleId = r => [r.cap, r.player, r.uniques, r.floor||0, r.fieldMult==null?'off':r.fieldMult, r.fieldPlus==null?'off':r.fieldPlus, r.fieldFloor, r.minSal?r.minSal:'off'].join('/');
// min salary floors tried on top of the best rule settings (DraftKings $50K cap)
const MIN_SALS = [45000, 46000, 47000, 48000, 49000, 49500];
// metric used to rank settings: 'roi' (fee-weighted) or 'median' (middle contest)
const metricOf = (sum, by) => !sum ? null : by==='median' ? sum.median : sum.roi;
/* Leave one slate out: for each slate, choose the best settings on all the other slates and score that
   choice on the left-out slate only. The pooled result estimates how well "pick the backtest winner"
   does on slates it has not seen, which the winner's own in-sample ROI overstates.
   results: [{rules, rows}] with rows carrying .slate; returns {rows, picks:[{slate, rules}]} */
function leaveOneOut(results, by){
  const slates = [...new Set(results[0] ? results[0].rows.map(x=>x.slate) : [])];
  const rows = [], picks = [];
  if(slates.length < 2) return {rows, picks, slates: slates.length};
  for(const s of slates){
    let best = null, bv = -Infinity;
    for(const R of results){ const v = metricOf(summarize(R.rows.filter(x=>x.slate!==s), 'picker'), by); if(v!=null && v > bv + 1e-12){ bv = v; best = R; } }
    if(!best) continue;
    picks.push({slate: s, rules: best.rules});
    for(const x of best.rows) if(x.slate===s) rows.push(x);
  }
  return {rows, picks, slates: slates.length};
}

/* Contest size groups: single entry (max 1 entry per user), then multi-entry by field size. */
const SIZES = [['single','Single entry'], ['small','Small multi-entry (under 5,000 entries)'], ['large','Large GPP (5,000+ entries)']];
function sizeOf(C){ return C.maxN <= 1 ? 'single' : C.std.entries.length < 5000 ? 'small' : 'large'; }

const api = {MIN_SALS, SIZES, sizeOf, playedOf: playedResult, parseSet, scoreSet, slotsPoints, GRID, grid, ruleId, metricOf, leaveOneOut, BASE, SPORT, defaults, maxEntries, prepareSlate, prepareContest, lineupPoints, runSlate, summarize, wins, money};
if(isNode) module.exports = api; else root.BacktestCore = api;
})(typeof window!=='undefined' ? window : globalThis);
