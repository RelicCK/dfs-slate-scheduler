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
const SOC = isNode ? require('./soccer.js') : root.Soccer;
const SB = isNode ? require('./sabersim-core.js') : root.SaberSimCore;

// Picker defaults (same as picker.html): NFL / NHL / anything else use BASE; NBA from the NBA backtest.
const BASE = {cap:35, player:90, uniques:2, floor:20, fieldMult:3, fieldPlus:null, fieldFloor:5, minSal:null, sort:null, cptField:null, quality:PC.QUALITY, ownSum:null, ownProd:null, seCap:null, maxDupes:null};
const SPORT = {NBA:{cap:25, player:80, floor:40, fieldMult:4}, NFL:{cap:25, player:100, uniques:2, floor:0, fieldMult:4}}; // same as picker.html SPORT_DEF
// NBA classic (picker.html SPORT_DEF['NBA classic']): NBA classic ledger backtest, Dec 4, 2026 (5 slates). Showdown keeps SPORT.
const CLASSIC = {NBA:{player:20, uniques:3, floor:0, fieldMult:4, ownSum:50, ownProd:75, minSal:49000}};
// sp may be "NBA classic" (a rules key, see ruleKey) or a sport with fmt 'classic' / 'showdown'
const defaults = (sp, fmt) => { const m = /^(.*) classic$/.exec(sp||''); if(m){ sp = m[1]; fmt = 'classic'; }
  return Object.assign({}, BASE, SPORT[sp]||{}, fmt==='classic' ? CLASSIC[sp]||{} : {}); };
// the Backtest rules form key for a sport + slate type: "NBA classic" for sports with their own classic defaults
const ruleKey = (sp, fmt) => fmt==='classic' && CLASSIC[sp] ? sp+' classic' : sp;
const fmtOf = slate => slate && slate.pool && slate.pool.capIdx===0 ? 'showdown' : 'classic';
// Single-entry rules (picker.html SE_DEF): only uniques, floor, quality, sort, min salary, own caps and the SE captain
// rule matter there (no captain / player cap, no field rule). NFL floor 60 from the NFL single-entry backtest.
const SE_SPORT = {NFL:{uniques:2, floor:60}, NBA:{floor:0}};
const seDefaults = sp => { sp = String(sp||'').replace(/ classic$/, ''); return Object.assign(defaults(sp), SE_SPORT[sp]||{}, {seCap:null}); }; // one set per sport, showdown and classic
// a single-entry contest, as the Picker tells it (contest name), or max 1 entry per user in the standings
const isSE = (rec, C) => /single[\s-]*entry/i.test(String((rec && rec.name) || (C && C.name) || '')) || !!(C && C.maxN <= 1);
const RAKE = 13;
/* "Top 1% only": no diversification. The pool's best lineups by Top 1% in order, with no captain or player cap, no
   field rule, no uniqueness floor, no ownership caps, no min salary, no quality floor and uniques 0 (only an exact copy
   of a lineup already picked is skipped; a captain swap counts as a different lineup). Single-entry contests the same. */
const PLAIN = {cap:100, cptField:null, player:100, uniques:0, floor:0, fieldMult:null, fieldPlus:null, fieldFloor:5, quality:0, ownSum:null, ownProd:null, minSal:null, sort:null, seCap:null, maxDupes:null};
const plainRules = () => ({...PLAIN, se:{...PLAIN, noAvoid:true}}); // SE: the best lineups even if a multi-entry contest has them too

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
  return {id: rec.id, name: rec.name, fee, free, entries: (rec.entries||[]).length, std, A, my, descEx, mine, maxN: maxEntries(std), format: std.format};
}

/* A prepared contest cut down to what scoring lineups needs: field size, payout table, sorted points, player results and
   each distinct field lineup's points + copies. The full one keeps every field entry with its whole lineup (a 100k-entry
   GPP is hundreds of MB of objects); holding dozens of those ran iPhone Safari out of memory and it reloaded the page
   mid-load (Savant backtest, Dec 20). Works with lineupPoints / slotsPoints / playedOf / sizeOf / scoreRows, not with the
   SaberSim dupe study (it reads every field lineup). */
// 53-bit string hash (cyrb53): two different field lineups sharing one is about a 1 in 10^8 chance in a 100k-entry contest
function hash53(str){ let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for(let i=0;i<str.length;i++){ const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1>>>16), 2246822507) ^ Math.imul(h2 ^ (h2>>>13), 3266489909);
  h2 = Math.imul(h2 ^ (h2>>>16), 2246822507) ^ Math.imul(h1 ^ (h1>>>13), 3266489909);
  return 4294967296*(2097151 & h2) + (h1>>>0); }
function slimContest(C){
  const mine = C.mine && C.mine.size ? C.mine : null, n = C.A.groups.size, at = new Map();
  const pts = new Float64Array(n), cnt = new Int32Array(n), oth = new Int32Array(n); let i = 0;
  for(const [k, g] of C.A.groups){ let other = g.count;
    if(mine){ other = 0; for(const e of g.entries) if(!mine.has(String(e.id))) other++; }
    at.set(hash53(k), i); pts[i] = g.points===null ? NaN : g.points; cnt[i] = g.count; oth[i] = other; i++; }
  // lineup key -> {points, count, other}; keys stored as 53-bit hashes (the key strings were most of what was left)
  const groups = {size: n, get(k){ const j = at.get(hash53(k)); return j===undefined ? undefined : {points: isNaN(pts[j]) ? null : pts[j], count: cnt[j], other: oth[j]}; }};
  return {id: C.id, name: C.name, fee: C.fee, free: C.free, entries: C.entries, maxN: C.maxN, format: C.format, mine: C.mine, descEx: C.descEx,
    my: C.my.map(e=>({id: e.id, key: e.key, points: e.points})),
    std: {signature: C.std.signature, format: C.std.format, players: (C.std.players||[]).map(p=>({name: p.name})), entries: {length: C.std.entries.length}},
    A: {groups, results: C.A.results, table: C.A.table, desc: C.A.desc}, slim: true};
}
const MENDED = new WeakMap(); // contest -> Map name -> the standings' name
function mended(C, name){
  let m = MENDED.get(C); if(!m) MENDED.set(C, m = new Map());
  if(!m.has(name)) m.set(name, SOC.mend(name, ((C.std && C.std.players) || []).map(p=>p.name)));
  return m.get(name);
}
// points of a pool lineup in a contest, from the standings' player results
function lineupPoints(row, slate, C){
  const pool = slate.pool, names = slate.ent.idName; let pts = 0, missing = 0;
  const slots = row.ids.map((id, j)=>({role: j===0 && pool.capIdx===0 ? 'CPT' : 'FLEX', name: names.get(id) || id}));
  return slotsPoints(slots, C);
}
function slotsPoints(slots, C){
  // soccer names with letters DraftKings' entries file can't write ("Kad?o?lu"): use the standings' spelling
  if(slots.some(s=>SOC.broken(s.name))) slots = slots.map(s=>SOC.broken(s.name) ? {...s, name: mended(C, s.name)} : s);
  let pts = 0, missing = 0;
  // FanDuel calls the 1.5x slot MVP
  const cap = /MVP/.test((C.std && C.std.signature)||'') ? 'MVP' : 'CPT';
  if(cap!=='CPT') slots = slots.map(s=>s.role==='CPT' ? {...s, role: cap} : s);
  // exact: the same lineup in the field
  const g = C.A.groups.get(DC.lineupKey(slots, s=>DC.normName(s.name)));
  if(g && g.points!==null) return {points: g.points, missing: 0, copies: fieldCopies(g, C)};
  for(const s of slots){
    const n = DC.normName(s.name), hit = C.A.results.get(n+'|'+s.role);
    if(hit && hit.fpts!==null){ pts += hit.fpts; continue; }
    if(s.role===cap){ const fx = C.A.results.get(n+'|FLEX'); if(fx && fx.fpts!==null){ pts += Math.round(fx.fpts*1.5*100)/100; continue; } }
    missing++;
  }
  return {points: Math.round(pts*100)/100, missing, copies: g ? fieldCopies(g, C) : 0};
}
// other entries in the field with exactly this lineup (your own entries in the contest don't count: Picker and set
// lineups take their place)
function fieldCopies(g, C){ if(g.other!=null) return g.other; if(!C.mine || !C.mine.size) return g.count; let k = 0; for(const e of g.entries) if(!C.mine.has(String(e.id))) k++; return k; }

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
    const p = slotsPoints(set.slots.map((sl, j)=>({role: /^(CPT|MVP|CAPTAIN)\b/i.test(String(sl).trim()) ? 'CPT' : 'FLEX', name: names(ids[j])})), C);
    missing += p.missing; list.push(p);
  }
  if(!list.length) return null;
  const r = scoreRows(list, C, true); r.missing = missing; return r;
}

function scoreRows(list, C, inserted){
  const N1 = C.std.entries.length + (inserted ? 1 : 0), t1 = Math.floor(N1*0.01), t01 = Math.floor(N1*0.001);
  let pay = 0, cashed = 0, top1 = 0, top01 = 0, best = null, copies = 0, heavy = 0, known = 0;
  for(const x of list){
    if(x.copies!=null){ known++; copies += x.copies; if(x.copies >= HEAVY) heavy++; }
    const desc = inserted ? C.descEx : C.A.desc;
    const p = DC.payoutFor(x.points, desc, C.A.table, inserted) || 0;
    const rank = DC.rankFor(x.points, desc);
    pay += p; if(p>0) cashed++; if(rank!==null && rank<=t1) top1++; if(rank!==null && rank<=t01) top01++; if(rank!==null && (best===null || rank<best)) best = rank;
  }
  const n = list.length, cost = n*C.fee;
  return {n, cost, pay, roi: cost ? pay/cost-1 : null, cashed, top1, top01, best, copies, heavy, known};
}
// a lineup with this many or more copies in the field counts as heavily duplicated
const HEAVY = 5;

// your entries: copies = the other entries in the field with the same lineup (including your own other entries of it)
function playedResult(C){ return C._played || (C._played = scoreRows(C.my.map(e=>{ const g = e.key && C.A.groups.get(e.key); return {points:e.points, copies: g ? g.count-1 : null}; }), C, false)); }

// single-entry picks, as the Picker makes them: no captain / player cap or field rule, only exact copies of the
// multi-entry picks avoided; seCap = at most that many of the slate's single-entry lineups per captain (null = off)
function seOpts(slate, rules, n, avoid){
  const r = Object.assign({}, defaults(slate.sport, fmtOf(slate)), rules||{});
  return Object.assign(pickOpts(slate, r, n), {capPct:100, capN: Number(r.seCap)>0 ? Number(r.seCap) : null, playerPct:100, fieldPlus:null, fieldMult:null, cptField:null, avoidUniques:1, avoid: r.noAvoid ? [] : avoid||[]});
}
function pickOpts(slate, rules, n){
  const r = Object.assign({}, defaults(slate.sport, fmtOf(slate)), rules||{});
  const fieldOn = slate.own && (r.fieldMult!=null || r.fieldPlus!=null);
  return {n, capPct: Number(r.cap)||35, playerPct: Number(r.player)||90, uniques: r.uniques==null||r.uniques==='' ? 2 : Number(r.uniques), uFloor: Number(r.floor)||0, minSal: PC.siteMinSal(r.minSal, slate.ent && slate.ent.site, slate.sport, slate.pool), sortBy: r.sort||'top1', quality: r.quality==null||r.quality==='' ? PC.QUALITY : Number(r.quality),
    cptField: slate.own && slate.pool.capIdx===0 && r.cptField!=null && r.cptField!=='' && Number(r.cptField)>0 ? Number(r.cptField) : null,
    ownSum: r.ownSum==null || r.ownSum==='' ? null : Number(r.ownSum), ownProd: slate.own && r.ownProd!=null && r.ownProd!=='' ? Number(r.ownProd) : null,
    limits: null, fieldPlus: fieldOn ? r.fieldPlus : null, fieldMult: fieldOn ? r.fieldMult : null, fieldFloor: r.fieldFloor==null ? 5 : Number(r.fieldFloor), own: slate.own,
    maxDupes: slate.own && Number(r.maxDupes)>0 ? Number(r.maxDupes) : null, dupeField: null};
}
// field size the dupe cap is measured against: the biggest contest a pick's lineups go to
const withField = (o, field) => o.maxDupes!=null ? Object.assign(o, {dupeField: field||null}) : o;
const fieldOf = list => Math.max(0, ...list.map(C=>C && C.std ? C.std.entries.length : 0));

/* Run the Picker on one slate and score each contest. contests: prepared contests that have results;
   allRecs: every contest record on the slate (for the hand-out order in "entries" mode).
   cache (optional Map): reuses Picker runs whose effective options are the same (settings search).
   Returns [{contest C, played, picker, missing, fieldRule}] */
function effKey(slate, o){ return [o.n, slate.pool.capIdx===0 ? o.capPct : '-', o.playerPct, o.uniques, o.uFloor, o.minSal||0, o.sortBy||'top1', o.fieldPlus, o.fieldMult, o.fieldMult!=null||o.fieldPlus!=null ? o.fieldFloor : '-', o.cptField==null ? '-' : o.cptField, o.quality, o.ownSum==null ? '-' : o.ownSum, o.ownProd==null ? '-' : o.ownProd, o.capN ? 'cn'+o.capN : '-', o.maxDupes!=null && o.dupeField ? 'md'+o.maxDupes+'@'+o.dupeField : '-'].join('|'); }
function pickCached(slate, o, cache, extra){
  if(!cache) return PC.pick(slate.pool, slate.ent, o);
  const k = effKey(slate, o)+(extra ? '|'+extra : ''); if(!cache.has(k)) cache.set(k, PC.pick(slate.pool, slate.ent, o)); return cache.get(k);
}
// lineup points per pool row, kept on the contest (the same row is scored many times in a search)
// (kept per pool: a SaberSim pool's row numbers aren't the Sim Savant pool's; every SaberSim ranking of one file shares one cache)
function rowPoints(r, slate, C){ const w = C._ptsW || (C._ptsW = new WeakMap()), owner = slate.ptsKey || slate.pool;
  let m = w.get(owner); if(!m) w.set(owner, m = new Map()); if(!m.has(r.i)) m.set(r.i, lineupPoints(r, slate, C)); return m.get(r.i); }
/* Single-entry contests get their own pick (as in the Picker since PR 56/59): rules.se when given (the defaults run
   passes the Picker's single-entry defaults), else the same rules with the single-entry treatment (seOpts). */
function runSlate(slate, contests, allRecs, rules, mode, cache){
  const out = [];
  const fieldRule = !!slate.own, seR = (rules && rules.se) || rules;
  const score = (C, picks, want) => { const sc = picks.map(r=>rowPoints(r, slate, C)); out.push({C, played: playedResult(C), picker: scoreRows(sc, C, true), want, missing: sc.reduce((s,x)=>s+x.missing,0), fieldRule}); };
  if(mode==='max'){
    const seC = contests.filter(C=>isSE(null, C));
    for(const C of contests){ if(seC.includes(C)) continue;
      score(C, pickCached(slate, withField(pickOpts(slate, rules, C.maxN), fieldOf([C])), cache).picks, C.maxN); }
    // every single-entry contest on the slate: one lineup each, from one single-entry pick
    if(seC.length){ const res = pickCached(slate, withField(seOpts(slate, seR, seC.length), fieldOf(seC)), cache, 'se-max');
      seC.forEach((C,i)=>score(C, res.picks.slice(i, i+1), 1)); }
    return out;
  }
  // entries mode: as the Picker's upload file. Multi-entry contests share one pick, ordered by your entry count (fewest
  // first), then file order; single-entry contests share a second pick that avoids exact copies of the first.
  const recs = (allRecs||[]).filter(r=>r.entries && r.entries.length);
  const byId = new Map(contests.map(C=>[String(C.id), C])), seRec = r => isSE(r, byId.get(String(r.id)));
  const mRecs = recs.filter(r=>!seRec(r)), sRecs = recs.filter(seRec);
  const mTotal = mRecs.reduce((s,r)=>s+r.entries.length, 0), sTotal = sRecs.reduce((s,r)=>s+r.entries.length, 0);
  if(!mTotal && !sTotal) return out;
  const given = new Map(); let mRes = null, mKey = '-';
  if(mTotal){ const o = withField(pickOpts(slate, rules, mTotal), fieldOf(mRecs.map(r=>byId.get(String(r.id))))); mRes = pickCached(slate, o, cache); mKey = effKey(slate, o);
    const order = mRecs.map((r,i)=>({r,i})).sort((a,b)=>a.r.entries.length-b.r.entries.length || a.i-b.i); let k = 0;
    for(const {r} of order){ given.set(String(r.id), mRes.picks.slice(k, k+r.entries.length)); k += r.entries.length; } }
  if(sTotal){ const res = pickCached(slate, withField(seOpts(slate, seR, sTotal, mRes ? mRes.picks.map(r=>r.ids) : []), fieldOf(sRecs.map(r=>byId.get(String(r.id))))), cache, 'se|'+mKey+(seR && seR.noAvoid ? '|na' : '')); let k = 0;
    for(const r of sRecs){ given.set(String(r.id), res.picks.slice(k, k+r.entries.length)); k += r.entries.length; } }
  for(const C of contests) score(C, given.get(String(C.id)) || [], C.entries);
  return out;
}

/* Aggregate rows {played, picker} into a summary. */
function summarize(rows, side){
  let cost = 0, pay = 0, n = 0, top1 = 0, top01 = 0, cashed = 0, copies = 0, heavy = 0, known = 0; const rois = [];
  for(const x of rows){ const s = x[side]; if(!s || !s.n) continue; cost += s.cost; pay += s.pay; n += s.n; top1 += s.top1; top01 += s.top01||0; cashed += s.cashed; copies += s.copies||0; heavy += s.heavy||0; known += s.known||0; rois.push(s.roi); }
  rois.sort((a,b)=>a-b);
  const med = rois.length ? (rois.length%2 ? rois[(rois.length-1)/2] : (rois[rois.length/2-1]+rois[rois.length/2])/2) : null;
  return {contests: rois.length, n, cost, pay, roi: cost ? pay/cost-1 : null, median: med, top1, top01, cashed, copies, heavy, known};
}
// contests where the Picker's ROI beat yours (both scored)
function wins(rows, side){ let w = 0, of = 0; for(const x of rows){ const a = x.played, b = x[side]; if(!a || !a.n || !b || !b.n) continue; of++; if(b.roi > a.roi + 1e-9) w++; } return {w, of}; }


/* ---------- settings search ----------
   Grid of Picker rules for one sport. Captain cap only matters on showdown slates and the field rule only
   with a projections file; identical Picker runs are reused, so those cost nothing extra.
   cptField: captain cap never below that multiple of the captain's projected ownership (null = off).
   ownSum / ownProd: keep only the least-owned X% of the pool by summed / multiplied ownership (null = off); searched on
   classic only (showdown searches leave them off, which keeps showdown at the old size x2 for the player values). */
/* Standard lists, one per slate type (Dec 3, 2026: the settings that have mattered in testing). Showdown 9,600 settings;
   classic 3,456 (+ min salary runs). The searched-but-unused knobs of each type stay single-valued. */
const GRIDS = {
  showdown: {cptField:[null,1], cap:[25,35,50,75,100], player:[60,70,80,90,100], ownSum:[null], ownProd:[null], uniques:[1,2,3], floor:[0,20,40,60], fieldMult:[null,2,3,4], fieldFloor:[5], quality:[50,PC.QUALITY], seCap:[null,1], sort:['top1'], minSal:[45000]},
  classic: {cptField:[null], cap:[25], player:[20,30,40,50], ownSum:[null,75,50], ownProd:[null,75,50], uniques:[1,2,3], floor:[0,20,40,60], fieldMult:[null,2,3,4], fieldFloor:[5], quality:[50,PC.QUALITY], seCap:[null], sort:['top1'], minSal:[45000,47000,49000]}};
const gridStd = fmt => GRIDS[fmt==='classic' ? 'classic' : 'showdown'];
// fallback lists for a grid given without a type (showdown's, with classic's ownership caps, one quality value, no SE captain cap, the full min salary set)
const GRID = {...GRIDS.showdown, ownSum: GRIDS.classic.ownSum, ownProd: GRIDS.classic.ownProd, quality:[PC.QUALITY], seCap:[null], minSal:[45000, 46000, 47000, 48000, 49000, 49500]};
const GRID_KEYS = ['cap','cptField','player','ownSum','ownProd','uniques','floor','fieldMult','fieldFloor','quality','seCap','sort'];
// every mix of the value lists in g (missing lists use GRID); minSal is tried separately on the best settings
function grid(sport, g){
  const G = Object.assign({}, GRID, g||{}), out = [];
  const lists = GRID_KEYS.map(k=>G[k] && G[k].length ? G[k] : GRID[k]);
  const rec = (i, r) => { if(i===GRID_KEYS.length){ out.push({...r, fieldPlus:null, minSal:null, sort: r.sort==='top1' ? null : r.sort}); return; }
    for(const v of lists[i]) rec(i+1, {...r, [GRID_KEYS[i]]: v}); };
  rec(0, {});
  return out;
}
/* The lists a search actually runs: classic has no captain (one captain value, the default); showdown leaves the
   ownership caps off. */
function gridFor(g, sport, fmt){ const G = Object.assign({}, gridStd(fmt), g||{});
  if(fmt==='classic'){ const d = defaults(sport); return {...G, cap:[d.cap], cptField:[d.cptField==null ? null : d.cptField], seCap:[null]}; }
  return {...G, ownSum:[null], ownProd:[null]}; }
const gridSize = g => GRID_KEYS.reduce((n,k)=>n*((g&&g[k]&&g[k].length) || GRID[k].length), 1);
const ruleId = r => [r.cap, r.player, r.uniques, r.floor||0, r.fieldMult==null?'off':r.fieldMult, r.fieldPlus==null?'off':r.fieldPlus, r.fieldFloor, r.minSal?r.minSal:'off', r.sort||'top1', r.cptField==null?'off':'cf'+r.cptField, 'q'+(r.quality==null ? PC.QUALITY : r.quality), r.ownSum==null?'so-off':'so'+r.ownSum, r.ownProd==null?'po-off':'po'+r.ownProd, r.seCap ? 'sc'+r.seCap : 'sc-off', r.maxDupes ? 'md'+r.maxDupes : 'md-off'].join('/');
// min salary floors tried on top of the best rule settings (DraftKings $50K cap)
const MIN_SALS = GRID.minSal;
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

/* ---------- robust ranking ----------
   A setting's raw ROI over a few slates is often one big finish. Rank instead by:
   - 'robust': ROI with its single best contest (largest profit) taken out
   - 'slates': share of slates where it beat the Picker defaults (ties: robust ROI)
   - 'roi': plain fee-weighted ROI
   Per-slate totals are kept so the holdout (leave one slate out) check is fast with thousands of settings. */
const METHODS = [['robust','ROI without its best contest'], ['slates','Slates beating the defaults'], ['roi','Plain ROI']];
function slateAgg(rows){
  const m = new Map();
  for(const x of rows){ const p = x.picker; if(!p || !p.n) continue;
    let a = m.get(x.slate); if(!a) m.set(x.slate, a = {pay:0, cost:0, top1:0, top01:0, contests:0, best:null, copies:0, heavy:0, known:0});
    a.pay += p.pay; a.cost += p.cost; a.top1 += p.top1; a.top01 += p.top01||0; a.contests++; a.copies += p.copies||0; a.heavy += p.heavy||0; a.known += p.known||0;
    if(!a.best || p.pay-p.cost > a.best.pay-a.best.cost) a.best = {pay:p.pay, cost:p.cost}; }
  return m;
}
// stats of one candidate over its slates (skipping one slate, for the holdout), against the defaults' slate totals.
// perSlate: every slate counts once, whatever it cost (contests on one slate move together, so a slate with 11 extra
// contests would otherwise outweigh ten others: person, Dec 12): ROI = mean of slate ROIs, "trim" leaves out the best
// slate, jackpot = the best slate's share of the payout, top1Slates = slates with a top 1% finish
function aggStats(agg, defAgg, skip, perSlate){
  if(perSlate) return aggSlates(agg, defAgg, skip);
  let pay = 0, cost = 0, top1 = 0, top01 = 0, contests = 0, best = null, sw = 0, so = 0, slates = 0, copies = 0, heavy = 0, known = 0;
  for(const [s, a] of agg){ if(s===skip) continue; slates++;
    pay += a.pay; cost += a.cost; top1 += a.top1; top01 += a.top01||0; contests += a.contests; copies += a.copies||0; heavy += a.heavy||0; known += a.known||0;
    if(!best || a.best.pay-a.best.cost > best.pay-best.cost) best = a.best;
    const d = defAgg && defAgg.get(s); if(d && d.cost && a.cost){ so++; if(a.pay/a.cost > d.pay/d.cost + 1e-9) sw++; } }
  const roi = cost ? pay/cost-1 : null;
  const trim = best && cost-best.cost > 0 ? (pay-best.pay)/(cost-best.cost)-1 : roi;
  return {roi, trim, top1, top01, contests, slates, slatesBeat: sw, slatesOf: so, jackpot: pay>0 && best ? best.pay/pay : 0, pay, cost,
    avgCopies: known ? copies/known : null, heavyShare: known ? heavy/known : null};
}
function aggSlates(agg, defAgg, skip){
  let n = 0, sumR = 0, top1 = 0, top01 = 0, contests = 0, sw = 0, so = 0, copies = 0, heavy = 0, known = 0, top1Slates = 0, bestR = -Infinity, sumP = 0, bestP = 0, pay = 0, cost = 0;
  for(const [s, a] of agg){ if(s===skip || !a.cost) continue; n++;
    const r = a.pay/a.cost; sumR += r; sumP += r; if(r > bestR){ bestR = r; } if(r > bestP) bestP = r;
    pay += a.pay; cost += a.cost; top1 += a.top1; top01 += a.top01||0; contests += a.contests; copies += a.copies||0; heavy += a.heavy||0; known += a.known||0; if(a.top1) top1Slates++;
    const d = defAgg && defAgg.get(s); if(d && d.cost){ so++; if(r > d.pay/d.cost + 1e-9) sw++; } }
  const roi = n ? sumR/n - 1 : null, trim = n > 1 ? (sumR-bestR)/(n-1) - 1 : roi;
  return {roi, trim, top1, top01, top1Slates, contests, slates: n, slatesBeat: sw, slatesOf: so, jackpot: sumP>0 ? bestP/sumP : 0, pay, cost,
    avgCopies: known ? copies/known : null, heavyShare: known ? heavy/known : null, perSlate: true};
}
/* aggSlates with one slate left out, for the holdouts: the parts scoreOf and the holdouts use ({roi, trim, slates, slatesBeat,
   slatesOf}), from totals worked out once per candidate instead of walking every slate again for every slate left out.
   (Dec 28: that walk grew with slates x slates x rules and froze the page for half a minute on 218 slates.)
   An agg must not change after it is first used here. */
const LOO = new WeakMap();
function looSlates(agg, defAgg, skip){
  let x = LOO.get(agg);
  if(!x || x.def!==defAgg){ x = {def: defAgg, n: 0, sum: 0, b1: -Infinity, b2: -Infinity, sw: 0, so: 0, by: new Map()};
    for(const [s, a] of agg){ if(!a.cost) continue; const r = a.pay/a.cost, d = defAgg && defAgg.get(s), o = d && d.cost ? 1 : 0, w = o && r > d.pay/d.cost + 1e-9 ? 1 : 0;
      x.n++; x.sum += r; x.sw += w; x.so += o; if(r > x.b1){ x.b2 = x.b1; x.b1 = r; } else if(r > x.b2) x.b2 = r; x.by.set(s, {r, w, o}); }
    LOO.set(agg, x); }
  const q = x.by.get(skip), n = x.n - (q ? 1 : 0), sum = q ? x.sum - q.r : x.sum, best = q && q.r===x.b1 ? x.b2 : x.b1;
  const roi = n ? sum/n - 1 : null, trim = n > 1 ? (sum-best)/(n-1) - 1 : roi;
  return {roi, trim, slates: n, slatesBeat: x.sw - (q ? q.w : 0), slatesOf: x.so - (q ? q.o : 0)};
}
function scoreOf(st, method){
  if(!st || st.roi==null) return -Infinity;
  if(method==='roi') return st.roi;
  if(method==='slates') return (st.slatesOf ? st.slatesBeat/st.slatesOf : 0) + 1e-4*Math.max(-1, Math.min(5, st.trim));
  return st.trim;
}
/* Holdout check of a ranking method: for each slate, choose the top setting by that method on the other
   slates only, then score that choice on the slate it never saw. cands: [{rules, agg}], tie -> lower tie(c).
   Returns {pay, cost, roi, def:{pay,cost,roi}, beat, of, picks:[{slate, c}]}. */
function holdout(cands, defAgg, method, tie, perSlate){
  const slates = [...defAgg.keys()], picks = [];
  let pay = 0, cost = 0, dp = 0, dc = 0, beat = 0, of = 0, sr = 0, sd = 0;
  if(slates.length < 2) return {slates: slates.length, picks, roi:null, def:{roi:null}, beat, of};
  const ties = cands.map(c=>tie ? tie(c) : 0);
  for(const s of slates){
    let best = null, bv = -Infinity, bt = Infinity;
    for(let i=0;i<cands.length;i++){ const c = cands[i], v = scoreOf(perSlate ? looSlates(c.agg, defAgg, s) : aggStats(c.agg, defAgg, s), method), t = ties[i];
      if(v > bv + 1e-12 || (Math.abs(v-bv)<=1e-12 && t < bt)){ best = c; bv = v; bt = t; } }
    if(!best) continue; picks.push({slate: s, c: best});
    const a = best.agg.get(s), d = defAgg.get(s); if(!a || !d) continue;
    pay += a.pay; cost += a.cost; dp += d.pay; dc += d.cost; of++; if(a.pay/a.cost > d.pay/d.cost + 1e-9) beat++;
    if(perSlate && a.cost && d.cost){ sr += a.pay/a.cost; sd += d.pay/d.cost; }
  }
  if(perSlate) return {slates: slates.length, picks, pay, cost, roi: of ? sr/of-1 : null, def:{pay:dp, cost:dc, roi: of ? sd/of-1 : null}, beat, of};
  return {slates: slates.length, picks, pay, cost, roi: cost ? pay/cost-1 : null, def:{pay:dp, cost:dc, roi: dc ? dp/dc-1 : null}, beat, of};
}

/* Contest size groups: single entry (max 1 entry per user), then multi-entry by field size. */
const SIZES = [['single','Single entry'], ['small','Small multi-entry (under 5,000 entries)'], ['large','Large GPP (5,000+ entries)']];
/* Classic slates by number of games: short slates are chalkier and play differently from a main slate. */
const GAMES = [['2','2 games'], ['3-4','3-4 games'], ['5-7','5-7 games'], ['8+','8+ games']];
function gamesGroup(n){ n = Number(n)||0; return n<=1 ? '' : n===2 ? '2' : n<=4 ? '3-4' : n<=7 ? '5-7' : '8+'; }
function sizeOf(C){ return C.maxN <= 1 ? 'single' : C.std.entries.length < 5000 ? 'small' : 'large'; }

/* ---------- SaberSim ----------
   A slate's SaberSim pool (ledger file sb_pool) with the slate's entries file (names) and SaberSim projections (sb_proj;
   else the Sim Savant projections) for ownership. Each SaberSim column becomes a ranking (SB.metricPool) that the
   Picker's rules run on, scored like any Picker run. */
function prepareSaberSim({poolText, entText, projText, altProjText, sport, poolName}){
  const sb = SB.parsePool(poolText);
  // player names: the entries file, else the SaberSim projections (slates you didn't play have no entries file)
  let ent = null;
  if(entText) ent = PC.parseEntries(entText);
  else if(projText){ const idName = SB.projNames(projText); ent = {site: sb.rows.slice(0, 20).some(r=>r.ids.some(id=>/-/.test(id))) ? 'FD' : 'DK', header:[], head:[], slots: sb.slots, entries:[], idName, idPos: new Map()}; }
  if(!ent) return {skip:'no entries file or SaberSim projections saved, so the pool IDs have no player names'};
  let idf = PC.identity(sb, ent);
  // an entries file from another slate (or missing players): name the pool from the SaberSim projections instead
  if(idf.how!=='names' && entText && projText){ const idName = SB.projNames(projText), e2 = {...ent, entries: [], idName, idPos: new Map()}, f2 = PC.identity(sb, e2); if(f2.how==='names'){ ent = e2; idf = f2; } }
  if(idf.how!=='names') return {skip: entText ? 'the entries file\'s player list doesn\'t cover the SaberSim pool' : 'the SaberSim projections don\'t name every player in the pool'};
  let own = null, projErr = '';
  for(const t of [projText, altProjText]){ if(own || !t) continue; try{ own = SB.ownFn(t, sb, idf.key, PC); }catch(e){ projErr = e.message; } }
  return {sb, ent, own, projErr, sport: sport || PC.detectSport(poolName, sb, ent), key: idf.key, metrics: SB.metrics(sb), _m: new Map()};
}
// the slate as runSlate wants it, ranked by one SaberSim column
function sbSlate(S, metric){ let x = S._m.get(metric); if(!x){ x = {pool: SB.metricPool(S.sb, metric), ent: S.ent, own: S.own, sport: S.sport, key: S.key, ptsKey: S.sb, cache: new Map()}; S._m.set(metric, x); } return x; }
// Picker rules for a SaberSim run: the sport's showdown defaults with no quality floor or Uniqueness floor (SaberSim has
// neither Top 1% nor Uniqueness), then o = {cap, uniques, player, maxDupes}; single entry the same on the SE defaults
function sbRules(sport, o){
  const off = {quality:0, floor:0, minSal:null};
  return {...defaults(sport, 'showdown'), ...off, ...o, se: {...seDefaults(sport), ...off, maxDupes: o.maxDupes==null ? null : o.maxDupes}};
}
const SB_GRID = {cap:[25,50,100], uniques:[0,1,2], maxDupes:[null,10,5,3,2]};
function sbGrid(metrics, g){ g = Object.assign({}, SB_GRID, g||{}); const out = [];
  for(const metric of metrics) for(const cap of g.cap) for(const uniques of g.uniques) for(const maxDupes of g.maxDupes) out.push({metric, cap, uniques, maxDupes});
  return out; }
/* Each column straight down the pool, no rules: the top k lineups by it in every contest, each scored as one entry. Also
   how well it ranks the whole pool by real points (Spearman, per slate). Returns {metric: {rows:[{slate,key,C,picker}], rho:[...]}} */
function sbColumnStats(S, contests, k, slateKey){
  const out = {}, pts = new Float64Array(S.sb.rows.length).fill(NaN), C0 = contests[0];
  if(C0){ const base = sbSlate(S, S.metrics[0] ? S.metrics[0].key : 'Proj Score'); for(const r of base.pool.rows) pts[r.i] = rowPoints(r, base, C0).points; }
  for(const m of S.metrics){
    const sl = sbSlate(S, m.key), sorted = sl.pool.rows.filter(r=>!isNaN(r.top1)).sort((a,b)=>b.top1-a.top1 || a.i-b.i);
    const vals = SB.metricValues(S.sb, m.key), rho = SB.spearman(m.hi ? vals : vals.map(v=>-v), pts);
    const rows = contests.map(C=>({slate: slateKey, key: slateKey+'|'+C.id, C, picker: scoreRows(sorted.slice(0, k).map(r=>rowPoints(r, sl, C)), C, true)}));
    out[m.key] = {rows, rho};
  }
  return out;
}

/* ---------- SaberSim dupe study (SaberSim tab) ----------
   Per contest: every pool lineup's real copies in the field (other entries with exactly that lineup, yours left out) and
   its predicted copies, by two predictors: 'own' = field x product of player ownerships (SaberSim projections; captain
   ownership for the captain), 'sim' = SaberSim's own Sim Dupes column for the added contest whose name is closest to
   this contest's. 'real' = the true copies (hindsight: the best a perfect predictor could do).
   Then: rank by a SaberSim column, keep only lineups predicted at or under a copies limit, play the top n. */
const SB_LIMITS = [10, 5, 3, 2, 1];
const SB_PER_K = [1, 0.5, 0.2, 0.1, 0.05]; // limits per 1,000 entries (never under 1 copy): bigger fields allow more copies
const SB_BREAK_K = [3, 5, 10, 15, 20];    // pairs broken up: the top 3 / 5 / 10 / 15 / 20
const SB_BETAS = [0, 0.1, 0.25, 0.5, 0.75, 1]; // pair-aware copies: ownership product x pool pair lift^beta
const SB_PRED_BASE = {own:'own', ownK:'own', ownP:'own', sim:'sim', simK:'sim', real:'real', brkL:null, brkO:null};
const SB_SAL_TOP = 30; // "near the cap": the pool's top 30% by salary
const SB_BUCKETS = [[0,0.5],[0.5,1],[1,2],[2,5],[5,10],[10,20],[20,Infinity]];
const SB_CALIB_TOP = 1000; // calibration and correlations use the pool's best 1,000 lineups by projection
const words = s => new Set(String(s||'').toLowerCase().replace(/[^a-z0-9$.]+/g,' ').split(' ').filter(w=>w.length>1));
function sbSimColumn(S, C){
  const cs = S.sb.contests.filter(c=>c.dupes); if(!cs.length) return null;
  const w = words(C.name); let best = cs[0], bs = -1;
  for(const c of cs){ let k = 0; for(const x of words(c.name)) if(w.has(x)) k++; if(k > bs){ bs = k; best = c; } }
  return {name: best.name, vals: S.sb.cols[best.dupes]};
}
// real copies and points of every pool row in one contest (cached on the contest)
function sbReal(S, C){
  const w = C._sbR || (C._sbR = new WeakMap()); let x = w.get(S.sb); if(x) return x;
  const sl = sbSlate(S, S.metrics[0] ? S.metrics[0].key : 'Proj Score'), n = S.sb.rows.length;
  const copies = new Float64Array(n), pts = new Float64Array(n);
  for(const r of sl.pool.rows){ const p = rowPoints(r, sl, C); copies[r.i] = p.copies||0; pts[r.i] = p.points; }
  x = {copies, pts}; w.set(S.sb, x); return x;
}
// the slate's pool pairs (cached): lineups as player keys, pair lift, summed log lift per row, rows holding the pairs to break
function sbPoolPairs(S){
  if(S._pairs) return S._pairs;
  const L = SB.poolLineups(S.sb, S.key), st = SB.pairStats(L);
  const logSum = Float64Array.from(L, x=>{ const u = [...new Set(x)]; let v = 0; for(let i=0;i<u.length;i++) for(let j=i+1;j<u.length;j++) v += Math.log(Math.min(4, Math.max(0.25, st.lift(u[i], u[j])))); return v; });
  const brk = {}; for(const kind of ['lift','own']){ const all = SB.breakPairs(st, S.own, kind, Math.max(...SB_BREAK_K)); brk[kind] = {pairs: all, hold: Object.fromEntries(SB_BREAK_K.map(K=>[K, SB.holdsPairs(L, all.slice(0, K))]))}; }
  return S._pairs = {L, st, logSum, brk};
}
// the field's lineups in one contest as player keys (same keys as the pool: 'n:' + lower-case name)
const fieldKey = nm => 'n:'+String(nm||'').trim().toLowerCase();
function sbFieldLineups(C){ return C._fl || (C._fl = C.std.entries.filter(e=>e.slots).map(e=>e.slots.map(x=>fieldKey(x.name)))); }
// hindsight: the field's real ownership (by slot) and its real pair lift, for the ceiling of a pair-aware estimate
function sbFieldPreds(S, C){
  const FL = sbFieldLineups(C), N = FL.length; if(N < 50) return null;
  const cap = new Map(), flex = new Map();
  for(const e of C.std.entries){ if(!e.slots) continue; e.slots.forEach(x=>{ const k = fieldKey(x.name), m = /^(CPT|MVP|CAPTAIN|STAR)/i.test(x.role) ? cap : flex; m.set(k, (m.get(k)||0)+1); }); }
  const fs = SB.pairStats(FL), sb = S.sb, ci = sb.capIdx, nCap = sb.capIdx===0 ? 1 : 0, nFlex = sb.slots.length - nCap;
  const ind = new Float64Array(sb.rows.length), pr = new Float64Array(sb.rows.length);
  sb.rows.forEach((r, i)=>{ let lp = 0; const ks = r.ids.map(S.key);
    // captain share of lineups; a flex player's share of lineups (flex own), as in the ownership product
    ks.forEach((k, j)=>{ const c = j===ci && nCap ? (cap.get(k)||0)/N : (flex.get(k)||0)/N; lp += Math.log(Math.max(c, 0.5/N)); });
    let ls = 0; const u = [...new Set(ks)]; for(let a=0;a<u.length;a++) for(let b=a+1;b<u.length;b++) ls += Math.log(Math.min(4, Math.max(0.25, fs.lift(u[a], u[b]))));
    ind[i] = N*Math.exp(lp); pr[i] = ind[i]*Math.exp(ls); });
  return {fieldI: ind, fieldP: pr, fs};
}
function sbPreds(S, C){
  const out = {real: sbReal(S, C).copies}, field = C.std.entries.length;
  if(S.own){ const v = PC.projCopies(S.sb, S.ent, S.own, field); if(v){ out.own = v; const pp = sbPoolPairs(S); out.ownP = Float64Array.from(v, (x, i)=>x*Math.exp(SB.PAIR_BETA*pp.logSum[i])); } }
  const sc = sbSimColumn(S, C); if(sc){ out.sim = sc.vals; out.simName = sc.name; }
  return out;
}
// rows sorted best first by a SaberSim column (cached per slate)
function sbSorted(S, metric){ const m = S._srt || (S._srt = new Map()); if(!m.has(metric)) m.set(metric, sbSlate(S, metric).pool.rows.filter(r=>!isNaN(r.top1)).sort((a,b)=>b.top1-a.top1 || a.i-b.i)); return m.get(metric); }
/* Pair checks for one contest, added into each accumulator in accs:
   miss[pred] = sum of |log((real+0.5)/(pred+0.5))| over the top lineups (typical miss = exp(sum/n));
   beta[b] = the same for ownership x pool lift^b; hold = real copies of top lineups holding a top-5 lift pair,
   a top-5 high-owned unpaired pair, or neither; cmp = rank correlation of pool vs field pair lift and how many of
   the pool's top 10 pairs by lift are in the field's top 10. */
function sbPairAcc(){ return {miss:{}, beta: Object.fromEntries(SB_BETAS.map(b=>[b, {sum:0, n:0}])), hold:{lift:{n:0, sum:0}, own:{n:0, sum:0}, none:{n:0, sum:0}}, cmp:{rho:[], overlap:[], n:0}}; }
function sbPairCheck(P, real, top, pp, FP, accs){
  const lm = (r, p) => Math.abs(Math.log((r+0.5)/(p+0.5)));
  for(const k of ['own','ownP','sim','fieldI','fieldP']){ const v = P[k]; if(!v) continue; let s = 0, n = 0; for(const i of top){ if(isNaN(v[i])) continue; s += lm(real[i], v[i]); n++; }
    for(const a of accs){ const m = a.miss[k] || (a.miss[k] = {sum:0, n:0}); m.sum += s; m.n += n; } }
  if(P.own) for(const b of SB_BETAS){ let s = 0, n = 0; for(const i of top){ if(isNaN(P.own[i])) continue; s += lm(real[i], P.own[i]*Math.exp(b*pp.logSum[i])); n++; } for(const a of accs){ a.beta[b].sum += s; a.beta[b].n += n; } }
  const hl = pp.brk.lift.hold[5], ho = pp.brk.own.hold[5];
  for(const i of top){ const w = hl && hl[i] ? 'lift' : ho && ho[i] ? 'own' : hl && ho ? 'none' : null; if(!w) continue; for(const a of accs){ a.hold[w].n++; a.hold[w].sum += real[i]; } }
  if(FP){ const fs = FP.fs, xs = [], ys = [];
    for(const x of fs.pairs.values()){ if(fs.share(x.a) < SB.PAIR_MIN || fs.share(x.b) < SB.PAIR_MIN || pp.st.share(x.a) < SB.PAIR_MIN || pp.st.share(x.b) < SB.PAIR_MIN) continue; xs.push(Math.log(pp.st.lift(x.a, x.b))); ys.push(Math.log(x.lift)); }
    const r = xs.length >= 5 ? SB.spearman(Float64Array.from(xs), Float64Array.from(ys)) : null;
    const fTop = new Set(SB.breakPairs(fs, null, 'lift', 10).map(p=>SB.pairKey(p.a, p.b))), pTop = pp.brk.lift.pairs.slice(0, 10);
    const ov = pTop.length ? pTop.filter(p=>fTop.has(SB.pairKey(p.a, p.b))).length : null;
    for(const a of accs){ a.cmp.n++; if(r!=null) a.cmp.rho.push(r); if(ov!=null) a.cmp.overlap.push(ov); } }
}
/* One slate. nOf(C) = lineups to play in C (0 = skip). Returns
   {calib: {own|sim: [{n, sum, le5, ge10}] per SB_BUCKETS}, rho: {column: [per contest]}, by: {single|small|large: {calib, rho}}, combos: Map(id -> rows), preds: Set, simNames}
   combo id = metric|pred|limit|sal ('-' / '' for no limit, 's' for salary top 30%); each row {slate, key, C, played, picker} with picker.proj / .projBest
   (summed projections of the picks and of the top n by projection) for the cost of the limit. */
function sbDupeStudy(S, contests, slateKey, nOf, metrics, combosOnly){
  const proj = SB.metricValues(S.sb, 'Proj Score'), out = {calib:{}, rho:{}, by:{}, combos: new Map(), preds: new Set(), simNames: new Set()};
  const top = S._top || (S._top = sbSorted(S, 'Proj Score').slice(0, SB_CALIB_TOP).map(r=>r.i));
  const add = (id, row) => { let a = out.combos.get(id); if(!a) out.combos.set(id, a = []); a.push(row); };
  const pp = sbPoolPairs(S);
  for(const C of contests){
    const P = sbPreds(S, C), real = P.real; if(P.simName) out.simNames.add(P.simName);
    // also kept per contest size (single / small / large) so each group can be judged on its own
    const g = out.by[sizeOf(C)] || (out.by[sizeOf(C)] = {calib:{}, rho:{}});
    if(!combosOnly){ // calibration, pairs and correlations don't depend on how many lineups are played
    // pairs: hindsight field estimates, how far each estimate misses, the best pair weight, pool vs field lift
    const FP = sbFieldPreds(S, C); if(FP){ P.fieldI = FP.fieldI; P.fieldP = FP.fieldP; }
    sbPairCheck(P, real, top, pp, FP, [out.pairs || (out.pairs = sbPairAcc()), g.pairs || (g.pairs = sbPairAcc())]);
    for(const k of ['own','ownP','sim','fieldI','fieldP']){ if(!P[k]) continue; out.preds.add(k);
      const bs = [out.calib, g.calib].map(o=>o[k] || (o[k] = SB_BUCKETS.map(()=>({n:0, sum:0, le5:0, ge10:0}))));
      for(const i of top){ const v = P[k][i]; if(isNaN(v)) continue; const j = SB_BUCKETS.findIndex(([lo, hi])=>v>=lo && v<hi); if(j<0) continue;
        const c = real[i]; for(const b of bs){ const q = b[j]; q.n++; q.sum += c; if(c<=5) q.le5++; if(c>=10) q.ge10++; } } }
    // which columns go with real copies (rank correlation over the top lineups)
    const sub = a => Float64Array.from(top, i=>a[i]), realT = sub(real);
    const cc = sbContestCols(S, C), mkey = m => m.perContest ? SB.contestKey(m.key, cc) : m.key;
    const cols = S.metrics.filter(m=>mkey(m)).map(m=>[m.label, SB.metricValues(S.sb, mkey(m))]).concat(S.sb.cols.Salary ? [['Salary', S.sb.cols.Salary]] : [], P.own ? [['Predicted copies (ownership)', P.own]] : [], P.ownP ? [['Predicted copies (ownership, pair-aware)', P.ownP]] : [], P.sim ? [['SaberSim Sim Dupes', P.sim]] : [],
        P.fieldI ? [['Hindsight: real field ownership', P.fieldI]] : [], P.fieldP ? [['Hindsight: real field ownership + real pairs', P.fieldP]] : []);
    for(const [name, v] of cols){ const r = SB.spearman(sub(v), realT); if(r!=null) for(const o of [out.rho, g.rho]) (o[name] || (o[name] = [])).push(r); }
    }
    const cc = sbContestCols(S, C);
    const n = nOf(C); if(!(n>0)) continue;
    const bestProj = sbSorted(S, 'Proj Score').slice(0, n).reduce((s,r)=>s+(proj[r.i]||0), 0);
    const salTop = S._salTop || (S._salTop = S.sb.cols.Salary ? Uint8Array.from(sbPctl(S.sb.cols.Salary), x=>x >= 100-SB_SAL_TOP ? 1 : 0) : null);
    const played = playedResult(C), sz = sizeOf(C), sl0 = sbSlate(S, S.metrics[0] ? S.metrics[0].key : 'Proj Score');
    for(const metric of metrics){ const mk = SB.perContest(metric) ? SB.contestKey(metric, cc) : metric; if(!mk) continue; const sorted = sbSorted(S, mk);
      const run = (id, keep) => { const picks = []; for(const r of sorted){ if(picks.length>=n) break; if(keep(r.i)) picks.push(r); }
        if(!picks.length) return;
        const sc = scoreRows(picks.map(r=>rowPoints(r, sl0, C)), C, true);
        // kept small: a run holds one row per setting x contest x mode (hundreds of thousands), and no link to the
        // contest's standings, so they can be freed once the slate is done (iPad reloaded the page, Dec 12)
        add(id, {slate: slateKey, size: sz, played, picker: {n: sc.n, cost: sc.cost, pay: sc.pay, top1: sc.top1, top01: sc.top01, copies: sc.copies, heavy: sc.heavy, known: sc.known,
          proj: picks.reduce((s,r)=>s+(proj[r.i]||0), 0) * n/picks.length, projBest: bestProj}}); };
      // each limit alone, and again keeping only the pool's top 30% by salary (near the cap: NBA, Dec 11)
      for(const sal of [false, true]){ const ok = sal && salTop ? i=>salTop[i] : sal ? null : ()=>true; if(!ok) continue; const tag = sal ? '|s' : '|'; // ids are always metric|pred|limit|sal
        run(metric+'|-|'+tag, ok);
        for(const k of ['own','ownP','sim','real']){ const v = P[k]; if(!v) continue; for(const L of SB_LIMITS) run(metric+'|'+k+'|'+L+tag, i=>v[i] <= L && ok(i)); }
        // limits that grow with the field: L copies per 1,000 entries, never under 1
        const fld = C.std.entries.length;
        for(const k of ['own','sim']){ const v = P[k]; if(!v) continue; for(const L of SB_PER_K){ const t = Math.max(1, L*fld/1000); run(metric+'|'+k+'K|'+L+tag, i=>v[i] <= t && ok(i)); } }
        // break up pairs: no lineup with any of the top K pairs by lift, or of the top K high-owned unpaired pairs
        for(const K of SB_BREAK_K){ const hl = pp.brk.lift.hold[K], ho = pp.brk.own.hold[K];
          if(pp.brk.lift.pairs.length >= K) run(metric+'|brkL|'+K+tag, i=>!hl[i] && ok(i));
          if(pp.brk.own.pairs.length >= K) run(metric+'|brkO|'+K+tag, i=>!ho[i] && ok(i)); } }
    }
  }
  return out;
}
/* Patterns: which pool columns set apart low-dupe lineups that did well. One contest per slate (the biggest field,
   where dupes matter). Every pool lineup gets its real copies, points and finish; "did well" = a top 1% finish,
   "low dupe" = at most SB_LOW copies. Columns are turned into percentiles within the slate's pool (100 = highest value)
   so slates compare. Post-game columns (Actual) are left out. Returns sums per group and, per column, how often the
   top / bottom 10% of the pool by it were low-dupe top 1% finishes. */
const SB_LOW = 5;
const SB_GROUPS = ['lowWin','highWin','lowRest','highRest'];
function sbPctl(v){ const idx = []; for(let i=0;i<v.length;i++) if(!isNaN(v[i])) idx.push(i); idx.sort((a,b)=>v[a]-v[b]);
  const out = new Float64Array(v.length).fill(NaN), n = idx.length; for(let s=0;s<n;){ let e = s; while(e+1<n && v[idx[e+1]]===v[idx[s]]) e++; const p = n>1 ? (s+e)/2/(n-1)*100 : 50; for(let q=s;q<=e;q++) out[idx[q]] = p; s = e+1; } return out; }
// SaberSim's per-contest columns, for the added contest whose name is closest to this contest (one set per slate)
const SB_STATS = [['roi','ROI'], ['dupes','Sim Dupes'], ['win','Win Rate'], ['cash','Cash Rate'], ['sd','ROI StDev']];
function sbContestCols(S, C){
  const cs = S.sb.contests; if(!cs.length || !C) return null;
  const w = words(C.name); let best = cs[0], bs = -1;
  for(const c of cs){ let k = 0; for(const x of words(c.name)) if(w.has(x)) k++; if(k > bs){ bs = k; best = c; } }
  return best;
}
function sbColumns(S, C){
  const out = [], perContest = new Set(); for(const c of S.sb.contests) for(const [st] of SB_STATS) if(c[st]) perContest.add(c[st]);
  for(const [k, v] of Object.entries(S.sb.cols)){ if(/^actual$/i.test(k) || perContest.has(k)) continue; let lo = Infinity, hi = -Infinity; for(const x of v){ if(!isNaN(x)){ if(x<lo) lo=x; if(x>hi) hi=x; } } if(hi > lo) out.push([k, v]); }
  const cc = sbContestCols(S, C); if(cc) for(const [st, name] of SB_STATS) if(cc[st]) out.push(['Your contest: '+name, S.sb.cols[cc[st]]]);
  if(S.own && C){ const p = PC.projCopies(S.sb, S.ent, S.own, C.std.entries.length); if(p) out.push(['Predicted copies (ownership)', p]); }
  return out;
}
function sbPatterns(S, C){
  const R = sbReal(S, C), n = S.sb.rows.length, field = C.std.entries.length, cut = Math.max(1, Math.floor(field*0.01));
  const grp = new Array(n), counts = {lowWin:0, highWin:0, lowRest:0, highRest:0};
  for(let i=0;i<n;i++){ const p = R.pts[i]; if(!Number.isFinite(p)){ grp[i] = null; continue; } const rk = DC.rankFor(p, C.A.desc), win = rk!=null && rk<=cut, low = R.copies[i] <= SB_LOW;
    grp[i] = (low ? 'low' : 'high')+(win ? 'Win' : 'Rest'); counts[grp[i]]++; }
  const cols = {};
  for(const [k, v] of sbColumns(S, C)){ const pc = sbPctl(v), sums = {lowWin:0, highWin:0, lowRest:0, highRest:0}, ns = {lowWin:0, highWin:0, lowRest:0, highRest:0};
    const dec = {top:{n:0, low:0, lowWin:0}, bot:{n:0, low:0, lowWin:0}};
    for(let i=0;i<n;i++){ const g = grp[i], x = pc[i]; if(!g || isNaN(x)) continue; sums[g] += x; ns[g]++;
      const d = x >= 90 ? dec.top : x <= 10 ? dec.bot : null; if(d){ d.n++; if(g[0]==='l'){ d.low++; if(g==='lowWin') d.lowWin++; } } }
    cols[k] = {sums, ns, dec}; }
  return {counts, cols, contest: C.name, field};
}
// every pool lineup with its real result in one contest, for the CSV download (top `limit` by projection + every top 1% finish)
function sbLineupRows(S, C, limit){
  const R = sbReal(S, C), field = C.std.entries.length, cut = Math.max(1, Math.floor(field*0.01)), cols = sbColumns(S, C), names = S.ent.idName;
  const keep = new Set(sbSorted(S, 'Proj Score').slice(0, limit||2000).map(r=>r.i)), out = [];
  for(const r of S.sb.rows){ const p = R.pts[r.i], rk = Number.isFinite(p) ? DC.rankFor(p, C.A.desc) : null;
    if(!keep.has(r.i) && !(rk!=null && rk<=cut)) continue;
    out.push({players: r.ids.map(id=>names.get(id) || id), copies: R.copies[r.i], points: p, rank: rk, finishPct: rk==null ? null : rk/field*100, top1: rk!=null && rk<=cut, vals: cols.map(([, v])=>v[r.i])}); }
  return {cols: cols.map(([k])=>k), slots: S.sb.slots, rows: out};
}
// parsed from the right: some column names contain '|' (SaberSim's "Small Slate | 1k-10k" ratings)
const sbComboOf = id => { const p = id.split('|'), s = p.pop(), lim = p.pop(), pred = p.pop(), metric = p.join('|'); return {metric, pred: pred==='-' ? null : pred, limit: lim==='' ? null : Number(lim), sal: s==='s'}; };

/* Dupe cap comparison (Find best settings): the defaults with "max projected copies" at each of these values. */
const DUPE_CAPS = [20, 10, 5, 3, 2, 1];
const api = {SB_PER_K, SB_BREAK_K, SB_BETAS, SB_PRED_BASE, sbPoolPairs, sbFieldPreds, sbPairAcc, sbPairCheck, sbColumns, SB_SAL_TOP, sbContestCols, sbPatterns, sbLineupRows, sbPctl, SB_LOW, SB_GROUPS, sbDupeStudy, sbComboOf, sbReal, sbPreds, sbSimColumn, SB_LIMITS, SB_BUCKETS, SB_CALIB_TOP, prepareSaberSim, sbSlate, sbRules, SB_GRID, sbGrid, sbColumnStats, DUPE_CAPS, HEAVY, fieldCopies, PLAIN, plainRules, seDefaults, SE_SPORT, isSE, seOpts, gridFor, GAMES, gamesGroup, METHODS, slateAgg, aggStats, looSlates, scoreOf, holdout, GRID_KEYS, gridSize, MIN_SALS, GRIDS, gridStd, SIZES, sizeOf, playedOf: playedResult, parseSet, scoreSet, slotsPoints, GRID, grid, ruleId, metricOf, leaveOneOut, BASE, SPORT, CLASSIC, defaults, ruleKey, fmtOf, maxEntries, prepareSlate, prepareContest, slimContest, lineupPoints, runSlate, summarize, wins, money};
if(isNode) module.exports = api; else root.BacktestCore = api;
})(typeof window!=='undefined' ? window : globalThis);
