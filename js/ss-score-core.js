/* Savant Score Picker: calculation core (no DOM). Loaded by ss-score.html and by tests/ss-score-tests.js.

   Picks N lineups from a Sim Savant lineup pool export (about 10,000 lineups) in "Savant Score" order, highest first
   (ties: file order), while keeping every player's exposure close to his exposure across the whole pool:
   - Pool share of a player = share of pool lineups holding him (captain or flex). Showdown captains also have their own
     pool share (share of pool lineups with him at captain), tracked separately.
   - A lineup is skipped when taking it would put any player over max(1, floor(N x max(min cap, pool share + tolerance)))
     picks, or (showdown) its captain over the same with his captain pool share. Min cap (default 5%, person's ask
     2026-12-13) lets a player who is rare in the pool still reach 5% of the picks.
   - Every pick differs from every other pick by at least U players (ignoring slots; a captain swap of the same
     players counts as 0 different).
   - Only the pool's top depth% (default 25%) by Savant Score is used until the last step.
   - When the pool runs out of lineups before N, the tolerance loosens (+5, +10, +20, +40 points, then no caps) and the
     walk starts again from the top, keeping the picks made so far. Each step is reported.
   Classic (no captain slot; person's rule 2026-12-13): no tolerance or min cap. Every player gets the same flat cap:
   the average pool share of the pool's 3 most-exposed players (editable, classicCap %). The cap loosens the same way
   (+5, +10, +20, +40 points, then none), but only after the walk has dug to 2.5 x depth (default top 25%) at the full
   cap (showdown loosens first, see schedule); order and no exact copies are unchanged.
   NHL classic (Dec 17, CL_SETS): no player cap, 2 players different, the pool's top 500 re-picked by P90 (repick).
   Classic slates with 5+ games (Dec 19, person chose the friend's rule for every sport): one flat cap = 2 x the top
   player's pool share (bigMult), Savant Score order, 1 different; the sport's own classic rule (above) stays for 1-4 games
   and when the game count is unknown (opt.games 0).
   NBA classic (Dec 20, 43-slate backtest; person said yes): 1-4 game slates (and unknown game counts) cap each player at
   his own pool share +5 points (clShare, clTol; min cap 5%, loosening adds points as usual), Savant order, 1 different.
   NHL classic (Dec 20, 23-slate head-to-head passed in both modes; person said yes): the NHL rule (2 different, top 500
   re-picked by P90) plus a hard 50% cap for every player (clHard) on 1-4 game and unknown slates; loosening adds points.
   NFL classic (Dec 20, person chose): Zachariah Branch (9.4% pool share, 0.7% projected own) reached 48% of the picks
   under the 2x top share flat cap, because a flat cap treats a rare player like the chalk and Savant Score loves cheap
   leverage. On top of the flat cap (every slate, 5+ games too) each player is also held to his own pool share x clPer
   (2; min cap 5%, a player may always reach his pool share; loosening adds points to both).
   Every sport, 5+ game classic slates (Dec 20, person said yes): the same per-player pool share x bigPer (2) on top of the
   2x top share flat cap. 1-4 game slates keep each sport's rule (NBA share +5, NHL hard 50, NFL flat + x2, others flat).
   Dec 23 (person chose "Switch both" after the shared-prizes reruns, 27 NHL and 53 NBA classic slates): both sports drop
   the 5+ game rule (bigMult 0 in their set) and play one rule on every slate, whatever the number of games:
   - NHL classic: hard 50% + 2 different + top 500 re-picked by P90 (what 1-4 game slates already had).
   - NBA classic: each player at most his own pool share x2 (clMult; min cap 5%, may always reach his pool share), 2 players
     different, Savant order, and the caps never loosen (clStop): one walk through the whole pool, which may end with fewer
     lineups than asked (short). The version that loosens failed the holdout, so the page reports a shortfall instead.
   Identity, entries file parsing and the upload file come from picker-core.js. */
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;
const PC = isNode ? require('./picker-core.js') : root.PickerCore;
const CAP_SLOTS = ['CPT','MVP','CAPTAIN','STAR','PRO'];
const num = v => { const s = String(v==null?'':v).replace(/[%,$\s]/g,''); return s==='' ? NaN : Number(s); };
/* (a pool without the column is ranked by file order, see parsePool) */
const DEFAULTS = {tol: 0, mult: 1.5, minCap: 5, uniques: 1, lowFirst: false, depth: 10, classicCap: 0, // classicCap 0 = auto (avg of the top 3 pool shares)
  noPlayerCap: false, cptCap: 'same', cptTol: 10, // showdown captains: 'same' = the player rule, 'share' = captain pool share + cptTol points
  clShare: false, clTol: 5, clHard: 0, clPer: 0, // clPer > 0: classic per-player cap = pool share x clPer, alongside the flat/hard cap (NFL 2)
  // clHard > 0: classic hard cap % for every player (NHL 50), 1-4 game slates
  // classic: true = each player capped at his own pool share + clTol points (NBA), else the flat cap
  clMult: 0, clStop: false, // clMult > 0: classic, each player capped at his pool share x clMult only, no flat cap (NBA 2)
  // clStop: classic caps never loosen; one walk through the whole pool, may pick fewer than n (NBA)
  games: 0, bigGames: 5, bigMult: 2, bigPer: 2, // bigPer > 0: 5+ game slates also cap each player at pool share x bigPer
  // classic: slates with bigGames+ games use a flat cap = top player's pool share x bigMult (0 = off)
  repick: 0, // > 0: the pool's top repick lineups (Savant Score order) re-sorted by P90, the rest after them unchanged
  /* contest-size split (showdown, with an entries file): small multi-entry contests (under 5,000 estimated entries,
     PickerCore.contestGroup) get their own picks with these player / captain rules; large GPPs and single entry keep the
     rules above. sizeSplit false = one set of picks for every contest (as before).
     sMult > 0: small contests cap each player at pool share x sMult (+ sTol points) instead of the main rule's player cap;
     sUniq > 0: players different in small contests (0 = same as main); sRepick: small contests' P90 re-pick (0 = off). */
  sizeSplit: false, sNoPl: false, sCptCap: 'same', sCptTol: 10, sMult: 0, sTol: 0, sUniq: 0, sRepick: 0,
  uniqDrop: false, sUniqDrop: false}; // when lineups run out, allow 1 player different before any cap loosens (main rules / small contests)
/* Showdown cap rules per sport ("sets"); a sport not listed uses DEFAULTS. NBA (Dec 17 backtest, 67 NBA showdown slates:
   beat share x1.5 on 39/67 slates with your entries and 37/67 at contest max, holdout passed in both): no player cap,
   each captain capped at his captain pool share +10 points (same min cap and loosening). */
/* NFL (Dec 18 backtest, 44 NFL showdown slates): NBA's rule (no player cap + captain share +10) beat x1.5 in both modes and
   both holdouts, but all of its gain came from small contests (under 5,000); in large GPPs it lost (-26% vs +30% with your
   entries, 7 of 19 slates). Person chose the split: small multi-entry contests use no player cap + captain share +10,
   large GPPs and single entry keep x1.5. */
/* NBA small contests (Dec 21, 78 NBA showdown slates; person said yes): the head-to-head rule pool share x2 per player
   (captains by the same x2 rule on their captain share) + 2 players different + the pool's top 500 re-picked by P90 won
   39 of 70 slates in small contests (+30% vs +4%). Overall it beat the current rule on ROI in both modes but only 35/78
   slates at contest max and lost in large GPPs, so large GPPs and single entry keep no player cap + captain share +10. */
/* NBA small contests, Dec 25 (95 slates; person chose): when lineups run out, picks may be just 1 player different (never an
   exact copy or a captain swap) before any cap loosens; +12% / +11% vs +9% / +3% per slate (your entries / contest max). */
const SD_SETS = {NBA: {noPlayerCap: true, cptCap: 'share', cptTol: 10, sizeSplit: true, sNoPl: false, sMult: 2, sTol: 0, sCptCap: 'same', sUniq: 2, sRepick: 500, sUniqDrop: true}, NFL: {sizeSplit: true, sNoPl: true, sCptCap: 'share', sCptTol: 10}};
const sdSet = sport => SD_SETS[String(sport||'').toUpperCase()] ? String(sport).toUpperCase() : '';
const sdDefaults = sport => Object.assign({}, DEFAULTS, SD_SETS[sdSet(sport)] || {});
/* Classic rules per sport. NHL (Dec 17 backtest, 7 NHL classic slates, the first classic run where a change passed every
   check; thin, watch it forward): no player cap, every pick 2 players different from every other, the pool's top 500
   re-picked by P90 (-7% vs -52% with your entries, 6 of 7 slates; +30% vs -42% at contest max, 6 of 7; holdout passed in
   both). Other sports: one flat cap = avg pool share of the top 3, 1 different, Savant Score order. */
/* NBA (Dec 20 backtest, 43 NBA classic slates, DK+FD): each player's own pool share +5 points beat the top 3 flat cap on
   24/43 slates with your entries and 23/43 at contest max, and won the holdout in both (+73% vs +26%, +79% vs +32%).
   Applies on 1-4 game slates and unknown game counts; 5+ game slates keep the 2x top share flat cap. */
/* Dec 23: NBA = pool share x2 + 2 different, never loosen, on every slate (was share +5, and 2x top share on 5+ games);
   NHL = hard 50% on every slate (was 2x top share on 5+ games). See the top of the file. */
const CL_SETS = {NHL: {noPlayerCap: false, clHard: 50, uniques: 2, repick: 500, bigMult: 0}, NBA: {clMult: 2, uniques: 2, clStop: true, bigMult: 0}, NFL: {clPer: 2}};
const clSet = sport => CL_SETS[String(sport||'').toUpperCase()] ? String(sport).toUpperCase() : '';
const clDefaults = sport => Object.assign({}, DEFAULTS, CL_SETS[clSet(sport)] || {});
const LOOSEN = [5, 10, 20, 40, Infinity]; // extra points added to the tolerance, step by step
/* Walk steps [{x: loosening points, d: % of the pool}], the last one {x: Infinity, d: 100} (no limit, anywhere).
   Showdown, loosen before digging (PR 141): top D/2 at +0/+5/+10, then top D at +10/+20/+40.
   Classic, dig before loosening (person, Dec 19): the caps stay as they are while the walk goes down to the pool's top
   CLASSIC_DIG x D % (default 10% -> 25%), then they loosen +5/+10/+20/+40 inside that depth. A pass at one cap over the
   top 5%, then 10%, then 25% picks the same lineups as one pass over the top 25%, so classic starts with that one pass. */
const CLASSIC_DIG = 2.5;
function schedule(D, classic){
  D = D > 0 && D < 100 ? D : 100;
  let s;
  if(classic){ const g = Math.min(100, D*CLASSIC_DIG); s = [0, 5, 10, 20, 40].map(x=>({x, d: g})); }
  else if(D >= 100) s = [{x: 0, d: 100}, {x: 5, d: 100}];
  else s = [[0, D/2], [5, D/2], [10, D/2], [10, D], [20, D], [40, D]].map(([x, d])=>({x, d}));
  s.push({x: Infinity, d: 100});
  return s;
}

/* The same steps, but "players different" goes down to 1 right after the first step, before any cap loosens (u = players
   different in that step). */
const dropUniq = steps => [steps[0], ...steps.map(s=>({...s, u: 1}))];

const findScore = h => h.findIndex(x=>/savant\s*score/i.test(x));
const head = text => (DC.parseCSV(String(text||'').split(/\r?\n/).slice(0,1).join('\n'))[0]||[]).map(x=>String(x).trim());
// a Sim Savant pool export: a Savant Score column, or the usual Sim Savant columns (IterScore / Top 1%) after Proj
function hasScore(text){ const h = head(text); return findScore(h) >= 0 || (h.some(x=>/^proj/i.test(x)) && h.some(x=>/^(iterscore|top\s*1\s*%)/i.test(x))); }
/* An older Sim Savant pool (sorted by Top 1%), not a Savant Score export: no Savant Score column and the Top 1% column
   filled in. Savant Score exports leave Top 1% empty (all 100 saved in the ledger on Dec 17); older pools have it on
   every row ("Top 1% (displayed)"). Such a pool would rank by Top 1%, so it must stay out of the Savant Score backtest. */
function isTop1Pool(text){
  const rows = DC.parseCSV(String(text||'').split(/\r?\n/).slice(0, 201).join('\n')), h = (rows[0]||[]).map(x=>String(x).trim());
  if(findScore(h) >= 0) return false;
  const j = h.findIndex(x=>/^top\s*1\s*%/i.test(x)); if(j<0) return false;
  const data = rows.slice(1).filter(r=>r.some(c=>String(c).trim()!=='')); if(!data.length) return false;
  return data.filter(r=>!isNaN(num(r[j]))).length >= data.length/2;
}

/* Pool: {header, slots, capIdx, scoreCol, rows:[{i, ids, score, proj, sal, raw, rank}]}. Throws with a plain message. */
function parsePool(text){
  const rows = DC.parseCSV(text).filter(r=>r.some(c=>String(c).trim()!==''));
  if(!rows.length) throw new Error('The pool file is empty.');
  const h = rows[0].map(x=>String(x).trim());
  let iS = findScore(h);
  /* No Savant Score column (Sim Savant's export of 2026-12-13 leaves it out): the file comes sorted by Savant Score,
     best first (NFL DK LAC@LV: row order tracks Proj / P90, Spearman -0.53), so file order is the Savant Score order. */
  const byFile = iS < 0;
  if(byFile && !h.some(x=>/^proj/i.test(x))) throw new Error('No "Savant Score" column and this doesn\'t look like a Sim Savant lineup pool export.');
  let iProj = h.findIndex(x=>/^proj/i.test(x));
  if(byFile) iS = -1;
  if(iProj<0){ // roster columns = the leading columns that hold IDs in the first row
    iProj = 0; const r1 = rows[1] || []; while(iProj < h.length && iProj !== iS && /^[\d-]+$/.test(String(r1[iProj]||'').trim()) && h[iProj]!=='') iProj++; }
  const slots = h.slice(0, iProj);
  if(slots.length<2) throw new Error('Could not find the roster columns (CPT / FLEX or positions) before "Proj".');
  const capIdx = CAP_SLOTS.includes(slots[0].toUpperCase()) ? 0 : -1;
  const iSal = h.findIndex(x=>/^salary$/i.test(x)), iTop1 = h.findIndex(x=>/^top\s*1\s*%/i.test(x)), iOwn = h.findIndex(x=>/^own/i.test(x)), iP90 = h.findIndex(x=>/^p90$/i.test(x));
  const out = [];
  for(let r=1;r<rows.length;r++){
    const x = rows[r], ids = slots.map((_,j)=>String(x[j]==null?'':x[j]).trim());
    if(ids.some(v=>v==='')) continue;
    out.push({i:out.length, ids, score: byFile ? NaN : num(x[iS]), proj: iProj<h.length ? num(x[iProj]) : NaN, sal: iSal>=0 ? num(x[iSal]) : NaN,
      top1: iTop1>=0 ? num(x[iTop1]) : NaN, own: iOwn>=0 ? num(x[iOwn]) : NaN, p90: iP90>=0 ? num(x[iP90]) : NaN, raw:x});
  }
  if(!out.length) throw new Error('No complete lineups in the pool file.');
  if(byFile) for(const r of out) r.score = out.length - r.i; // file order: first row scores highest
  if(!byFile && !out.some(r=>!isNaN(r.score))) throw new Error('The "'+h[iS]+'" column is empty.');
  return {header:h, slots, capIdx, scoreCol: byFile ? 'File order' : h[iS], byFile, hasP90: out.some(r=>!isNaN(r.p90)), rows:out};
}

// sorted pool (best first) and rank of every row (1 = best; competition ranking)
function order(pool, lowFirst){
  const sgn = lowFirst ? -1 : 1, v = r => isNaN(r.score) ? -Infinity : sgn*r.score;
  const s = pool.rows.slice().sort((a,b)=>v(b)-v(a) || a.i-b.i);
  let prev = null, rk = 0; s.forEach((r, k)=>{ const x = v(r); if(x!==prev){ rk = k+1; prev = x; } r.rank = rk; });
  return s;
}
/* The walk order: the sorted pool, with its top K re-sorted by P90 (highest first; blank last; ties keep Savant order) and
   the rest after them unchanged (the Savant backtest's "top K re-picked by P90"). Ranks stay the Savant Score ranks. */
function walkOrder(pool, lowFirst, repick){
  const s = order(pool, lowFirst), K = Math.min(s.length, Math.max(0, Math.floor(Number(repick)||0)));
  if(!K || !pool.hasP90) return s;
  const v = r => isNaN(r.p90) ? -Infinity : r.p90, top = s.slice(0, K).map((r, k)=>({r, k})).sort((a,b)=>(v(b.r)-v(a.r)) || a.k-b.k).map(x=>x.r);
  return top.concat(s.slice(K));
}

/* Pool shares: {player: Map key -> share 0..1, cpt: Map key -> share (showdown)} */
function poolShares(pool, key){
  const pl = new Map(), cp = new Map(), n = pool.rows.length;
  for(const r of pool.rows){ const seen = new Set(r.ids.map(key)); for(const k of seen) pl.set(k, (pl.get(k)||0)+1);
    if(pool.capIdx===0){ const c = key(r.ids[0]); cp.set(c, (cp.get(c)||0)+1); } }
  for(const m of [pl, cp]) for(const [k, c] of m) m.set(k, c/n);
  return {player: pl, cpt: cp};
}

/* Most lineups (of N) a player may be in, at tolerance t (points; classic: the flat cap %).
   Small N (few lineups): plain floor(N x cap) can sit far below the pool share (N 3, player in 82% of the pool,
   tol 5: floor(2.6) = 2 of 3), so a showdown player may always reach his pool share rounded up, and the classic
   flat cap rounds to the nearest lineup (60% of 3 = 2, not 1). From ~20 lineups on this changes nothing. Never below 1. */
function capCount(N, share, t, classic, mc, mult){
  if(t===Infinity) return Infinity;
  if(classic) return Math.max(1, Math.round(N*t/100 - 1e-9));
  const m = mult > 0 ? mult : 1; // showdown cap = pool share x mult + t points (default x1.5 + 0, Dec 14 backtest)
  return Math.max(1, Math.ceil(N*share - 1e-9), Math.floor(N*Math.max(mc||0, share*m + t/100) + 1e-9));
}

/* Classic flat cap in %: average pool share of the n (default 3) most-exposed players, times mult. */
function flatCap(shares, n, mult){
  const v = [...shares.player.values()].sort((a,b)=>b-a).slice(0, n||3);
  return v.length ? v.reduce((a,b)=>a+b, 0)/v.length*100*(mult||1) : 100;
}
/* Classic slate big enough for the 5+ game rule (Dec 19): games known and >= bigGames, rule on (bigMult > 0). */
const bigSlate = (o, classic) => !!classic && Number(o.bigMult) > 0 && (Number(o.games)||0) >= (Number(o.bigGames)||5);

/* pool, ent (parsed entries or null), opt {n, tol (points), minCap (%), uniques, lowFirst, depth (% of pool)}.
   Classic: the steps' tol is the flat cap % in use. Returns {picks, key, how, shares, steps:[{tol, picked}], short,
   tolUsed, classic, autoCap, cap} */
function pick(pool, ent, opt){
  const o = Object.assign({}, DEFAULTS, opt||{}), N = Math.max(0, Math.floor(o.n||0));
  // classic 5+ game slate: flat cap 2x the top player's pool share, Savant Score order, 1 different (the friend's rule)
  const big = bigSlate(o, pool.capIdx!==0);
  if(big){ o.noPlayerCap = false; o.uniques = 1; o.repick = 0; o.clStop = false; }
  const id = PC.identity(pool, ent), key = id.key, shares = poolShares(pool, key);
  const sorted = walkOrder(pool, o.lowFirst, o.repick), repickUsed = o.repick > 0 && !!pool.hasP90, size = pool.slots.length, uniq0 = Math.max(0, Math.floor(o.uniques||0));
  let maxShared = size - uniq0;
  const keysOf = new Map(); for(const r of pool.rows) keysOf.set(r.i, [...new Set(r.ids.map(key))]);
  const capKey = r => pool.capIdx===0 ? key(r.ids[0]) : null;
  const plC = new Map(), cpC = new Map(), picks = [], taken = new Set(), sets = [], exact = new Set(), steps = [];
  const mc = Math.max(0, Number(o.minCap)||0)/100;
  const classic = pool.capIdx!==0, autoCap = classic ? (big ? flatCap(shares, 1, Number(o.bigMult)) : flatCap(shares)) : NaN;
  const mult = Number(o.mult) > 0 ? Number(o.mult) : 1;
  /* no player cap (classic too) and/or, showdown, captains by captain share + cptTol (+ the step's loosening points) */
  const noPl = !!o.noPlayerCap;
  /* classic hard cap for every player (NHL, Dec 20): clHard %, not on 5+ games; a typed cap (classicCap) still wins */
  const clHard = classic && !big && !noPl && !o.clShare && !(Number(o.clMult) > 0) && Number(o.clHard) > 0 ? Math.min(100, Number(o.clHard)) : 0;
  const cap = classic ? (Number(o.classicCap) > 0 ? Math.min(100, Number(o.classicCap)) : clHard || autoCap) : NaN;
  /* classic per-player cap (NBA, Dec 20): pool share + clTol points, min cap 5% (the backtest's share+5), not on 5+ games */
  const clSh = classic && !big && !noPl && !!o.clShare, clTol = Math.max(0, Number(o.clTol)||0), clMc = DEFAULTS.minCap/100;
  /* classic per-player cap (NBA, Dec 23): pool share x clMult, min cap 5% (the backtest's share*2), not under the 5+ game rule */
  const clMult = classic && !big && !noPl && !clSh && Number(o.clMult) > 0 ? Number(o.clMult) : 0, clStop = classic && !!o.clStop;
  /* classic per-player x clPer (NFL, Dec 20) on top of the flat / hard cap, every slate; the step's loosening points too */
  const perM = big ? Number(o.bigPer) : Number(o.clPer), clPer = classic && !noPl && !clSh && !clMult && perM > 0 ? perM : 0;
  const limit = (share, t) => clSh ? capCount(N, share, t, false, clMc, 1) : clMult ? capCount(N, share, t, false, clMc, clMult)
    : clPer ? Math.min(capCount(N, share, t, true, mc, mult), capCount(N, share, t - base, false, clMc, clPer)) : capCount(N, share, t, classic, mc, mult);
  const cptShare = !classic && o.cptCap==='share', cptTol = Math.max(0, Number(o.cptTol)||0);
  const plLimit = (share, t) => noPl ? Infinity : limit(share, t);
  const cpLimit = (share, t) => t===Infinity ? Infinity : cptShare ? capCount(N, share, cptTol + (t - base), false, mc, 1) : noPl ? Infinity : limit(share, t);
  const sig = r => (pool.capIdx===0 ? key(r.ids[0])+'|' : '')+r.ids.slice(pool.capIdx===0 ? 1 : 0).map(key).sort().join(',');
  const base = clSh ? clTol : clMult ? 0 : classic ? cap : o.tol;
  const D = o.depth > 0 && o.depth < 100 ? o.depth : 100;
  /* Loosen before digging: the walk first stays in the pool's top half-depth (default 5%) while the tolerance loosens
     +5, +10; only then the full depth (default 10%) with +10, +20, +40; the last step (no limit) may go anywhere.
     BUF@GB Dec 13, 44 picks: one 25% depth at tolerance 5 took ranks 1,568 and 2,291 (salary 44,800) before loosening;
     this way max rank 486 with the same biggest overs. 34 saved pools, 44 picks: median max rank 1,267 -> 493. */
  const plain = clStop ? [{x: 0, d: 100}] : schedule(D, classic), uniqDrop = !!o.uniqDrop && !clStop && uniq0 > 1;
  const sched = (uniqDrop ? dropUniq(plain) : plain).map(({x, d, u})=>({t: base + x, d, u}));
  let tolUsed = base;
  for(const {t, d, u} of sched){
    if(picks.length >= N) break;
    if(u) maxShared = Math.max(maxShared, size - u);
    const before = picks.length; tolUsed = t;
    const deep = d >= 100 ? sorted.length : Math.min(sorted.length, Math.max(N, Math.ceil(sorted.length*d/100)));
    for(let q=0; q<deep; q++){ const r = sorted[q];
      if(picks.length >= N) break;
      if(taken.has(r.i) || isNaN(r.score)) continue;
      const ks = keysOf.get(r.i);
      if(!noPl && ks.some(k=>(plC.get(k)||0)+1 > plLimit(shares.player.get(k)||0, t))) continue;
      const c = capKey(r); if(c!==null && (cpC.get(c)||0)+1 > cpLimit(shares.cpt.get(c)||0, t)) continue;
      const sg = sig(r); if(exact.has(sg)) continue; // never the exact same lineup twice
      if(maxShared < size){ const st = new Set(ks); let bad = false;
        for(const p of sets){ let k = 0; for(const x of p) if(st.has(x)) k++; if(k > maxShared){ bad = true; break; } }
        if(bad) continue; }
      picks.push(r); taken.add(r.i); sets.push(ks); exact.add(sg);
      for(const k of ks) plC.set(k, (plC.get(k)||0)+1);
      if(c!==null) cpC.set(c, (cpC.get(c)||0)+1);
    }
    steps.push({tol: t, depth: d, uniq: u||Math.max(1, uniq0), picked: picks.length - before});
  }
  return {picks, key, how: id.how, shares, steps, tolUsed, short: Math.max(0, N - picks.length), n: N, classic, autoCap, cap, minCap: mc*100, mult,
    base, noPlayerCap: noPl, cptCap: cptShare ? 'share' : 'same', cptTol, uniques: Math.max(1, Math.floor(o.uniques||1)), repick: repickUsed ? Math.floor(o.repick) : 0,
    repickMissed: o.repick > 0 && !pool.hasP90, big, games: Number(o.games)||0, bigGames: Number(o.bigGames)||5, bigMult: Number(o.bigMult)||0,
    uniqDrop, clShare: clSh, clTol, clHard, clPer, clMult, clStop};
}

/* Cap in % of the picks for a player (or captain) with this pool share (0..1), at the last tolerance the walk used
   (after any loosening); null when the last step had no limit. */
function capPct(res, share, forCpt){
  const t = res.tolUsed, N = res.n; if(t===Infinity || !(N > 0)) return null;
  if(!res.classic && forCpt && res.cptCap==='share') return Math.min(100, capCount(N, share||0, (res.cptTol||0) + (t - (res.base||0)), false, (res.minCap||0)/100, 1)/N*100);
  if(res.noPlayerCap) return null;
  if(res.clShare) return Math.min(100, capCount(N, share||0, t, false, DEFAULTS.minCap/100, 1)/N*100);
  if(res.clMult) return Math.min(100, capCount(N, share||0, t, false, DEFAULTS.minCap/100, res.clMult)/N*100);
  if(res.clPer) return Math.min(100, Math.min(capCount(N, share||0, t, true, 0, 1), capCount(N, share||0, t - (res.base||0), false, DEFAULTS.minCap/100, res.clPer))/N*100);
  return Math.min(100, capCount(N, share||0, t, res.classic, (res.minCap||0)/100, res.mult)/N*100);
}

/* Exposure rows: [{key, name, pool, picks, diff, cap, poolCpt, picksCpt, diffCpt, capCpt}] in % (0..100), sorted by pool share. */
function exposure(pool, ent, res){
  const key = res.key, n = res.picks.length || 1, names = new Map();
  const label = id => ent && ent.idName && ent.idName.get(id) || null;
  for(const r of pool.rows) for(const id of [...r.ids].reverse()){ const k = key(id); if(!names.has(k) || (!names.get(k).real && label(id))) names.set(k, {name: label(id) || id, real: !!label(id)}); }
  const pc = new Map(), cc = new Map();
  for(const r of res.picks){ for(const k of new Set(r.ids.map(key))) pc.set(k, (pc.get(k)||0)+1); if(pool.capIdx===0){ const c = key(r.ids[0]); cc.set(c, (cc.get(c)||0)+1); } }
  const sd = pool.capIdx===0;
  return [...res.shares.player.keys()].map(k=>{
    const pP = res.shares.player.get(k)*100, mP = (pc.get(k)||0)/n*100;
    const row = {key:k, name: (names.get(k)||{}).name || k, pool: pP, picks: mP, diff: mP-pP, count: pc.get(k)||0, cap: capPct(res, res.shares.player.get(k))};
    if(sd){ row.poolCpt = (res.shares.cpt.get(k)||0)*100; row.picksCpt = (cc.get(k)||0)/n*100; row.diffCpt = row.picksCpt-row.poolCpt; row.countCpt = cc.get(k)||0; row.capCpt = capPct(res, res.shares.cpt.get(k)||0, true); }
    return row; }).sort((a,b)=>b.pool-a.pool || b.picks-a.picks);
}

/* Classic: the position each player is listed under. posOf(id) = the site's position text ("PG/SG", "PG/G/UTIL") or ''.
   Roster slots that take several positions (FLEX, UTIL; G and F when the roster has PG) don't count. A player with several
   positions goes under the first one, so nobody is listed twice; one without a known position goes under the slot he fills
   most in the pool. Returns {groups: position labels in roster order, of: Map player key -> {pos, all: "PG/SG"}}. */
function positions(pool, key, posOf){
  const up = v => String(v||'').toUpperCase().split('/').map(x=>x.trim()).filter(Boolean);
  const hoops = pool.slots.some(s=>up(s).includes('PG'));
  const wide = x => /FLEX$|^(UTIL|UT)$/.test(x) || (hoops && (x==='G' || x==='F'));
  const slots = pool.slots.map(s=>up(s).filter(x=>!wide(x))), order = [...new Set(slots.flat())];
  const def = order.find(x=>x==='DEF' || x==='DST'); // defenses: FanDuel lists them as "D"
  const fix = x => def && !order.includes(x) && /^(D|DEF|DST)$/.test(x) ? def : x;
  const seen = new Map(), idOf = new Map();
  for(const r of pool.rows) r.ids.forEach((id, j)=>{ const k = key(id); if(!idOf.has(k)) idOf.set(k, new Set()); idOf.get(k).add(id);
    const p = slots[j].join('/'); if(p){ const m = seen.get(k) || new Map(); m.set(p, (m.get(p)||0)+1); seen.set(k, m); } });
  const of = new Map();
  for(const [k, ids] of idOf){
    let all = []; for(const id of ids){ all = [...new Set(up(posOf && posOf(id)).map(fix).filter(x=>!wide(x)))]; if(all.length) break; }
    if(!all.length && seen.has(k)) all = [[...seen.get(k)].sort((a,b)=>b[1]-a[1])[0][0]];
    of.set(k, all.length ? {pos: all[0], all: all.join('/')} : {pos: 'Other', all: ''});
  }
  const at = p => { const i = order.indexOf(p.split('/')[0]); return p==='Other' ? 1e6 : i<0 ? 1e5 : i; };
  return {groups: [...new Set([...of.values()].map(x=>x.pos))].sort((a,b)=>at(a)-at(b)), of};
}

/* Rules for small contests under the size split: the main rules with the small player / captain cap settings. */
function smallOpt(o){ const s = {noPlayerCap: !!o.sNoPl, cptCap: o.sCptCap==='share' ? 'share' : 'same', cptTol: Math.max(0, Number(o.sCptTol)||0), repick: Math.max(0, Math.floor(Number(o.sRepick)||0)), uniqDrop: !!o.sUniqDrop};
  if(Number(o.sMult) > 0){ s.mult = Number(o.sMult); s.tol = Math.max(0, Number(o.sTol)||0); } // own player cap: pool share x sMult
  if(Number(o.sUniq) > 0) s.uniques = Math.floor(Number(o.sUniq));
  return Object.assign({}, o, s); }
/* Contest-size split. Needs a showdown pool, an entries file and opt.sizeSplit; else null (one pick for everything).
   Returns {groups: [{key: 'main'|'small', only(entry), n, res}], contests: [{contestId, name, fee, entries, size, group, rule}]}.
   'main' = large GPPs (5,000+ or no size in the name) + single entry, with the main rules; 'small' = multi-entry
   contests under 5,000 with smallOpt. Each group is picked on its own (n = its entries), so the same lineup may sit in a
   small and a large contest; the upload file hands each group's picks to its own entries (fewest-entry contests first). */
function pickBySize(pool, ent, opt){
  const o = Object.assign({}, DEFAULTS, opt||{});
  if(!ent || !ent.entries || !o.sizeSplit || pool.capIdx!==0) return null;
  const grp = e => PC.contestGroup(e), small = e => grp(e)==='small', main = e => !small(e);
  const contests = new Map();
  for(const e of ent.entries){ const k = String(e.contestId || e.contest); let c = contests.get(k);
    if(!c){ const g = grp(e); c = {contestId: e.contestId, name: e.contest, fee: e.fee, entries: 0, size: PC.contestSize(e), group: g, rule: g==='small' ? 'small' : 'main'}; contests.set(k, c); }
    c.entries++; }
  const nS = ent.entries.filter(small).length, nM = ent.entries.length - nS;
  const groups = [{key: 'main', only: main, n: nM, res: nM ? pick(pool, ent, {...o, n: nM}) : null},
    {key: 'small', only: small, n: nS, res: nS ? pick(pool, ent, {...smallOpt(o), n: nS}) : null}];
  return {groups, contests: [...contests.values()].sort((a, b)=>(a.rule===b.rule ? 0 : a.rule==='small' ? 1 : -1) || (b.size||0)-(a.size||0) || b.entries-a.entries)};
}

/* Every player's projected ownership, worked out from the pool file alone. The export has only each lineup's summed Own, but
   thousands of sums over ~50-400 players pin down each player's number (least squares; showdown captains separately, their
   ownerships adding up to 100%). On saved pools it reproduces every lineup's Own to the rounding (0.07 points) and matches
   the projections files. null when the pool has no Own column or too few lineups. Returns own(player key, captain?) in %. */
function poolOwn(pool, key){
  const sd = pool.capIdx===0, ix = new Map(), rows = [], y = [];
  for(const r of pool.rows){ if(isNaN(r.own)) continue;
    rows.push(r.ids.map((id, j)=>{ const k = (sd && j===0 ? 'c|' : 'f|')+key(id); if(!ix.has(k)) ix.set(k, ix.size); return ix.get(k); })); y.push(r.own); }
  const n = ix.size; if(!n || rows.length < n*2) return null;
  const mu = y.reduce((a,b)=>a+b, 0)/y.length/pool.slots.length, M = Array.from({length:n}, ()=>new Float64Array(n+1));
  rows.forEach((q, i)=>{ const v = y[i]-mu*q.length; for(const a of q){ const m = M[a]; for(const b of q) m[b]++; m[n] += v; } });
  for(let i=0;i<n;i++) M[i][i] += 1e-3; // players always used together have no single answer: stay near the average
  if(sd){ const c = [...ix].filter(x=>x[0][0]==='c').map(x=>x[1]); for(const a of c){ for(const b of c) M[a][b] += 10; M[a][n] += 10*(100-mu*c.length); } }
  for(let i=0;i<n;i++){ let p = i; for(let j=i+1;j<n;j++) if(Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]];
    for(let j=i+1;j<n;j++){ const f = M[j][i]/M[i][i]; if(f) for(let k=i;k<=n;k++) M[j][k] -= f*M[i][k]; } }
  const s = new Float64Array(n); for(let i=n-1;i>=0;i--){ let v = M[i][n]; for(let k=i+1;k<n;k++) v -= M[i][k]*s[k]; s[i] = v/M[i][i]; }
  // an Own column that isn't the sum of its players' ownerships can't be split up
  let off = 0; rows.forEach((q, i)=>{ off += Math.abs(q.reduce((a, k)=>a+s[k]+mu, 0)-y[i]); }); if(!(off/rows.length < 1)) return null;
  return (k, cpt) => { const i = ix.get((sd && cpt ? 'c|' : 'f|')+k); return i===undefined ? NaN : s[i]+mu; };
}
/* Projected dupes: other entries expected to hold exactly this lineup. Field size x the players' ownerships multiplied
   together is right for the pool as a whole but far too low for the lineups picked here (Dec 25 check, NBA showdown, 20
   picks: 2.0 projected, 11.6 real): other people play the same top Savant lineups. So the rate also depends on the
   lineup's Savant Score rank. Fitted (Poisson) on the saved Savant pools + contest standings, your own entries left out:
     dupes = field x exp(b0 + b1 p + b2 L + b3 L^2 + b4 p L),  p = log10(product of ownerships), L = log10(rank)
   Checked on slates left out of the fit, average of 150 picks within 2x of the real average: NBA showdown 98% of 132
   contests, NFL showdown 100% of 116, NBA classic 85% of 105, NFL classic 78% of 18, NHL classic 100% of 51 (nearly no
   dupes); 20 picks: 84%, 79%, 64%, 78%, 94%. Other showdown sports use NBA + NFL together (CFB and NHL showdown, not in that
   fit: 16 of 16). Other classic sports: no estimate (CFB classic didn't fit). */
const DUPE_FIT = {sd: {NBA: [-2.6763, 0.595, -0.33, -0.4182, -0.0803], NFL: [-2.0739, 0.9732, -0.2339, -0.24, -0.0075], '': [-1.2592, 1.1201, -0.7177, -0.31, -0.1568]},
  cl: {NBA: [-2.5821, 0.9781, -0.5606, -0.1602, 0.0017], NFL: [-1.265, 1.2497, -1.0726, -0.1327, -0.1315], NHL: [-4.668, 0.3651, -0.605, -0.1778, -0.0009]}};
/* Returns rate(row) = projected dupes per entry in the field (x field size = dupes), or null when it can't be estimated. */
function dupeRate(pool, key, sport){
  const sd = pool.capIdx===0, F = DUPE_FIT[sd ? 'sd' : 'cl'], b = F[String(sport||'').toUpperCase()] || F[''];
  if(!b) return null; const own = poolOwn(pool, key); if(!own) return null;
  const rank = new Map(); { let prev = null, rk = 0; pool.rows.filter(r=>!isNaN(r.score)).sort((x, z)=>z.score-x.score || x.i-z.i).forEach((r, k)=>{ if(r.score!==prev){ rk = k+1; prev = r.score; } rank.set(r.i, rk); }); } // highest score = 1, also when picking lowest first
  return r => { const L = Math.log10(rank.get(r.i) || pool.rows.length); let p = 0;
    r.ids.forEach((id, j)=>{ const v = own(key(id), sd && j===0); p += Math.log10(Math.max(0.1, v > 0 ? v : 0)/100); });
    return Math.min(1, Math.exp(b[0] + b[1]*p + b[2]*L + b[3]*L*L + b[4]*p*L)); };
}

/* Plain picks CSV (no entries file): the pool's roster headers, the picks' IDs, then Savant Score. */
function picksCSV(pool, res){
  return DC.toCSV([[...pool.slots, ...(pool.byFile ? [] : [pool.scoreCol]), 'Rank'], ...res.picks.map(r=>[...r.ids, ...(pool.byFile ? [] : [isNaN(r.score) ? '' : r.score]), r.rank])])+'\r\n';
}

const api = {dropUniq, poolOwn, dupeRate, schedule, CLASSIC_DIG, bigSlate, DEFAULTS, SD_SETS, sdSet, sdDefaults, CL_SETS, clSet, clDefaults, walkOrder, LOOSEN, flatCap, capPct, capCount, hasScore, isTop1Pool, parsePool, order, poolShares, pick, exposure, positions, picksCSV, smallOpt, pickBySize};
if(isNode) module.exports = api; else root.SsScoreCore = api;
})(typeof window!=='undefined' ? window : globalThis);
