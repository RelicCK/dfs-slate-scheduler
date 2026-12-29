/* Lineup Picker: calculation core (no DOM). Loaded by picker.html and by tests/picker-tests.js.

   Picks N lineups from a Sim Savant lineup pool with the rules the backtests settled on:
   - Priority: "Top 1%" descending. Ties: "Top 0.1%" descending, then pool file order.
     Option sortBy 'top01' puts Top 0.1% first (ties Top 1%); 'roi' sorts by Sim Savant ROI.
   - Captain cap (showdown only): no captain in more than round(N x cap%) lineups.
   - Player cap: no player in more than round(N x cap%) lineups (captain or flex, counted once).
   - Uniques by player: every pair of picked lineups differs by at least U players, ignoring
     slots, so a captain/flex swap of the same 6 players counts as 0 different.
     Equivalent: shared players <= roster size - U.
   - Optional captain field floor (cptField, off by default): a captain's cap is raised to at least
     cptField x his projected captain ownership (1 = the field's %), so a 50%-owned captain can go to 50%
     even with a 25% cap. Needs the projections file; your own Max % and the field rule still apply on top.
   - Optional Uniqueness floor (off by default; the NFL backtest found floors don't help).
   - Optional ownership caps (off by default), mainly for classic: ownSum = keep only the X% of the pool with the lowest
     summed ownership (Sim Savant's Own column, else the projections file); ownProd = the same by the players' ownerships
     multiplied together (needs the projections file; showdown uses CPT own for the captain). A pool percentile rather
     than a raw number, so one value means the same on a 2-game and a 10-game slate.
   Greedy: walk the sorted pool, take each lineup that breaks no rule, stop at N.
   Rounding is round-half-to-even (52.5 -> 52), matching the backtest scripts.

   Player identity: names from the DraftKings entries file's player list when given
   (so a captain and his flex ID are one player). Without it, a showdown captain ID is
   mapped to the flex ID by the site's constant offset (auto-detected), or used as-is
   when captain and flex share IDs (FanDuel).
*/
(function(root){
'use strict';
const DC = (typeof module!=='undefined' && module.exports) ? require('./dupe-core.js') : root.DupeCore;
const SOC = (typeof module!=='undefined' && module.exports) ? require('./soccer.js') : root.Soccer;
const CAP_SLOTS = ['CPT','MVP','CAPTAIN','STAR','PRO'];
const num = v => { const s = String(v==null?'':v).replace(/[%,$\s]/g,''); return s==='' ? NaN : Number(s); };
const roundHalfEven = x => { const f = Math.floor(x), d = x-f; if(Math.abs(d-0.5) < 1e-9) return f%2===0 ? f : f+1; return Math.round(x); };
const norm = s => String(s||'').trim().toLowerCase();

function parsePool(text){
  const rows = DC.parseCSV(text).filter(r=>r.some(c=>String(c).trim()!==''));
  if(!rows.length) throw new Error('The pool file is empty.');
  const h = rows[0].map(x=>String(x).trim());
  const col = re => h.findIndex(x=>re.test(x));
  const iTop1 = col(/^top\s*1\s*%/i);
  if(iTop1<0) throw new Error('No "Top 1%" column found. Is this a Sim Savant lineup pool export?');
  let iProj = col(/^proj/i); if(iProj<0) iProj = Math.min(iTop1, h.length);
  const slots = h.slice(0, iProj);
  if(slots.length<2) throw new Error('Could not find the roster columns before "Proj".');
  const capIdx = CAP_SLOTS.includes(slots[0].toUpperCase()) ? 0 : -1;
  const iTop01 = col(/^top\s*0?\.1\s*%/i), iUniq = col(/^uniqueness/i), iOwn = col(/^own/i), iRoi = col(/^roi/i), iSal = col(/^salary$/i);
  const out = [];
  for(let r=1;r<rows.length;r++){
    const x = rows[r], ids = slots.map((_,j)=>String(x[j]==null?'':x[j]).trim());
    if(ids.some(v=>v==='')) continue;
    out.push({i:out.length, ids, top1:num(x[iTop1]), top01: iTop01>=0?num(x[iTop01]):NaN, proj:num(x[iProj]),
      uniq: iUniq>=0?num(x[iUniq]):NaN, own: iOwn>=0?num(x[iOwn]):NaN, roi: iRoi>=0?num(x[iRoi]):NaN, sal: iSal>=0?num(x[iSal]):NaN, raw:x});
  }
  if(!out.length) throw new Error('No complete lineups in the pool file.');
  // rank by Top 1% (competition "min" ranking) for the "worst pick rank" readout
  const sorted = out.map(r=>r.top1).filter(v=>!isNaN(v)).sort((a,b)=>b-a);
  for(const r of out){ let lo=0, hi=sorted.length; while(lo<hi){ const m=(lo+hi)>>1; if(sorted[m]>r.top1) lo=m+1; else hi=m; } r.rank = lo+1; }
  return {header:h, slots, capIdx, rows:out};
}

function parseEntries(text){
  const rows = DC.parseCSV(text);
  if(!rows.length) throw new Error('The entries file is empty.');
  const h = rows[0].map(x=>String(x).trim());
  const iId = h.findIndex(x=>/^entry[\s_]*id$/i.test(x));
  if(iId<0) throw new Error('No "Entry ID" column. Use the DraftKings entries CSV (Lineups > Edit Entries > Export) or the FanDuel entries upload template.');
  const iFee = h.findIndex(x=>/^entry[\s_]*fee$/i.test(x));
  const iName = h.findIndex(x=>/^contest[\s_]*name$/i.test(x)), iCid = h.findIndex(x=>/^contest[\s_]*id$/i.test(x));
  const s0 = (iFee>=0?iFee:Math.max(iId,iName,iCid))+1; let s1 = s0; while(s1<h.length && h[s1]!=='') s1++;
  const slots = h.slice(s0, s1);
  const entries = [];
  for(let r=1;r<rows.length;r++){ const x=rows[r]; const id=String(x[iId]||'').trim(); if(/^\d+$/.test(id)) entries.push({id, contest: iName>=0?x[iName]:'', contestId: iCid>=0?x[iCid]:'', fee: iFee>=0?x[iFee]:'', cells:x}); }
  // player list. DraftKings: "Name (id)" cell followed by Name, ID, Roster Position.
  // FanDuel: "id:Name" cell ("Player ID + Player Name") followed by Id.
  const idName = new Map(), idPos = new Map();
  for(const x of rows) for(let j=0;j+1<x.length;j++){
    const c = String(x[j]).trim();
    const m = /^(.+?) \((\d+)\)(?: \([^()]*\))*$/.exec(c); // "Name (id)", or "Name (id) (LOCKED)" after lock
    if(m && j+2<x.length && String(x[j+2]).trim()===m[2]){ idName.set(m[2], String(x[j+1]).trim() || m[1].trim()); idPos.set(m[2], String(x[j+3]||'').trim()); continue; }
    const f = /^(\d+-\d+):(.+)$/.exec(c);
    if(f && String(x[j+1]).trim()===f[1]){ idName.set(f[1], f[2].trim()); idPos.set(f[1], String(x[j+2]||'').trim()); }
  }
  const site = /^entry_id$/i.test(h[iId]) ? 'FD' : 'DK';
  return {site, header:h, head:h.slice(0,s0), slots, entries, idName, idPos};
}

/* Returns id -> player key. */
function identity(pool, ent){
  const names = ent && ent.idName && ent.idName.size ? ent.idName : null;
  if(names){
    const all = new Set(pool.rows.flatMap(r=>r.ids));
    const known = [...all].filter(id=>names.has(id)).length;
    if(known/all.size > 0.98) return {how:'names', key: id => names.has(id) ? 'n:'+norm(names.get(id)) : 'id:'+id};
  }
  if(pool.capIdx===0){
    const flex = new Set(pool.rows.flatMap(r=>r.ids.slice(1)));
    const caps = pool.rows.map(r=>r.ids[0]);
    if(caps.filter(c=>flex.has(c)).length/caps.length > 0.9) return {how:'shared IDs', key: id=>'id:'+id};
    const capsN = caps.map(Number), flexN = new Set([...flex].map(Number));
    for(let k=1;k<=200;k++){
      if(pool.rows.some(r=>r.ids.slice(1).map(Number).includes(Number(r.ids[0])-k))) continue;
      if(capsN.filter(c=>flexN.has(c-k)).length/capsN.length > 0.9){
        const capSet = new Set(caps);
        return {how:'captain ID offset '+k, key: id => 'id:'+(capSet.has(id) && !flex.has(id) ? String(Number(id)-k) : id)};
      }
    }
  }
  return {how:'IDs', key: id=>'id:'+id};
}

// pool sort orders (missing values last, ties by file order)
const dsc = k => (a,b) => (isNaN(b[k])?-1e9:b[k])-(isNaN(a[k])?-1e9:a[k]);
const SORTS = {
  top1: (a,b)=>dsc('top1')(a,b) || dsc('top01')(a,b) || a.i-b.i,
  top01: (a,b)=>dsc('top01')(a,b) || dsc('top1')(a,b) || a.i-b.i,
  roi: (a,b)=>dsc('roi')(a,b) || dsc('top1')(a,b) || a.i-b.i,
};
/* Ownership of every pool row: summed % and log of the product of the players' ownerships (as fractions).
   A player missing from the projections, or projected at 0, counts as 0.1%. Kept on the pool per projections. */
const OWN_MIN = 0.1;
function ownStats(pool, key, own){
  const m = pool._ownMemo || (pool._ownMemo = new Map()), k0 = own || null;
  let st = m.get(k0); if(st) return st;
  const sum = new Float64Array(pool.rows.length), prod = new Float64Array(pool.rows.length);
  const hasCol = pool.rows.some(r=>!isNaN(r.own));
  pool.rows.forEach((r, i)=>{ let s = 0, lp = 0, ok = !!own;
    r.ids.forEach((id, j)=>{ const w = own ? own(key(id)) : null; let v = w ? (j===0 && pool.capIdx===0 ? w.cpt : w.flex) : NaN;
      if(!(v > 0)) v = OWN_MIN; s += v; lp += Math.log(v/100); });
    sum[i] = hasCol ? (isNaN(r.own) ? NaN : r.own) : own ? s : NaN; prod[i] = ok ? lp : NaN; });
  st = {sum, prod}; if(m.size > 4) m.clear(); m.set(k0, st); return st; // the Picker page parses the projections again on every change
}
// the value at the pct-th percentile (lowest first) of a list; rows at or under it are kept
function pctCut(vals, pct){ const v = [...vals].filter(x=>!isNaN(x)).sort((a,b)=>a-b); if(!v.length) return null; return v[Math.max(0, Math.min(v.length-1, Math.ceil(v.length*pct/100)-1))]; }
const pctOn = v => v!=null && v!=='' && !isNaN(v) && Number(v)>0 && Number(v)<100;
/* Projected copies of every pool row in a contest of `field` entries (see the dupe cap in pick): field x product of the
   players' projected ownerships. null without projections. */
function projCopies(pool, ent, own, field){
  if(typeof own!=='function' || !(field>0)) return null;
  const key = identity(pool, ent).key, st = ownStats(pool, key, own);
  return Float64Array.from(st.prod, lp => isNaN(lp) ? NaN : field*Math.exp(lp));
}

// Quality floor default: % of the 10th-best Top 1% a pick must reach (see pick)
const QUALITY_RANK = 10; // quality floor reference: the 10th-best Top 1% in the pool (one or two outliers at the top don't count)
const QUALITY = 60; // 25 in PR 62; 60 after MIN@LAC DK (50 lineups reached rank 2,123 at 38% of the best)
function pick(pool, ent, opt){
  const o = Object.assign({n:20, capPct:35, playerPct:90, uniques:2, uFloor:0, minSal:0, sortBy:'top1', limits:null, fieldPlus:null, fieldMult:null, fieldFloor:5, cptField:null, own:null}, opt||{});
  // identity, sort order and per-row player keys don't depend on the options: kept on the pool for repeat runs (Backtest search)
  const memo = pool._memo || (pool._memo = new Map()); // ent -> {idf, ps}
  let mm = memo.get(ent||null); if(!mm){ mm = {idf: identity(pool, ent), ps: new Map(), pid: new Map()}; memo.set(ent||null, mm); }
  const idf = mm.idf, key = idf.key, size = pool.slots.length;
  const N = Math.max(1, Math.floor(o.n));
  // capN: max lineups per captain as a count (single-entry captain rule); overrides capPct when set
  const CC = Number(o.capN)>0 ? Math.floor(Number(o.capN)) : Math.max(1, roundHalfEven(N*o.capPct/100)), PC = Math.max(1, roundHalfEven(N*o.playerPct/100));
  const maxShared = size - Math.max(0, Math.floor(o.uniques)); let curShared = maxShared;
  // per-player limits: your own max % (CPT and total), and optionally "field ownership + N points".
  // Limits round down, so a player never goes over the % you set.
  const lim = pct => Math.max(0, Math.floor(N*pct/100 + 1e-9));
  const on = v => v!=null && v!=='' && !isNaN(v) && typeof o.own==='function';
  const plus = on(o.fieldPlus) ? Number(o.fieldPlus) : null, mult = on(o.fieldMult) ? Number(o.fieldMult) : null;
  const floor = (o.fieldFloor!=null && o.fieldFloor!=='' && !isNaN(o.fieldFloor)) ? Number(o.fieldFloor) : 0;
  // field rule: the lower of field + points and field x multiple, but never below the floor (so 0%-owned players aren't banned)
  // and never below 1 lineup: with only a few lineups (single entry) a % floor rounds down to 0 and would ban most players
  const fieldCap = w => { let c = Infinity; if(plus!=null) c = Math.min(c, w+plus); if(mult!=null) c = Math.min(c, w*mult); return c===Infinity ? null : Math.max(c, floor); };
  const cf = on(o.cptField) && Number(o.cptField)>0 ? Number(o.cptField) : null;
  // caps in two parts: the rule caps (captain / player cap, field rule) that may be loosened when they would otherwise
  // force a weak lineup, and your own Max % (incl. 0% fades), which are never loosened
  const capMemo = new Map(), totMemo = new Map();
  const capParts = k => { if(!capMemo.has(k)){ let c = CC, u = Infinity; const L = o.limits && o.limits[k];
      if(cf!=null){ const w = o.own(k); if(w && !isNaN(w.cpt)) c = Math.max(c, Math.min(N, roundHalfEven(N*w.cpt*cf/100))); }
      if(L && L.cpt!=null && L.cpt!=='') u = lim(L.cpt);
      if(plus!=null || mult!=null){ const w = o.own(k); if(w && !isNaN(w.cpt)) c = Math.min(c, Math.max(1, lim(fieldCap(w.cpt)))); }
      capMemo.set(k,[c,u]); } return capMemo.get(k); };
  const totParts = k => { if(!totMemo.has(k)){ let c = PC, u = Infinity; const L = o.limits && o.limits[k];
      if(L && L.total!=null && L.total!=='') u = lim(L.total);
      if(plus!=null || mult!=null){ const w = o.own(k); if(w){ const t = (isNaN(w.cpt)?0:w.cpt)+(isNaN(w.flex)?0:w.flex); c = Math.min(c, Math.max(1, lim(fieldCap(t)))); } }
      totMemo.set(k,[c,u]); } return totMemo.get(k); };
  const capFor = k => Math.min(...capParts(k)), totFor = k => Math.min(...totParts(k));
  const sortBy = SORTS[o.sortBy] ? o.sortBy : 'top1', so = pool._sorted || (pool._sorted = {});
  const sorted = so[sortBy] || (so[sortBy] = pool.rows.slice().sort(SORTS[sortBy]));
  // Uniqueness floor and min salary (a lineup with no salary in the file is kept)
  const ms = Number(o.minSal)||0;
  // ownership caps: pool percentiles (a lineup with no value, e.g. product without projections, is kept)
  let sumCut = null, prodCut = null, OS = null;
  if(pctOn(o.ownSum) || pctOn(o.ownProd)){
    OS = ownStats(pool, key, typeof o.own==='function' ? o.own : null);
    if(pctOn(o.ownSum)) sumCut = pctCut(OS.sum, Number(o.ownSum));
    if(pctOn(o.ownProd)) prodCut = pctCut(OS.prod, Number(o.ownProd));
  }
  // max projected copies (dupe cap): a lineup's expected copies in a contest of dupeField entries = field x the product of
  // its players' ownerships (showdown: CPT own for the captain). Checked on 10 DK showdown contests (Nov 22-30, 2026):
  // with the real %Drafted the formula matched the real copies almost exactly (fitted factor 1.03); with the projected
  // ownership it runs a little high for the chalkiest lineups (projected 15, real ~10). SaberSim's own "Sim Dupes"
  // column tracks the same number. Needs the projections file; without one the rule is off (dupeOff).
  const dupeOn = o.maxDupes!=null && o.maxDupes!=='' && !isNaN(o.maxDupes) && Number(o.maxDupes)>0 && Number(o.dupeField)>0;
  let dupeLim = null;
  if(dupeOn && typeof o.own==='function'){ OS = OS || ownStats(pool, key, o.own); dupeLim = Math.log(Number(o.maxDupes)/Number(o.dupeField)); }
  const ownOut = r => (sumCut!=null && OS.sum[r.i] > sumCut + 1e-9) || (prodCut!=null && OS.prod[r.i] > prodCut + 1e-9) || (dupeLim!=null && OS.prod[r.i] > dupeLim + 1e-12);
  const order = o.uFloor>0 || ms>0 || sumCut!=null || prodCut!=null || dupeLim!=null ? sorted.filter(r=>!(o.uFloor>0 && r.uniq < o.uFloor) && !(ms>0 && r.sal < ms) && !ownOut(r)) : sorted;
  const dupeOut = dupeLim!=null ? sorted.filter(r=>OS.prod[r.i] > dupeLim + 1e-12).length : 0;
  // Quality floor: a lineup must have at least quality% of the 10th-best Top 1% left after the filters above. When the caps
  // and uniques run out of such lineups, the rule caps are loosened one lineup at a time before anything weaker is
  // taken (DEN-PHI FD: pick 15 was pool rank 4,779 at 0.06% vs 2.63% because Jokic, Maxey and Edgecombe hit 80%).
  const qPct = o.quality==null || o.quality==='' || isNaN(o.quality) ? QUALITY : Math.max(0, Number(o.quality));
  // The reference is the 10th-best Top 1% (QUALITY_RANK), not the single best, so one or two outlier lineups at the
  // top of the pool don't push the floor up (a pool with fewer lineups uses its last one).
  const qRank = Number(o.qualityRank)>0 ? Math.floor(Number(o.qualityRank)) : QUALITY_RANK, topK = [];
  for(const r of order){ const v = r.top1; if(!(v > -Infinity) || (topK.length===qRank && v <= topK[qRank-1])) continue;
    let j = topK.length < qRank ? topK.length : qRank-1; while(j>0 && topK[j-1] < v){ topK[j] = topK[j-1]; j--; } topK[j] = v; }
  const bestTop = topK.length ? topK[topK.length-1] : -Infinity;
  const qMin = qPct>0 && bestTop>0 ? bestTop*qPct/100 : -Infinity;
  const good = qMin===-Infinity ? order : order.filter(r=>!(r.top1 < qMin)); // a lineup without a Top 1% is kept
  const picks=[], pset=[], cc=new Map(), pc=new Map(), withP=[], shared=new Int32Array(N+1), taken=new Set();
  // opt.avoid: lineups already in play elsewhere (kept Coverage lineups, the other rule set's picks). A pick must differ
  // from each by the uniques rule (at least 1 player, a captain swap counts as 0); they don't count toward any cap.
  const avoidMax = o.avoidUniques!=null ? size - Math.max(1, Math.floor(o.avoidUniques)) : Math.min(maxShared, size-1);
  const avoid = (o.avoid||[]).filter(a=>a && a.length===size).map(a=>new Set(a.map(id=>key(String(id).trim()))));
  let avoided = 0, relaxed = 0, overCap = 0, weak = 0, twins = 0;
  const noUniq = Math.floor(o.uniques) < 1, sigs = new Set();
  const scan = (rows, slack, tag) => {
    const capOk = k => { const [c,u] = capParts(k); return (cc.get(k)||0) < Math.min(u, slack>=N ? Infinity : c+slack); };
    const totOk = k => { const [c,u] = totParts(k); return (pc.get(k)||0) < Math.min(u, slack>=N ? Infinity : c+slack); };
    for(const r of rows){
      if(picks.length===N) return;
      if(taken.has(r.i)) continue;
      let pe = mm.ps.get(r.i); if(!pe){ const a = r.ids.map(key); pe = {ps:a, s:new Set(a), ix:a.map(k=>{ let v = mm.pid.get(k); if(v==null) mm.pid.set(k, v = mm.pid.size); return v; })}; mm.ps.set(r.i, pe); }
      const ps = pe.ps, s = pe.s, ix = pe.ix;
      if(s.size < ps.length) continue; // same player twice: not a legal lineup
      const cap = pool.capIdx===0 ? ps[0] : null;
      // uniques 0 (no diversification): only the exact same lineup (same captain, same players) is skipped
      let sig = null; if(noUniq){ sig = (cap ? cap+'|' : '')+(cap ? ps.slice(1) : ps.slice()).sort().join(','); if(sigs.has(sig)) continue; }
      if(cap && !capOk(cap)) continue;
      if(ps.some(p=>!totOk(p))) continue;
      // shared players with each earlier pick: count through each player's list of picks holding him
      let bad=false;
      if(curShared < ps.length){ const touched=[];
        for(let q=0;q<ix.length;q++){ const L = withP[ix[q]]; if(!L) continue; for(let z=0;z<L.length;z++){ const j = L[z]; if(shared[j]===0) touched.push(j); if(++shared[j] > curShared){ bad=true; break; } } if(bad) break; }
        for(const j of touched) shared[j]=0; }
      if(bad) continue;
      if(avoid.length && avoid.some(A=>{ let k=0; for(const p of s) if(A.has(p) && ++k > avoidMax) return true; return false; })){ if(!tag) avoided++; continue; }
      if(tag==='twin') twins++;
      else if(tag==='over' && ((cap && (cc.get(cap)||0) >= capFor(cap)) || ps.some(p=>(pc.get(p)||0) >= totFor(p)))) overCap++;
      if(tag==='weak') weak++;
      for(const q of ix){ (withP[q] || (withP[q]=[])).push(picks.length); }
      picks.push(r); pset.push(s); taken.add(r.i); if(sig) sigs.add(sig); if(cap) cc.set(cap,(cc.get(cap)||0)+1); for(const p of ps) pc.set(p,(pc.get(p)||0)+1);
    }
  };
  scan(good, 0, null);
  // short of lineups: loosen (quality 0 = off: the old behaviour, caps hold and you get fewer lineups)
  // short of lineups: loosen the rule caps (+1, +2, +4 ... lineups, then none) on the good lineups only
  const loosen = tag => { for(let sl=1; qPct>0 && picks.length<N && good.length>picks.length; sl = sl>=N ? Infinity : Math.min(N, sl*2)){ relaxed = Math.max(relaxed, sl); scan(good, sl, tag); if(sl===Infinity) break; } };
  loosen('over');
  // still short: with a small player pool the uniques rule is what runs out first (MIN@LAC DK, 50 lineups from ~12
  // real players went down to rank 2,123). Good lineups 1 player apart beat weak ones; a captain swap of the same
  // players still counts as 0, so never an exact copy.
  if(qPct>0 && picks.length<N && curShared < size-1){ curShared = size-1; scan(good, 0, 'twin'); loosen('twin'); }
  // last resort, only when even uncapped good lineups can't be told apart by the uniques: the weaker ones, normal caps
  if(picks.length<N && good.length<order.length) scan(order, 0, 'weak');
  return {picks, N, CC, PC, maxShared, identity:idf.how, key, considered:order.length, avoided, capFor, totFor, fieldPlus:plus, fieldMult:mult, fieldFloor:floor, cptField:cf,
    ownSum: sumCut!=null ? Number(o.ownSum) : null, ownProd: prodCut!=null ? Number(o.ownProd) : null, ownSumCut: sumCut, ownProdCut: prodCut, ownProdOff: pctOn(o.ownProd) && prodCut==null,
    maxDupes: dupeLim!=null ? Number(o.maxDupes) : null, dupeField: dupeLim!=null ? Number(o.dupeField) : null, dupeOut, dupeOff: dupeOn && dupeLim==null,
    quality:qPct, qualityRef: bestTop>0 ? bestTop : null, qualityRank:qRank, qualityMin:qMin===-Infinity ? null : qMin, belowQuality:order.length-good.length, relaxed: overCap ? relaxed : 0, overCap, weak, twins};
}

function summarize(pool, ent, res){
  const P = res.picks, n = P.length, key = res.key, size = pool.slots.length;
  const label = id => ent && ent.idName && ent.idName.get(id) || id;
  const keyName = new Map();
  const sets = P.map(r=>{ r.ids.forEach(id=>{ const k=key(id); if(!keyName.has(k) || (ent&&ent.idName&&ent.idName.has(id))) keyName.set(k, label(id)); }); return new Set(r.ids.map(key)); });
  let near=0;
  for(let i=0;i<n;i++){ for(let j=0;j<n;j++){ if(i===j) continue; let k=0; for(const p of sets[i]) if(sets[j].has(p)) k++; if(k>=size-1){ near++; break; } } }
  const capC = new Map(), plC = new Map();
  P.forEach((r,i)=>{ if(pool.capIdx===0){ const c=key(r.ids[0]); capC.set(c,(capC.get(c)||0)+1); } for(const p of sets[i]) plC.set(p,(plC.get(p)||0)+1); });
  const mean = f => { const v=P.map(f).filter(x=>!isNaN(x)); return v.length ? v.reduce((a,b)=>a+b,0)/v.length : NaN; };
  const top = m => [...m.entries()].sort((a,b)=>b[1]-a[1]).map(([k,c])=>({name:keyName.get(k)||k, count:c, pct:c/n*100}));
  return {n, avgTop1:mean(r=>r.top1), avgTop01:mean(r=>r.top01), avgProj:mean(r=>r.proj), avgUniq:mean(r=>r.uniq), avgSal:mean(r=>r.sal), minSal:(()=>{ const v=P.map(r=>r.sal).filter(x=>!isNaN(x)); return v.length?Math.min(...v):NaN; })(),
    worstRank: n ? Math.max(...P.map(r=>r.rank)) : NaN, medianRank: n ? P.map(r=>r.rank).sort((a,b)=>a-b)[Math.floor((n-1)/2)] : NaN,
    nearTwins:near, captains: top(capC), players: top(plC), names: P.map(r=>r.ids.map(label)),
    // one row per player: CPT, FLEX and total exposure (counts and % of lineups)
    exposure: [...plC.entries()].map(([k,t])=>{ const c = capC.get(k)||0; return {key:k, name:keyName.get(k)||k, cpt:c, flex:t-c, total:t, cptPct:c/n*100, flexPct:(t-c)/n*100, totalPct:t/n*100}; })
      .sort((a,b)=>b.total-a.total || b.cpt-a.cpt)};
}

/* DraftKings upload CSV: the entries file's first columns + roster IDs.
   Contests with fewer of your entries get the highest-priority lineups first
   (so a single-entry contest gets lineup #1), then file order. */
/* Single-entry contests ("Single Entry" in the contest name, DraftKings and FanDuel). */
const isSingleEntry = e => /single[\s-]*entry/i.test(String(e && e.contest || ''));

/* Contest size before lock. The entries file has no field size, but DraftKings contest names carry the prize pool
   ("NFL Showdown $20K Flea Flicker [$5K to 1st] (SEA @ SF)") and the file has the entry fee. A full contest holds about
   prize pool / (fee x 0.85) entries (DraftKings keeps ~15%; KC @ BUF $50K at $5: 11,765 estimated, 11,890 actual).
   Returns the estimated max entries, or null when the name or fee has no amount (freerolls, odd names). */
const SMALL_FIELD = 5000;
function contestSize(e){
  const name = String(e && e.contest || '').replace(/\[[^\]]*\]/g, ' '); // "[$5K to 1st]" is not the prize pool
  const m = /\$\s*(\d[\d,]*(?:\.\d+)?)\s*([KkMm])?\b/.exec(name);
  const fee = num(e && e.fee);
  if(!m || !(fee > 0)) return null;
  const pool = Number(m[1].replace(/,/g,'')) * (/k/i.test(m[2]||'') ? 1e3 : /m/i.test(m[2]||'') ? 1e6 : 1);
  return pool > 0 ? Math.round(pool / (fee * 0.85)) : null;
}
/* 'se' (single entry), 'small' (under 5,000 estimated entries) or 'large'. over = {contestId: 'small'|'large'}
   overrides the estimate; a contest with no estimate counts as large unless you mark it small. */
function contestGroup(e, over){
  if(isSingleEntry(e)) return 'se';
  const o = over && over[e.contestId]; if(o==='small' || o==='large') return o;
  const n = contestSize(e); return n!=null && n < SMALL_FIELD ? 'small' : 'large';
}

/* Upload file. opt.only(entry) limits which entries get picks (e.g. single entry only); the other entries
   are copied exactly as they are in the entries file when they already hold a lineup, and left out when blank. */
/* opt.groups = [{only, picks}, ...] fills each group's entries from its own picks (e.g. single-entry contests with
   the single entry rules, the rest with the regular rules) in one file; an entry goes to the first group that takes it. */
/* Slot names as compared between a pool and an entries file. Soccer spells them differently from file to file ("FWD / MID",
   "FWD/MID", "F/M"; "GK", "G"), and a lineup in the wrong order would be refused, so there they're brought to one spelling. */
function slotKeys(...lists){
  const up = s => String(s).toUpperCase(); if(!lists.some(SOC.isSlots)) return up;
  const one = {FWD:'F', MID:'M', DEF:'D', G:'GK'};
  return s => up(s).split('/').map(x=>x.trim()).map(x=>one[x]||x).sort().join('/');
}
function uploadCSV(pool, ent, picks, opt){
  const only = opt && opt.only;
  const groups = opt && opt.groups ? opt.groups : [{only, picks}];
  const entries = ent.entries.slice(), gOf = entries.map(e=>groups.findIndex(g=>!g.only || g.only(e))), fill = gOf.map(g=>g>=0);
  const per = new Map(); entries.forEach(e=>per.set(e.contestId, (per.get(e.contestId)||0)+1));
  const order = entries.map((e,i)=>({e,i})).filter(o=>fill[o.i]).sort((a,b)=>per.get(a.e.contestId)-per.get(b.e.contestId) || a.i-b.i);
  // map pool slot order to entries slot order by name when they differ
  const sk = slotKeys(pool.slots, ent.slots), ps = pool.slots.map(sk), es = ent.slots.map(sk);
  let map = es.map((_,j)=>j);
  if(es.length===ps.length && es.join()!==ps.join()){
    const used = new Set(); map = es.map(s=>{ const j = ps.findIndex((p,k)=>p===s && !used.has(k)); if(j>=0) used.add(j); return j; });
    if(map.some(j=>j<0)) map = es.map((_,j)=>j);
  }
  const H = ent.head.length;
  const rows = [[...ent.head, ...ent.slots]], assigned = new Array(entries.length).fill(null);
  const used = groups.map(()=>0);
  order.forEach(o=>{ const g = gOf[o.i], P = groups[g].picks || []; if(used[g] < P.length) assigned[o.i] = P[used[g]++]; });
  let filled = 0, kept = 0, blank = 0; const left = new Map(); // left: entries that should get a lineup but the picks ran out, per contest
  entries.forEach((e,i)=>{
    const head = ent.head.map((_,j)=>e.cells[j]);
    if(fill[i]){ const p = assigned[i]; if(!p){ const k = e.contestId, x = left.get(k) || {contestId: k, contest: e.contest, n: 0, of: per.get(k)}; x.n++; left.set(k, x); return; } rows.push([...head, ...map.map(j=>p.ids[j])]); filled++; return; }
    const cur = ent.slots.map((_,j)=>e.cells[H+j]==null ? '' : e.cells[H+j]);
    if(cur.some(c=>String(c).trim()!=='')){ rows.push([...head, ...cur]); kept++; } else blank++;
  });
  /* assigned: which lineup each filled entry got, {entry, group (index in groups), pick} */
  return {assigned: entries.map((e,i)=>assigned[i] ? {entry: e, group: gOf[i], pick: assigned[i]} : null).filter(Boolean), csv: DC.toCSV(rows)+'\r\n', filled, kept, blank, left: [...left.values()], toFill: order.length, entries: entries.length};
}

/* The lineups (player IDs in roster-slot order) already in the entries file for the entries where only(e) is true. */
function entryLineups(ent, only){
  const H = ent.head.length, out = [];
  for(const e of ent.entries){ if(only && !only(e)) continue;
    const ids = ent.slots.map((_,j)=>String(e.cells[H+j]==null?'':e.cells[H+j]).trim()).map(c=>{ const m = /\((\d+)\)(?:\s*\([^()]*\))*\s*$/.exec(c); return m ? m[1] : c; });
    if(ids.every(x=>x!=='')) out.push(ids); }
  return out;
}

/* Pick the saved entries file (newest first) whose player list covers the pool's IDs. */
function matchSavedEntries(pool, saved){
  const ids = [...new Set(pool.rows.flatMap(r=>r.ids))];
  for(const f of (saved||[]).slice().sort((a,b)=>(b.at||0)-(a.at||0))){
    let ent; try{ ent = parseEntries(f.text); }catch(e){ continue; }
    if(!ent.entries.length || !ent.idName.size || ent.slots.length!==pool.slots.length) continue;
    if(ids.filter(id=>ent.idName.has(id)).length/ids.length > 0.98) return {ent, file:f};
  }
  return null;
}

/* Optional Sim Savant projections file (Name, DFS ID, FLEX Own, CPT Own): field ownership per player key. */
function parseProjections(text, key){
  const rows = DC.parseCSV(text).filter(r=>r.some(c=>String(c).trim()!==''));
  const h = (rows[0]||[]).map(x=>String(x).trim().toLowerCase());
  const first = names => { for(const n of names){ const i = h.indexOf(n); if(i>=0) return i; } return -1; };
  // Showdown / single game: DraftKings FLEX Own + CPT Own; FanDuel UTIL Own + MVP Own (+ STAR / PRO Own on
  // FanDuel NBA single game, added to the non-captain total). Classic: one Own / Ownership column.
  const iN = h.indexOf('name'), iId = h.indexOf('dfs id');
  let iF = first(['flex own','util own','anyflex own']), iC = first(['cpt own','mvp own','captain own']);
  let extra = ['star own','pro own'].map(n=>h.indexOf(n)).filter(i=>i>=0);
  if(iC<0 && extra.length){ iC = extra[0]; extra = extra.slice(1); } // a site whose only captain slot is STAR
  if(iF<0 && iC<0) iF = first(['own','ownership','own %','own%','proj own','projected own','projected ownership']);
  if(iF<0 && iC<0) throw new Error('No ownership columns (FLEX/CPT Own, UTIL/MVP Own, or Own). Use the Sim Savant projections export.');
  const byKey = new Map(), byName = new Map();
  for(const r of rows.slice(1)){
    let fl = iF>=0?num(r[iF]):NaN; for(const i of extra){ const v = num(r[i]); if(!isNaN(v)) fl = (isNaN(fl)?0:fl)+v; }
    const o = {flex: fl, cpt: iC>=0?num(r[iC]):NaN};
    if(iId>=0 && String(r[iId]||'').trim()) byKey.set(key(String(r[iId]).trim()), o);
    if(iN>=0 && String(r[iN]||'').trim()) byName.set('n:'+norm(r[iN]), o);
  }
  return k => byKey.get(k) || byName.get(k) || null;
}

/* Which sport a slate is: from the Sim Savant file name (nba-dk-..., nfl-fd-...), then the entries file's
   contest names, then the pool's roster slots. '' when unknown. */
const SPORTS = ['NBA','WNBA','NFL','NHL','MLB','CFB','CBB','PGA','NASCAR','MMA','SOC','LOL','CS'];
// college sports: Sim Savant files say "ncaaf-dk-...", DraftKings and FanDuel say CFB. Without this a college football pool
// with no sport in its contest names (or no entries file yet) looked like NFL by its slots and got the NFL classic rule.
const COLLEGE = {NCAAF:'CFB', NCAAFB:'CFB', NCAAB:'CBB', NCAAM:'CBB', NCAAMB:'CBB'};
const sportCode = s => { const u = SOC.norm(s); return COLLEGE[u] || u; };
function detectSport(poolName, pool, ent){
  const m = /^\s*([a-z]+)[-_ ]/i.exec(String(poolName||''));
  if(m && SPORTS.includes(sportCode(m[1]))) return sportCode(m[1]);
  const fd = /^FanDuel-([A-Za-z0-9]+)-\d{4}-/.exec(String(poolName||'')); if(fd && SOC.norm(fd[1])===SOC.SPORT) return SOC.SPORT;
  if(ent && ent.entries) for(const e of ent.entries){ const c = /\b(WNBA|NBA|NFL|NHL|MLB|CFB|CBB|NCAAF|NCAAB|NCAAM)\b/.exec(String(e.contest||'').toUpperCase()); if(c) return sportCode(c[1]); }
  if(SOC.isSlots(pool && pool.slots) || (ent && (SOC.isSlots(ent.slots) || (ent.entries||[]).some(e=>SOC.isContest(e.contest))))) return SOC.SPORT;
  const sl = new Set(((pool && pool.slots) || []).map(x=>String(x).toUpperCase().replace(/\d+$/,'')));
  if(sl.has('PG') || sl.has('SG') || (sl.has('C') && sl.has('F') && sl.has('G') && !sl.has('W'))) return 'NBA';
  if(sl.has('W') || (sl.has('D') && sl.has('G'))) return 'NHL';
  if(sl.has('QB') || sl.has('WR') || sl.has('TE')) return 'NFL';
  return '';
}

/* Min salary is always typed on the DraftKings scale ($50,000 cap) and scaled to the site's salary cap, so the same
   rule means the same thing on both sites: FanDuel $60,000 cap -> x1.2 ($45,000 -> $54,000), FanDuel NHL $55,000,
   FanDuel MLB $35,000. On FanDuel, if the pool has a lineup above the table's cap, the cap is the pool's top salary rounded up to $5,000. */
const DK_CAP = 50000, FD_CAPS = {NHL:55000, MLB:35000};
function salaryCap(site, sport, pool){
  if(site==='FD' && sport===SOC.SPORT) return !(pool && pool.rows || []).some(r=>r.sal > 1000) ? 100 : 60000; // FanDuel soccer: a 100-point budget (single game: dollars)
  let c = site==='FD' ? (FD_CAPS[sport] || 60000) : DK_CAP;
  let mx = 0; for(const r of (pool && pool.rows) || []) if(r.sal > mx) mx = r.sal;
  if(site==='FD' && mx > c) c = Math.ceil(mx/5000)*5000;
  return c;
}
function siteMinSal(dkMin, site, sport, pool){
  const v = Number(dkMin)||0; if(!(v>0)) return 0;
  const cap = salaryCap(site, sport, pool); return cap <= 1000 ? Math.round(v * cap / DK_CAP) : Math.round(v * cap / DK_CAP / 100) * 100;
}

const api = {projCopies, DK_CAP, salaryCap, siteMinSal, QUALITY, QUALITY_RANK, ownStats, pctCut, detectSport, sportCode, parseProjections, matchSavedEntries, parsePool, parseEntries, identity, pick, summarize, uploadCSV, isSingleEntry, contestSize, contestGroup, entryLineups, SMALL_FIELD, roundHalfEven};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.PickerCore = api;
})(typeof window!=='undefined' ? window : globalThis);
