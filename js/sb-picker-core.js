/* SaberSim Picker: fills a DK / FD entries file from a SaberSim lineup pool, contest by contest.
   Rule (NBA showdown Dupe study, 23 slates, Dec 11): rank the pool by one SaberSim column, keep only lineups predicted
   at <= N copies in the contest and in the pool's top X% by salary, and skip lineups too close to ones already picked
   for the same contest. Predicted copies = field size x the product of the players' SaberSim ownership (captain
   ownership for the captain), or SaberSim's Sim Dupes column for the added contest whose name is closest.
   When too few lineups pass, the copies limit loosens step by step, then the salary filter goes; each step is reported. */
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const SB = isNode ? require('./sabersim-core.js') : root.SaberSimCore;
const PC = isNode ? require('./picker-core.js') : root.PickerCore;

const DEFAULTS = {metric:'Geomean^', pred:'own', limit:1, perK:false, salTop:30, uniques:1, capPct:0, brkO:0, brkL:0};
/* One rule per contest size, same cutoffs as the Dupe study: single entry (max 1 entry), small multi-entry
   (field < 5,000), large GPP (5,000+). Defaults from the NBA showdown study (27 slates, Dec 11). */
const GROUPS = ['small', 'large', 'se'];
const GROUP_NAME = {small: 'Small multi-entry (under 5,000)', large: 'Large GPP (5,000+)', se: 'Single entry'};
const GROUP_DEFAULTS = {
  small: Object.assign({}, DEFAULTS),
  large: Object.assign({}, DEFAULTS, {pred: 'off'}),
  se: Object.assign({}, DEFAULTS, {pred: 'off', salTop: 0})
};
/* Sport changes to those defaults. NFL showdown study (21 slates/86 contests, Dec 12): in small contests the
   copies <= 1 limit ranked ~700-900 of 1,472 (-54%/-47% without the best contest); small NFL fields already
   average under 4 copies, so NFL small drops the limit (person chose). */
// NFL showdown study (22 slates/121 contests, Dec 12): skipping the top 10-20 pairs by lift led both lineup modes in
// small and large contests, so NFL small + large skip the top 15 by lift (person chose). Single entry unchanged.
const SPORT_DEFAULTS = {NFL: {small: {pred: 'off', brkL: 15}, large: {brkL: 15}}};
function groupDefaults(g, sport){ return Object.assign({}, GROUP_DEFAULTS[g], ((SPORT_DEFAULTS[sport]||{})[g])||{}); }
const LARGE = 5000;
function groupOf(C){ return C.se ? 'se' : C.field >= LARGE ? 'large' : 'small'; }
// rules = one rule for every contest, or {small, large, se} (missing groups use their defaults)
function ruleFor(rules, g, sport){
  const byGroup = rules && GROUPS.some(k=>rules[k] && typeof rules[k]==='object');
  return byGroup ? Object.assign({}, groupDefaults(g, sport), rules[g]||{}) : rules && Object.keys(rules).length ? Object.assign({}, DEFAULTS, rules) : groupDefaults(g, sport);
}
/* Forward test: a rule is scored only on slates from the day it was adopted on (ET date), never on the slates it was
   picked from. Defaults: every sport's current rules as of 2026-12-12 (person: "prevent overfitting"). A rule you save
   in the Picker gets the day you saved it. */
const DEFAULT_SINCE = '2026-12-12';
const ruleSince = (rules, g) => { const r = rules && (GROUPS.some(k=>rules[k] && typeof rules[k]==='object') ? rules[g] : g==='small' ? rules : null); return (r && r.since) || DEFAULT_SINCE; };
const LADDER = [1, 2, 3, 5, 10, 20, Infinity];
const PREDS = {own:'Predicted copies (ownership)', ownP:'Predicted copies (ownership, pair-aware)', sim:'SaberSim Sim Dupes', off:'No copies limit'};

const words = s => new Set(String(s||'').toLowerCase().replace(/[^a-z0-9$.]+/g,' ').split(' ').filter(w=>w.length>1));
// the contest added in SaberSim whose name is closest to this contest (word overlap)
function closestContest(sb, name){
  const cs = sb.contests; if(!cs.length) return null;
  const w = words(name); let best = cs[0], bs = -1;
  for(const c of cs){ let k = 0; for(const x of words(c.name)) if(w.has(x)) k++; if(k > bs){ bs = k; best = c; } }
  return best;
}
// pool percentile (100 = highest), ties averaged
function pctl(v){ const idx = []; for(let i=0;i<v.length;i++) if(!isNaN(v[i])) idx.push(i); idx.sort((a,b)=>v[a]-v[b]);
  const out = new Float64Array(v.length).fill(NaN), n = idx.length; for(let s=0;s<n;){ let e = s; while(e+1<n && v[idx[e+1]]===v[idx[s]]) e++; const p = n>1 ? (s+e)/2/(n-1)*100 : 50; for(let q=s;q<=e;q++) out[idx[q]] = p; s = e+1; } return out; }

/* The entries file's contests: [{id, name, fee, entries, n, se, field}] (field = estimated from prize / fee, null when unknown). */
function contestsOf(ent){
  const by = new Map();
  for(const e of ent.entries){ let c = by.get(e.contestId); if(!c) by.set(e.contestId, c = {id: e.contestId, name: e.contest, fee: e.fee, entries: []}); c.entries.push(e); }
  return [...by.values()].map(c=>({...c, n: c.entries.length, se: PC.isSingleEntry(c.entries[0]), field: PC.contestSize(c.entries[0])}));
}

/* S = BacktestCore.prepareSaberSim(...) (pool, entries, ownership, player keys). C = {name, n, field}. opt = rule.
   Returns {picks, metric, metricKey, step: {limit, sal}, short, notes, avgPred, avgProj, avgSal}. */
function pickContest(S, C, opt){
  const o = Object.assign({}, DEFAULTS, opt||{}), sb = S.sb, notes = [], cc = closestContest(sb, C.name);
  let mkey = o.metric;
  if(SB.perContest(mkey)){ mkey = SB.contestKey(mkey, cc); if(!mkey){ notes.push('the pool has no SaberSim contest column for this ranking, so it ranks by projection'); mkey = 'Proj Score'; } }
  else if(S.metrics && !S.metrics.some(m=>m.key===mkey)){ notes.push(`the pool has no ${mkey.replace(/\^$/, '')} column, so it ranks by projection`); mkey = 'Proj Score'; }
  const sorted = SB.metricPool(sb, mkey).rows.filter(r=>!isNaN(r.top1)).sort((a,b)=>b.top1-a.top1 || a.i-b.i);
  // predicted copies
  let pred = null, predName = PREDS[o.pred];
  if(o.pred==='own' || o.pred==='ownP'){ if(S.own && C.field>0) pred = PC.projCopies(sb, S.ent, S.own, C.field);
    if(pred && o.pred==='ownP'){ const pp = poolPairs(S), own = pred; pred = Float64Array.from(own, (x, i)=>x*Math.exp(SB.PAIR_BETA*pp.logSum[i])); }
    if(!pred) notes.push(!S.own ? 'no SaberSim projections, so no ownership-predicted copies (copies limit off)' : 'contest size unknown, so no predicted copies (copies limit off): type the field size'); }
  else if(o.pred==='sim'){ if(cc && cc.dupes){ pred = sb.cols[cc.dupes]; predName += ' ('+cc.name+')'; } else notes.push('the pool has no Sim Dupes column (add the contest in SaberSim before exporting), so the copies limit is off'); }
  const sal = sb.cols.Salary, salP = o.salTop>0 && o.salTop<100 && sal ? pctl(sal) : null;
  if(o.salTop>0 && o.salTop<100 && !sal) notes.push('the pool has no Salary column, so the salary filter is off');
  const N = Math.max(0, Math.floor(C.n)), size = sb.slots.length, maxShared = size - Math.max(1, Math.floor(o.uniques||1));
  const capMax = o.capPct>0 ? Math.max(1, Math.floor(N*o.capPct/100 + 1e-9)) : Infinity;
  const keyOf = r => r._k || (r._k = r.ids.map(S.key)); // captain and flex share a player key, so a captain swap = same players
  const picks = [], sets = [], caps = new Map();
  const fits = r => { const k = keyOf(r), set = new Set(k);
    if((caps.get(k[0])||0) >= capMax) return false;
    for(const s of sets){ let sh = 0; for(const x of set) if(s.has(x)) sh++; if(sh > maxShared) return false; }
    return true; };
  const take = r => { const k = keyOf(r); picks.push(r); sets.push(new Set(k)); caps.set(k[0], (caps.get(k[0])||0)+1); };
  // steps: the limit as set, then looser limits, then without the salary filter
  // per 1,000 entries: the limit grows with the field, never under 1 copy
  let L0 = pred && o.limit>0 ? Number(o.limit) : Infinity;
  if(pred && o.perK && L0 < Infinity){ if(C.field>0){ L0 = Math.max(1, L0*C.field/1000); predName += ` ≤ ${o.limit} per 1,000 entries = ${+L0.toFixed(1)} here`; } else notes.push('contest size unknown, so the per-1,000 limit is used as a plain copies limit: type the field size'); }
  // optional: skip lineups holding any of the top N high-owned pairs that aren't often paired (the slate's chalk combos)
  // pairs to skip: the top high-owned unpaired pairs (brkO) and/or the top pairs by lift (brkL); one list, one fallback
  let brk = null; if(o.brkO > 0 || o.brkL > 0){ const pp = poolPairs(S), list = [];
    if(o.brkO > 0) list.push(...SB.breakPairs(pp.st, S.own, 'own', Math.floor(o.brkO)));
    if(o.brkL > 0) list.push(...SB.breakPairs(pp.st, S.own, 'lift', Math.floor(o.brkL)));
    if(list.length) brk = SB.holdsPairs(pp.L, list); if(!S.own) notes.push('no SaberSim projections, so pair ownership comes from how often the pool uses each player'); }
  const steps = []; for(const sOn of salP ? [true, false] : [false]){ steps.push({limit: L0, sal: sOn, brk: !!brk}); if(pred) for(const L of LADDER) if(L > L0) steps.push({limit: L, sal: sOn, brk: !!brk}); }
  if(brk) steps.push(...steps.map(st=>({...st, brk: false}))); // last resort: allow those pairs again
  let step = steps[0], strict = 0;
  const picked = new Set();
  for(const st of steps){ if(picks.length >= N) break; step = st;
    for(const r of sorted){ if(picks.length >= N) break; if(picked.has(r.i)) continue;
      if(st.sal && !(salP[r.i] >= 100 - o.salTop)) continue;
      if(st.brk && brk[r.i]) continue;
      if(pred && st.limit < Infinity && !(pred[r.i] <= st.limit)) continue;
      if(!fits(r)) continue; take(r); picked.add(r.i); if(st===steps[0]) strict++; } }
  if(N && strict < picks.length){ const how = [brk && !step.brk ? 'allowing the skipped pairs again' : '', salP && !step.sal ? 'without the salary filter' : '', pred && step.limit!==L0 ? (step.limit===Infinity ? 'with no copies limit' : 'at predicted copies ≤ '+step.limit) : ''].filter(Boolean).join(' and ');
    notes.push(`only ${strict} of ${N} lineups passed the rule; the other ${picks.length - strict} were picked ${how}`); }
  if(picks.length < N) notes.push(`${N - picks.length} entries left blank: the pool ran out of lineups different enough from the picks`);
  const proj = sb.cols['Proj Score'], avg = (a, f) => a.length ? a.reduce((s,r)=>s+(f(r)||0), 0)/a.length : null;
  return {picks, strict, limit: L0, metric: o.metric, metricKey: mkey, contest: cc ? cc.name : null, predName, step, short: N - picks.length, notes,
    avgPred: pred ? avg(picks, r=>pred[r.i]) : null, avgProj: proj ? avg(picks, r=>proj[r.i]) : null, avgSal: sal ? avg(picks, r=>sal[r.i]) : null};
}


/* The pool's player pairs (cached on S): lineups as player keys, pair lift, summed log lift per row. */
function poolPairs(S){
  if(S._sbpp) return S._sbpp;
  const L = SB.poolLineups(S.sb, S.key), st = SB.pairStats(L);
  const logSum = Float64Array.from(L, x=>{ const u = [...new Set(x)]; let v = 0; for(let i=0;i<u.length;i++) for(let j=i+1;j<u.length;j++) v += Math.log(Math.min(4, Math.max(0.25, st.lift(u[i], u[j])))); return v; });
  return S._sbpp = {L, st, logSum};
}
/* Pairs most worth breaking up for uniqueness: pairs the pool puts together more often than their ownership says,
   ranked by the extra share of the field expected to hold both (own_a x own_b x (lift - 1)). picks = your lineups
   (pool rows) to show how many hold each pair. kind 'own' = high-owned pairs that aren't often paired instead. */
function pairsToBreak(S, picks, K, kind){
  const pp = poolPairs(S), names = new Map(); for(const [id, nm] of S.ent.idName || []) names.set(S.key(id), nm);
  const list = SB.breakPairs(pp.st, S.own, kind || 'lift', K || 15), pk = (picks||[]).map(r=>new Set(r.ids.map(S.key)));
  return list.map(p=>({a: names.get(p.a) || p.a.replace(/^n:/,''), b: names.get(p.b) || p.b.replace(/^n:/,''), ownA: p.ownA, ownB: p.ownB, lift: p.lift,
    poolShare: p.n/pp.st.N, indep: p.ownA*p.ownB, together: p.together, mine: pk.length ? pk.filter(s=>s.has(p.a) && s.has(p.b)).length/pk.length : null, n: pk.length}));
}
/* Every contest of the entries file, each with its size group's rule (opt = one rule or {small, large, se}). over = {contestId: field size} typed by you. Returns {contests: [{...C, res}], upload}. */
function pickAll(S, opt, over){
  const cs = contestsOf(S.ent).map(c=>({...c, field: over && over[c.id] > 0 ? Number(over[c.id]) : c.field}));
  for(const c of cs){ c.group = groupOf(c); c.rule = ruleFor(opt, c.group, S.sport); c.res = pickContest(S, c, c.rule);
    if(!c.se && !(c.field>0)) c.res.notes.unshift('field size unknown, so it uses the small multi-entry rule: type the field size'); }
  const up = PC.uploadCSV(S.sb, S.ent, null, {groups: cs.map(c=>({only: e=>e.contestId===c.id, picks: c.res.picks}))});
  return {contests: cs, upload: up};
}

/* Exposures of the picks next to SaberSim's projected ownership. groups = [{id, label, picks}].
   Returns {cols: [{id, label, n}], rows: [{key, name, own: {cpt, flex} | null, exp: {id: {cpt, flex}}}]} (percent). */
function exposures(S, groups){
  const names = new Map(); for(const [id, nm] of S.ent.idName || []) names.set(S.key(id), nm);
  const cnt = new Map(), cols = [];
  for(const g of groups){ const n = g.picks.length; cols.push({id: g.id, label: g.label, n});
    for(const r of g.picks){ r.ids.forEach((id, j)=>{ const k = S.key(id); let c = cnt.get(k); if(!c) cnt.set(k, c = {});
      const e = c[g.id] || (c[g.id] = {cpt:0, flex:0}); if(j===S.sb.capIdx) e.cpt++; else e.flex++; }); } }
  const keys = new Set(cnt.keys());
  if(S.own) for(const k of names.keys()){ const o = S.own(k); if(o && ((o.cpt||0) + (o.flex||0)) >= 1) keys.add(k); }
  const rows = [...keys].map(k=>{ const c = cnt.get(k) || {}, exp = {};
    for(const col of cols){ const e = c[col.id] || {cpt:0, flex:0}; exp[col.id] = col.n ? {cpt: e.cpt/col.n*100, flex: e.flex/col.n*100} : {cpt:0, flex:0}; }
    const o = S.own ? S.own(k) : null;
    return {key: k, name: names.get(k) || k.replace(/^(n|id):/, ''), own: o ? {cpt: o.cpt||0, flex: o.flex||0} : null, exp}; });
  return {cols, rows};
}

/* Per-lineup numbers of the picks next to the pool: min / avg / max of each column.
   contests = [{name, field, res}] (one view: one contest or all). Columns tied to a contest (predicted copies,
   the contest's own SaberSim columns) use each pick's own contest; the pool side pools every contest's whole pool. */
const STAT_COLS = ['Proj Score','25th','50th','75th','85th','95th','99th','Salary','Ownership','Geomean','CASH','Single Game','Saber Score'];
const CONTEST_STATS = [['roi','Your contest: ROI'], ['dupes','Your contest: Sim Dupes'], ['win','Your contest: Win Rate'], ['cash','Your contest: Cash Rate']];
function lineupStats(S, contests){
  const sb = S.sb, out = [];
  const st = vals => { let n = 0, sum = 0, lo = Infinity, hi = -Infinity; for(const v of vals){ if(isNaN(v)) continue; n++; sum += v; if(v<lo) lo = v; if(v>hi) hi = v; } return n ? {n, min: lo, avg: sum/n, max: hi} : null; };
  const row = (label, pickVals, poolVals) => { const a = st(pickVals), b = st(poolVals); if(a || b) out.push({label, picks: a, pool: b}); };
  const allPicks = contests.flatMap(c=>c.res.picks);
  for(const k of STAT_COLS){ const v = sb.cols[k]; if(!v) continue; row(k==='Proj Score' ? 'Projection' : k==='Ownership' ? 'Ownership (sum %)' : k==='Geomean' ? 'Geomean ownership' : k, allPicks.map(r=>v[r.i]), v); }
  // predicted copies: field x product of ownership, per contest
  if(S.own){ const pk = [], pl = [];
    for(const c of contests){ if(!(c.field>0)) continue; const v = PC.projCopies(sb, S.ent, S.own, c.field); if(!v) continue; for(const r of c.res.picks) pk.push(v[r.i]); for(const x of v) pl.push(x); }
    if(pk.length) row('Predicted copies (ownership)', pk, pl); }
  for(const [stt, label] of CONTEST_STATS){ const pk = [], pl = [];
    for(const c of contests){ const cc = closestContest(sb, c.name), col = cc && cc[stt] && sb.cols[cc[stt]]; if(!col) continue; for(const r of c.res.picks) pk.push(col[r.i]); for(const x of col) pl.push(x); }
    if(pk.length) row(label, pk, pl); }
  return out;
}

const api = {DEFAULT_SINCE, ruleSince, poolPairs, pairsToBreak, GROUPS, GROUP_NAME, GROUP_DEFAULTS, SPORT_DEFAULTS, groupDefaults, LARGE, groupOf, ruleFor, lineupStats, exposures, DEFAULTS, LADDER, PREDS, closestContest, contestsOf, pickContest, pickAll, pctl};
if(isNode) module.exports = api; else root.SbPickerCore = api;
})(typeof window!=='undefined' ? window : globalThis);
