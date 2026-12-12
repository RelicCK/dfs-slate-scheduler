/* SaberSim files: lineup pool and projections exports, read for the Backtest's SaberSim analysis (no DOM).
   Loaded by backtest.html, picker.html (ledger) and tests/sabersim-tests.js.

   Pool export (lineups_<site>_<sport>_<type>_<date>.csv): the roster columns (DraftKings showdown CPT + 5 FLEX with
   their own captain IDs; FanDuel "MVP - 1.5X Points" + AnyFLEX, IDs like 137700-85671), a blank column, then per lineup:
   Proj Score, 25th..99th percentile scores, Ownership (summed %), Salary, Sim Optimals, Actual, CASH, Geomean, ratings
   per contest type (Large/Small Slate | field size, Single Game), Saber Score, and for every contest added in SaberSim
   "<contest> ROI / Sim Dupes / Win Rate / Cash Rate / ROI StDev". No Top 1% column.
   Projections export: DFS ID, Name, Pos, Salary, ... DraftKings showdown lists every player twice (the captain row has
   its own ID and 1.5x salary) with "My Own"; FanDuel single game has one row per player with "MVP Own" + "AnyFLEX Own".

   A SaberSim pool parses into the same shape as a Sim Savant pool (PickerCore.parsePool), with top1 = NaN; the Backtest
   ranks it by one SaberSim column at a time (metricPool puts that column in top1, so the Picker's rules run on it).
*/
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const DCx = () => isNode ? require('./dupe-core.js') : root.DupeCore; // read when used: some pages load dupe-core after this file
const num = v => { const s = String(v==null?'':v).replace(/[%,$\s]/g,''); return s==='' ? NaN : Number(s); };
const CAP_RE = /^(CPT|MVP|CAPTAIN|STAR|PRO)\b/i;
const STATS = [['ROI','roi'], ['Sim Dupes','dupes'], ['Win Rate','win'], ['Cash Rate','cash'], ['ROI StDev','sd']];

const firstLine = text => String(text||'').slice(0, 20000).split(/\r?\n/)[0] || '';
/* A SaberSim lineup pool: SaberSim's own columns and no Sim Savant Top 1%. */
function isPool(text){ const h = firstLine(text); return !/Top\s*1\s*%/i.test(h) && /(^|,)\s*"?(Sim Optimals|Saber Score|Proj Score)"?\s*(,|$)/i.test(h) && /Geomean|Sim Optimals|Sim Dupes/i.test(h); }
/* A SaberSim projections export. */
function isProj(text){ const h = firstLine(text); return /(^|,)\s*"?DFS ID"?\s*(,|$)/i.test(h) && /(My Own|AnyFLEX Own|Saber Total|SS Proj)/i.test(h); }

/* Ranking columns: [column, label, higher is better]. Ownership is ranked lowest first. */
const METRIC_COLS = [['Saber Score','Saber Score',true], ['Proj Score','Projection',true], ['50th','50th pct score',true], ['75th','75th pct score',true],
  ['85th','85th pct score',true], ['95th','95th pct score',true], ['99th','99th pct score',true], ['Sim Optimals','Sim Optimals',true],
  ['Geomean','Geomean ownership (lowest first)',false], ['Geomean^','Geomean ownership (highest first)',true,'Geomean'], ['CASH','Cash rating',true], ['Single Game','Single Game rating',true],
  ['Small Slate | 100-1k','Small slate 100-1k rating',true], ['Small Slate | 1k-10k','Small slate 1k-10k rating',true],
  ['Small Slate | 10k-50k','Small slate 10k-50k rating',true], ['Small Slate | 50k+','Small slate 50k+ rating',true],
  ['Large Slate | 100-1k','Large slate 100-1k rating',true], ['Large Slate | 1k-10k','Large slate 1k-10k rating',true],
  ['Large Slate | 10k-50k','Large slate 10k-50k rating',true], ['Large Slate | 50k+','Large slate 50k+ rating',true],
  ['Ownership','Lowest ownership',false]];

function parsePool(text){
  const rows = DCx().parseCSV(text).filter(r=>r.some(c=>String(c).trim()!==''));
  if(!rows.length) throw new Error('The SaberSim pool file is empty.');
  const h = rows[0].map(x=>String(x).trim());
  let iEnd = h.findIndex(x=>x===''); const iProj = h.findIndex(x=>/^proj score$/i.test(x));
  if(iEnd<0 || (iProj>=0 && iProj<iEnd)) iEnd = iProj;
  if(!(iEnd>=2)) throw new Error('Could not find the roster columns of the SaberSim pool.');
  const slots = h.slice(0, iEnd).map(s=>CAP_RE.test(s) ? s.split(/\s/)[0].toUpperCase() : s);
  const capIdx = CAP_RE.test(h[0]) ? 0 : -1;
  const col = name => h.findIndex(x=>x.toLowerCase()===name.toLowerCase());
  const n = rows.length-1, cols = {}, out = [];
  // every numeric column after the roster, kept as one array per column
  const keep = []; for(let j=iEnd;j<h.length;j++) if(h[j]) keep.push(j);
  for(const j of keep) cols[h[j]] = new Float64Array(n).fill(NaN);
  const iOwn = col('Ownership'), iSal = col('Salary'), iP = col('Proj Score');
  for(let r=1;r<rows.length;r++){
    const x = rows[r], ids = slots.map((_,j)=>String(x[j]==null?'':x[j]).trim());
    if(ids.some(v=>v==='')) continue;
    const i = out.length;
    for(const j of keep) cols[h[j]][i] = num(x[j]);
    out.push({i, ids, top1:NaN, top01:NaN, proj: iP>=0?num(x[iP]):NaN, uniq:NaN, own: iOwn>=0?num(x[iOwn]):NaN, roi:NaN, sal: iSal>=0?num(x[iSal]):NaN});
  }
  if(!out.length) throw new Error('No complete lineups in the SaberSim pool file.');
  for(const k in cols) cols[k] = cols[k].subarray(0, out.length);
  // per-contest columns: "<contest> ROI" etc.
  const contests = new Map();
  for(const k of Object.keys(cols)){ for(const [suf, st] of STATS){ if(k.length > suf.length+1 && k.endsWith(' '+suf)){ const c = k.slice(0, -suf.length-1);
    if(st==='roi' && /StDev$/.test(k)) continue; (contests.get(c) || contests.set(c, {name:c}).get(c))[st] = k; break; } } }
  for(const c of contests.values()) if(!c.roi){ const k = c.name+' ROI'; if(cols[k]) c.roi = k; }
  return {sabersim:true, header:h, slots, capIdx, rows:out, cols, contests:[...contests.values()].filter(c=>c.roi || c.dupes)};
}

const varies = a => { let lo = Infinity, hi = -Infinity; for(const v of a){ if(isNaN(v)) continue; if(v<lo) lo=v; if(v>hi) hi=v; } return hi > lo; };
/* The ranking columns this pool has (with values that differ), plus the contest averages when contests were added. */
/* Blends: a weighted mix of several ranking columns. Each part is turned into a percentile within the pool (100 = best
   by that column's own direction), then the weighted percentiles are added. A few fixed mixes only (asked 2026-12-12:
   "weighting and combining metrics"), so the study doesn't search weights and overfit. '@c:cash' = that contest's Cash Rate. */
const BLENDS = [
  ['mix:g50p50', 'Blend: Geomean^ 50 + Projection 50', [['Geomean^', .5], ['Proj Score', .5]]],
  ['mix:g70p30', 'Blend: Geomean^ 70 + Projection 30', [['Geomean^', .7], ['Proj Score', .3]]],
  ['mix:g30p70', 'Blend: Geomean^ 30 + Projection 70', [['Geomean^', .3], ['Proj Score', .7]]],
  ['mix:g50m50', 'Blend: Geomean^ 50 + 50th pct 50', [['Geomean^', .5], ['50th', .5]]],
  ['mix:g50c50', 'Blend: Geomean^ 50 + Cash Rate 50', [['Geomean^', .5], ['@c:cash', .5]]],
  ['mix:p50c50', 'Blend: Projection 50 + Cash Rate 50', [['Proj Score', .5], ['@c:cash', .5]]],
  ['mix:gpc', 'Blend: Geomean^ + Projection + Cash Rate (1/3 each)', [['Geomean^', 1/3], ['Proj Score', 1/3], ['@c:cash', 1/3]]]];
const blendOf = key => BLENDS.find(b=>b[0]===key.split('@')[0]);
/* true when a ranking needs the contest's own SaberSim columns (resolve it per contest with contestKey) */
const perContest = key => /^@c:/.test(key) || (/^mix:/.test(key) && !key.includes('@') && blendOf(key)[2].some(([k])=>/^@c:/.test(k)));
function pctl(v){ const idx = []; for(let i=0;i<v.length;i++) if(!isNaN(v[i])) idx.push(i); idx.sort((a,b)=>v[a]-v[b]);
  const out = new Float64Array(v.length).fill(NaN), n = idx.length; for(let s=0;s<n;){ let e = s; while(e+1<n && v[idx[e+1]]===v[idx[s]]) e++; const p = n>1 ? (s+e)/2/(n-1)*100 : 50; for(let q=s;q<=e;q++) out[idx[q]] = p; s = e+1; } return out; }
function blendValues(pool, key){
  const at = key.indexOf('@'), col = at>=0 ? key.slice(at+1) : null, parts = blendOf(key)[2], out = new Float64Array(pool.rows.length);
  for(const [k, w] of parts){ let mk = k, hi;
    if(/^@c:/.test(k)){ if(!col) return out.fill(NaN); mk = col; hi = col.slice(4,6)==='hi'; } else hi = (METRIC_COLS.find(x=>x[0]===k)||[])[2] !== false;
    const v = metricValues(pool, mk), pc = pctl(hi ? v : v.map(x=>-x)); for(let i=0;i<out.length;i++) out[i] += w*pc[i]; }
  return out;
}
function metrics(pool){
  const out = [];
  for(const [k, label, hi, col] of METRIC_COLS){ const a = pool.cols[col||k]; if(a && varies(a)) out.push({key:k, label, hi}); }
  // the contest's own columns (the added contest whose name is closest; resolved per contest with contestKey)
  for(const [st, label, hi] of CONTEST_METRICS) if(pool.contests.some(c=>c[st])) out.push({key:'@c:'+st, label, hi, perContest:true});
  // blends whose parts this pool has
  const has = k => /^@c:/.test(k) ? out.some(m=>m.key===k) : out.some(m=>m.key===k);
  for(const [k, label, parts] of BLENDS) if(parts.every(([p])=>has(p))) out.push({key:k, label, hi:true, perContest: perContest(k), blend:true});
  return out;
}
const CONTEST_METRICS = [['roi','Your contest: ROI',true], ['win','Your contest: Win Rate',true], ['cash','Your contest: Cash Rate',true], ['dupes','Your contest: Sim Dupes (lowest first)',false]];
/* A per-contest metric ('@c:roi' ...) for one added SaberSim contest: a raw column key 'raw:hi|lo:<column>'. */
function contestKey(key, contest){
  if(/^mix:/.test(key)){ if(!perContest(key)) return key; const c = contestKey('@c:cash', contest); return c ? key+'@'+c : null; }
  const def = CONTEST_METRICS.find(x=>'@c:'+x[0]===key); if(!def) return key;
  const col = contest && contest[def[0]]; return col ? 'raw:'+(def[2] ? 'hi' : 'lo')+':'+col : null;
}
function metricValues(pool, key){
  const m = pool._mv || (pool._mv = new Map()); if(m.has(key)) return m.get(key);
  let v; const def = METRIC_COLS.find(x=>x[0]===key);
  if(key.startsWith('mix:')) v = blendValues(pool, key);
  else if(key.startsWith('raw:')) v = pool.cols[key.slice(7)] || new Float64Array(pool.rows.length).fill(NaN);
  else if(def && def[3]) v = metricValues(pool, def[3]);
  else if(key==='@roi' || key==='@win'){ const st = key.slice(1), cs = pool.contests.filter(c=>c[st]);
    v = new Float64Array(pool.rows.length); for(let i=0;i<v.length;i++){ let s = 0, k = 0; for(const c of cs){ const x = pool.cols[c[st]][i]; if(!isNaN(x)){ s += x; k++; } } v[i] = k ? s/k : NaN; } }
  else v = pool.cols[key] || new Float64Array(pool.rows.length).fill(NaN);
  m.set(key, v); return v;
}
/* The pool ranked by one column: a copy whose top1 is that column (negated for lower-is-better), so PickerCore.pick
   sorts and diversifies on it. Copies are kept per column. */
function metricPool(pool, key){
  const c = pool._mp || (pool._mp = new Map()); if(c.has(key)) return c.get(key);
  const def = METRIC_COLS.find(x=>x[0]===key), hi = key.startsWith('raw:') ? key.slice(4,6)==='hi' : def ? def[2] : true, v = metricValues(pool, key);
  const rows = pool.rows.map((r, i)=>({...r, top1: isNaN(v[i]) ? NaN : hi ? v[i] : -v[i]}));
  const sorted = rows.map(r=>r.top1).filter(x=>!isNaN(x)).sort((a,b)=>b-a);
  for(const r of rows){ let lo=0, hi2=sorted.length; while(lo<hi2){ const m=(lo+hi2)>>1; if(sorted[m]>r.top1) lo=m+1; else hi2=m; } r.rank = lo+1; }
  const p = {sabersim:true, metric:key, header:pool.header, slots:pool.slots, capIdx:pool.capIdx, rows, cols:pool.cols, contests:pool.contests};
  c.set(key, p); return p;
}

/* Ownership per player key -> {cpt, flex} (percent), from a SaberSim projections export.
   FanDuel (MVP Own + AnyFLEX Own) and Sim Savant-style files go through PickerCore.parseProjections. DraftKings showdown
   lists captain and flex rows under different IDs with one "My Own" column: an ID seen in the pool's captain slot is a
   captain row. pool / key: the slate's pool and player-key function (PickerCore.identity). */
function ownFn(text, pool, key, PC){
  const rows = DCx().parseCSV(text).filter(r=>r.some(c=>String(c).trim()!==''));
  const h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase());
  if(h.some(x=>/^(cpt|mvp|captain) own$/.test(x)) || h.includes('anyflex own') || h.includes('flex own') || h.includes('util own')) return PC.parseProjections(text, key);
  const iId = h.indexOf('dfs id'), iO = ['my own','adj own','own','ownership'].map(n=>h.indexOf(n)).find(i=>i>=0);
  if(iId<0 || iO==null) throw new Error('No DFS ID and My Own columns. Use the SaberSim projections export.');
  const capIds = new Set(pool && pool.capIdx===0 ? pool.rows.map(r=>r.ids[0]) : []), by = new Map();
  for(const r of rows.slice(1)){ const id = String(r[iId]||'').trim(); if(!id) continue; const v = num(r[iO]), k = key(id);
    const o = by.get(k) || {cpt:NaN, flex:NaN}; if(capIds.has(id)) o.cpt = v; else o.flex = v; by.set(k, o); }
  return k => by.get(k) || null;
}

/* Player names by DFS ID from a SaberSim projections export (for slates saved without an entries file). */
function projNames(text){
  const rows = DCx().parseCSV(text), h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase()), i = h.indexOf('dfs id'), n = h.indexOf('name');
  const out = new Map(); if(i<0 || n<0) return out;
  for(const r of rows.slice(1)){ const id = String(r[i]||'').trim(), nm = String(r[n]||'').trim(); if(id && nm) out.set(id, nm); }
  return out;
}
/* Spearman rank correlation of two equal-length arrays (NaN pairs skipped). */
function spearman(a, b){
  const idx = []; for(let i=0;i<a.length;i++) if(!isNaN(a[i]) && !isNaN(b[i])) idx.push(i);
  const n = idx.length; if(n < 3) return null;
  const rank = vals => { const o = idx.map((i,k)=>[vals[i], k]).sort((x,y)=>x[0]-y[0]), r = new Float64Array(n);
    for(let s=0;s<n;){ let e=s; while(e+1<n && o[e+1][0]===o[s][0]) e++; const avg = (s+e)/2+1; for(let q=s;q<=e;q++) r[o[q][1]] = avg; s=e+1; } return r; };
  const ra = rank(a), rb = rank(b), m = (n+1)/2; let num_ = 0, da = 0, db = 0;
  for(let k=0;k<n;k++){ const x = ra[k]-m, y = rb[k]-m; num_ += x*y; da += x*x; db += y*y; }
  return da && db ? num_/Math.sqrt(da*db) : null;
}

/* Player IDs in a SaberSim pool or projections file (for matching a file to a ledger slate). */
function fileIds(text){
  if(isPool(text)){ const p = parsePool(text); return new Set(p.rows.slice(0, 3000).flatMap(r=>r.ids)); }
  if(isProj(text)){ const rows = DCx().parseCSV(text), h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase()), i = h.indexOf('dfs id');
    return new Set(rows.slice(1).map(r=>String(r[i]||'').trim()).filter(Boolean)); }
  return null;
}


/* ---------- player pairs ----------
   The copies estimate field x product of ownership treats players as picked independently. Some pairs go together
   far more often (a captain and his teammate, a value pairing), so lineups holding them are more common than the
   product says. Pair lift = how often two players are in the same lineup / (how often each is) multiplied together;
   1 = independent, 2 = twice as often. lineups = arrays of player keys (one lineup per array, any slot). */
const PAIR_MIN = 0.02; // pairs where either player is in under 2% of lineups are too thin to judge
function pairStats(lineups){
  // players as small integers and pairs as numbers while counting (field lineups run to 100k+), strings only at the end
  const N = lineups.length, pc = new Map(), idx = new Map(), names = [], cnt = [], pp = new Map(), u = [];
  for(const L of lineups){ u.length = 0;
    for(const a of L){ let i = idx.get(a); if(i===undefined){ i = names.length; idx.set(a, i); names.push(a); cnt.push(0); } if(!u.includes(i)) u.push(i); }
    for(const i of u) cnt[i]++;
    for(let x=0;x<u.length;x++) for(let y=x+1;y<u.length;y++){ const a = u[x], b = u[y], k = a < b ? a*1048576+b : b*1048576+a; pp.set(k, (pp.get(k)||0)+1); } }
  names.forEach((a, i)=>pc.set(a, cnt[i]));
  const pairs = new Map(), share = a => (pc.get(a)||0)/Math.max(1, N);
  for(const [k, n] of pp){ const p = names[Math.floor(k/1048576)], q = names[k%1048576], a = p < q ? p : q, b = p < q ? q : p, e = N*share(a)*share(b);
    pairs.set(a+'\t'+b, {a, b, n, exp: e, lift: (n + 0.5)/(e + 0.5)}); }
  return {N, players: pc, share, pairs, lift(a, b){ const k = a < b ? a+'\t'+b : b+'\t'+a, x = pairs.get(k); if(x) return x.lift; const e = N*share(a)*share(b); return 0.5/(e + 0.5); }};
}
const pairKey = (a, b) => a < b ? a+'\t'+b : b+'\t'+a;
// the pool's lineups as player keys (captain and flex share a key)
function poolLineups(pool, key){ return pool.rows.map(r=>r.ids.map(key)); }
/* Pairs most worth breaking up, from the pool's pair lift and projected ownership (own(key) -> {cpt, flex} in %):
   kind 'lift' = pairs that go together more than their ownership says, ranked by the extra share of the field
   expected to hold both (own_a x own_b x (lift - 1)); kind 'own' = high-owned pairs that are NOT often paired
   (pool lift <= 1), ranked by own_a x own_b. Without projections, pool shares stand in for ownership. */
function breakPairs(st, own, kind, K){
  const o = a => { const w = own ? own(a) : null; return w ? ((w.cpt||0) + (w.flex||0))/100 : st.share(a); };
  const out = [];
  for(const x of st.pairs.values()){ if(st.share(x.a) < PAIR_MIN || st.share(x.b) < PAIR_MIN) continue;
    const oo = o(x.a)*o(x.b);
    if(kind==='lift'){ if(x.lift > 1) out.push({...x, ownA: o(x.a), ownB: o(x.b), score: oo*(x.lift-1), together: oo*x.lift}); }
    else if(x.lift <= 1) out.push({...x, ownA: o(x.a), ownB: o(x.b), score: oo, together: oo*x.lift}); }
  out.sort((a,b)=>b.score-a.score || a.a.localeCompare(b.a));
  return K ? out.slice(0, K) : out;
}
// per pool row: does it hold any of these pairs (1 = yes)
function holdsPairs(lineups, pairs){
  const set = new Set(pairs.map(p=>pairKey(p.a, p.b)));
  return Uint8Array.from(lineups, L=>{ const u = [...new Set(L)]; for(let i=0;i<u.length;i++) for(let j=i+1;j<u.length;j++) if(set.has(pairKey(u[i], u[j]))) return 1; return 0; });
}
/* Pair-aware factor per pool row: product over the lineup's pairs of lift^beta (lift clamped 0.25..4). Multiply the
   ownership-predicted copies by it. beta = 1 is the second-order correction; the pool is built to pair players, so
   a smaller beta guards against its pairings being stronger than the field's. */
const PAIR_BETA = 0.75; // NBA showdown study, 38 slates (Dec 11): best 0.75-1 overall, 0.5 in large GPPs
function pairFactor(lineups, st, beta){
  const b = beta==null ? PAIR_BETA : beta;
  return Float64Array.from(lineups, L=>{ const u = [...new Set(L)]; let s = 0;
    for(let i=0;i<u.length;i++) for(let j=i+1;j<u.length;j++) s += Math.log(Math.min(4, Math.max(0.25, st.lift(u[i], u[j]))));
    return Math.exp(b*s); });
}
const api = {BLENDS, perContest, PAIR_MIN, PAIR_BETA, pairStats, pairKey, poolLineups, breakPairs, holdsPairs, pairFactor, contestKey, CONTEST_METRICS, projNames, isPool, isProj, parsePool, metrics, metricValues, metricPool, ownFn, spearman, fileIds, METRIC_COLS};
if(isNode) module.exports = api; else root.SaberSimCore = api;
})(typeof window!=='undefined' ? window : globalThis);
