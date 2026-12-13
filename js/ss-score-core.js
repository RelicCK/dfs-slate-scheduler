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
   - When the pool runs out of lineups before N, the tolerance loosens (+5, +10, +20, +40 points, then no caps) and the
     walk starts again from the top, keeping the picks made so far. Each step is reported.
   Identity, entries file parsing and the upload file come from picker-core.js. */
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;
const PC = isNode ? require('./picker-core.js') : root.PickerCore;
const CAP_SLOTS = ['CPT','MVP','CAPTAIN','STAR','PRO'];
const num = v => { const s = String(v==null?'':v).replace(/[%,$\s]/g,''); return s==='' ? NaN : Number(s); };
const DEFAULTS = {tol: 5, minCap: 5, uniques: 1, lowFirst: false};
const LOOSEN = [5, 10, 20, 40, Infinity]; // extra points added to the tolerance, step by step

const findScore = h => h.findIndex(x=>/savant\s*score/i.test(x));
function hasScore(text){ const rows = DC.parseCSV(String(text||'').split(/\r?\n/).slice(0,1).join('\n')); return findScore((rows[0]||[]).map(x=>String(x).trim())) >= 0; }

/* Pool: {header, slots, capIdx, scoreCol, rows:[{i, ids, score, proj, sal, raw, rank}]}. Throws with a plain message. */
function parsePool(text){
  const rows = DC.parseCSV(text).filter(r=>r.some(c=>String(c).trim()!==''));
  if(!rows.length) throw new Error('The pool file is empty.');
  const h = rows[0].map(x=>String(x).trim());
  const iS = findScore(h);
  if(iS<0) throw new Error('No "Savant Score" column in this file. Export the lineup pool from Sim Savant with the Savant Score column showing.');
  let iProj = h.findIndex(x=>/^proj/i.test(x));
  if(iProj<0){ // roster columns = the leading columns that hold IDs in the first row
    iProj = 0; const r1 = rows[1] || []; while(iProj < h.length && iProj !== iS && /^[\d-]+$/.test(String(r1[iProj]||'').trim()) && h[iProj]!=='') iProj++; }
  const slots = h.slice(0, iProj);
  if(slots.length<2) throw new Error('Could not find the roster columns (CPT / FLEX or positions) before "Proj".');
  const capIdx = CAP_SLOTS.includes(slots[0].toUpperCase()) ? 0 : -1;
  const iSal = h.findIndex(x=>/^salary$/i.test(x)), iTop1 = h.findIndex(x=>/^top\s*1\s*%/i.test(x)), iOwn = h.findIndex(x=>/^own/i.test(x));
  const out = [];
  for(let r=1;r<rows.length;r++){
    const x = rows[r], ids = slots.map((_,j)=>String(x[j]==null?'':x[j]).trim());
    if(ids.some(v=>v==='')) continue;
    out.push({i:out.length, ids, score:num(x[iS]), proj: iProj<h.length ? num(x[iProj]) : NaN, sal: iSal>=0 ? num(x[iSal]) : NaN,
      top1: iTop1>=0 ? num(x[iTop1]) : NaN, own: iOwn>=0 ? num(x[iOwn]) : NaN, raw:x});
  }
  if(!out.length) throw new Error('No complete lineups in the pool file.');
  if(!out.some(r=>!isNaN(r.score))) throw new Error('The "'+h[iS]+'" column is empty.');
  return {header:h, slots, capIdx, scoreCol:h[iS], rows:out};
}

// sorted pool (best first) and rank of every row (1 = best; competition ranking)
function order(pool, lowFirst){
  const sgn = lowFirst ? -1 : 1, v = r => isNaN(r.score) ? -Infinity : sgn*r.score;
  const s = pool.rows.slice().sort((a,b)=>v(b)-v(a) || a.i-b.i);
  let prev = null, rk = 0; s.forEach((r, k)=>{ const x = v(r); if(x!==prev){ rk = k+1; prev = x; } r.rank = rk; });
  return s;
}

/* Pool shares: {player: Map key -> share 0..1, cpt: Map key -> share (showdown)} */
function poolShares(pool, key){
  const pl = new Map(), cp = new Map(), n = pool.rows.length;
  for(const r of pool.rows){ const seen = new Set(r.ids.map(key)); for(const k of seen) pl.set(k, (pl.get(k)||0)+1);
    if(pool.capIdx===0){ const c = key(r.ids[0]); cp.set(c, (cp.get(c)||0)+1); } }
  for(const m of [pl, cp]) for(const [k, c] of m) m.set(k, c/n);
  return {player: pl, cpt: cp};
}

/* pool, ent (parsed entries or null), opt {n, tol (points), minCap (%), uniques, lowFirst}.
   Returns {picks, key, how, shares, steps:[{tol, picked}], short, tolUsed} */
function pick(pool, ent, opt){
  const o = Object.assign({}, DEFAULTS, opt||{}), N = Math.max(0, Math.floor(o.n||0));
  const id = PC.identity(pool, ent), key = id.key, shares = poolShares(pool, key);
  const sorted = order(pool, o.lowFirst), size = pool.slots.length, maxShared = size - Math.max(0, Math.floor(o.uniques||0));
  const keysOf = new Map(); for(const r of pool.rows) keysOf.set(r.i, [...new Set(r.ids.map(key))]);
  const capKey = r => pool.capIdx===0 ? key(r.ids[0]) : null;
  const plC = new Map(), cpC = new Map(), picks = [], taken = new Set(), sets = [], exact = new Set(), steps = [];
  const mc = Math.max(0, Number(o.minCap)||0)/100;
  const limit = (share, t) => t===Infinity ? Infinity : Math.max(1, Math.floor(N*Math.max(mc, share + t/100) + 1e-9));
  const sig = r => (pool.capIdx===0 ? key(r.ids[0])+'|' : '')+r.ids.slice(pool.capIdx===0 ? 1 : 0).map(key).sort().join(',');
  const tols = [o.tol, ...LOOSEN.map(x=>x===Infinity ? Infinity : o.tol + x)];
  let tolUsed = o.tol;
  for(const t of tols){
    if(picks.length >= N) break;
    const before = picks.length; tolUsed = t;
    for(const r of sorted){
      if(picks.length >= N) break;
      if(taken.has(r.i) || isNaN(r.score)) continue;
      const ks = keysOf.get(r.i);
      if(ks.some(k=>(plC.get(k)||0)+1 > limit(shares.player.get(k)||0, t))) continue;
      const c = capKey(r); if(c!==null && (cpC.get(c)||0)+1 > limit(shares.cpt.get(c)||0, t)) continue;
      const sg = sig(r); if(exact.has(sg)) continue; // never the exact same lineup twice
      if(maxShared < size){ const st = new Set(ks); let bad = false;
        for(const p of sets){ let k = 0; for(const x of p) if(st.has(x)) k++; if(k > maxShared){ bad = true; break; } }
        if(bad) continue; }
      picks.push(r); taken.add(r.i); sets.push(ks); exact.add(sg);
      for(const k of ks) plC.set(k, (plC.get(k)||0)+1);
      if(c!==null) cpC.set(c, (cpC.get(c)||0)+1);
    }
    steps.push({tol: t, picked: picks.length - before});
  }
  return {picks, key, how: id.how, shares, steps, tolUsed, short: Math.max(0, N - picks.length), n: N};
}

/* Exposure rows: [{key, name, pool, picks, diff, poolCpt, picksCpt, diffCpt}] in % (0..100), sorted by pool share. */
function exposure(pool, ent, res){
  const key = res.key, n = res.picks.length || 1, names = new Map();
  const label = id => ent && ent.idName && ent.idName.get(id) || null;
  for(const r of pool.rows) for(const id of r.ids){ const k = key(id); if(!names.has(k) || (!names.get(k).real && label(id))) names.set(k, {name: label(id) || id, real: !!label(id)}); }
  const pc = new Map(), cc = new Map();
  for(const r of res.picks){ for(const k of new Set(r.ids.map(key))) pc.set(k, (pc.get(k)||0)+1); if(pool.capIdx===0){ const c = key(r.ids[0]); cc.set(c, (cc.get(c)||0)+1); } }
  const sd = pool.capIdx===0;
  return [...res.shares.player.keys()].map(k=>{
    const pP = res.shares.player.get(k)*100, mP = (pc.get(k)||0)/n*100;
    const row = {key:k, name: (names.get(k)||{}).name || k, pool: pP, picks: mP, diff: mP-pP, count: pc.get(k)||0};
    if(sd){ row.poolCpt = (res.shares.cpt.get(k)||0)*100; row.picksCpt = (cc.get(k)||0)/n*100; row.diffCpt = row.picksCpt-row.poolCpt; row.countCpt = cc.get(k)||0; }
    return row; }).sort((a,b)=>b.pool-a.pool || b.picks-a.picks);
}

/* Plain picks CSV (no entries file): the pool's roster headers, the picks' IDs, then Savant Score. */
function picksCSV(pool, res){
  return DC.toCSV([[...pool.slots, pool.scoreCol, 'Rank'], ...res.picks.map(r=>[...r.ids, isNaN(r.score) ? '' : r.score, r.rank])])+'\r\n';
}

const api = {DEFAULTS, LOOSEN, hasScore, parsePool, order, poolShares, pick, exposure, picksCSV};
if(isNode) module.exports = api; else root.SsScoreCore = api;
})(typeof window!=='undefined' ? window : globalThis);
