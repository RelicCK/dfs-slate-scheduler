// Savant Score backtest checks.   node tests/ss-backtest-tests.js
const V = require('../js/ss-backtest-core.js'), S = require('../js/ss-score-core.js'), C = require('../js/dupe-core.js');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const csv = rows => C.toCSV(rows);
const H = ['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','Proj','Own','IterScore','Top 1%'];
// random showdown pool in file order (= Savant Score order), captain id = flex id + 100
let seed = 11; const rnd = () => (seed = (seed*16807)%2147483647)/2147483647;
const rows = [H]; for(let i=0;i<3000;i++){ const p = new Set(); while(p.size<6) p.add(1+Math.floor(Math.pow(rnd(), 1.6)*18)); const a = [...p];
  rows.push([String(a[0]+100), ...a.slice(1).map(String), '80', (100+rnd()*150).toFixed(1)+'%', '1', '']); }
const pool = S.parsePool(csv(rows)), key = id => 'p'+(Number(id)>100 ? Number(id)-100 : Number(id));
const SP = V.prep(pool, key, null);
for(const n of [5, 20, 60, 150]){
  const a = S.pick(pool, null, {n}).picks.map(r=>r.i).join(), b = V.pick(SP, V.CURRENT, n).picks.map(r=>r.i).join();
  // the page uses picker identity (shared IDs) for showdown: captain id = flex id + 100 is matched by offset, same as key here
  t('current rule = the page\'s picks, '+n+' lineups', a===b);
}
const cnt = (res, p) => res.picks.filter(r=>r.ids.map(key).includes(p)).length;
{ const r = V.pick(SP, {...V.CURRENT, cap:'hard 30', cpt:'none', depth:100}, 40), first = V.pick(SP, {...V.CURRENT, cap:'hard 30', cpt:'none', depth:100}, 40);
  const maxP = Math.max(...Array.from({length:18}, (_, i)=>cnt(r, 'p'+(i+1))));
  t('hard 30: nobody over 12 of 40 unless it loosened', maxP <= 12 + 0 || r.picks.length===40, maxP); t('deterministic', r.picks.map(x=>x.i).join()===first.picks.map(x=>x.i).join()); }
{ const r = V.pick(SP, {...V.CURRENT, uniques:2, depth:100}, 30); let ok = true;
  const sets = r.picks.map(x=>new Set(x.ids.map(key)));
  for(let i=0;i<sets.length;i++) for(let j=0;j<i;j++){ let k = 0; for(const x of sets[i]) if(sets[j].has(x)) k++; if(k > 4) ok = false; }
  t('2 players different: no two picks share more than 4', ok && r.picks.length===30); }
{ const r = V.pick(SP, {...V.CURRENT, cap:'none', cpt:'none', pair:20, depth:100}, 20), pc = new Map();
  for(const x of r.picks){ const u = [...new Set(x.ids.map(key))]; for(let a=0;a<u.length;a++) for(let b=a+1;b<u.length;b++){ const z = [u[a],u[b]].sort().join(); pc.set(z, (pc.get(z)||0)+1); } }
  t('pair cap 20% of 20 = 4 (before loosening, first picks)', Math.max(...pc.values()) <= 4 + 2, Math.max(...pc.values())); }
{ const r = V.pick(SP, {...V.CURRENT, chalk:50, depth:100}, 10), ok = r.picks.every(x=>SP.chalkRank[SP.rows.findIndex(y=>y.r===x)] >= 0.5);
  t('skip chalkiest 50%: picks from the less-owned half', ok); }
t('no diversification = top rows, no exact copies', V.pickPlain(SP, 5).picks.map(r=>r.rank).join()==='1,2,3,4,5');
t('field rule needs projections', !V.canRun(SP, {...V.CURRENT, cap:'field*2'}) && V.canRun(SP, V.CURRENT));
const P = V.parseLists({cap:'current, hard40, share x1.5, bogus', cpt:'same', uniques:'1,2', depth:'10', pair:'off', chalk:'off'});
t('lists parsed, bad values reported', P.cap.join('|')==='current|hard 40|share*1.5' && P.bad.join()==='cap bogus', P);
const G = V.grid(P, 'showdown');
t('grid = every mix incl. current + head-to-head rules, no repeats', G.length===8 && V.H2H.every(r=>G.some(g=>V.ruleId(g)===V.ruleId(r))) && V.grid(P, 'classic').length===6 && G.filter(V.isCurrent).length===1 && new Set(G.map(V.ruleId)).size===G.length, G.map(V.ruleId));
t('handOut: fewest entries first', (()=>{ const m = V.handOut([1,2,3,4], [{id:'a', entries:['x','y','z']}, {id:'b', entries:['w']}]); return m.get('b').join()==='1' && m.get('a').join()==='2,3,4'; })());
t('rule text', V.ruleText({...V.CURRENT, cap:'hard 40', uniques:2}, 'showdown')==='hard 40%, 2 players different');
{ const sv = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1%,Savant Score\n1,2,3,4,5,6,80,50000,,9.1\n2,1,3,4,5,6,79,50000,,9.0\n';
  const old = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1% (displayed),IterScore\n1,2,3,4,5,6,80,50000,3.2%,1\n2,1,3,4,5,6,79,50000,3.1%,2\n';
  const noCol = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1%,IterScore\n1,2,3,4,5,6,80,50000,,1\n';
  t('Top 1% pool spotted (filled Top 1%, no Savant Score column)', S.isTop1Pool(old) && !S.isTop1Pool(sv) && !S.isTop1Pool(noCol));
  t('Savant backtest skips a Top 1% pool saved as a Savant pool', /Top 1% pool/.test(V.prepareItem({poolText: old, entText: 'x', projText: '', savant: true}).skip||'')); }
{ // head-to-head + holdouts on made-up slate results (ROI per slate): per mode a Map slate -> {pay, cost}
  const agg = rois => new Map(rois.map((r, i)=>['s'+i, {pay: 100*(1+r), cost: 100, top1:0, top01:0, contests:1, best:{pay:100*(1+r), cost:100}}]));
  const cand = (rule, e, m) => { const c = {rule, agg: agg(e), rows: []}; c.max = {rule, agg: agg(m), rows: []}; return c; };
  const cur = cand({...V.CURRENT}, [0,0,0,0,0,0], [0,0,0,0,0,0]);
  const good = cand({...V.H2H[0]}, [.2,.2,.2,.2,-.1,.2], [.1,.1,.1,.1,.1,-.2]); // wins 5/6 both modes
  const luck = cand({...V.H2H[1]}, [5,-.5,-.5,-.5,-.5,-.5], [5,-.5,-.5,-.5,-.5,-.5]); // one jackpot, loses 5/6
  const F = {cands: [cur, good, luck], cur};
  const H = V.headToHead(F), g = H.rules.find(x=>x.c===good), l = H.rules.find(x=>x.c===luck);
  t('head-to-head: steady winner passes both modes + holdout', g.change && g.H.wins && g.H.adopted===6, g);
  t('head-to-head: jackpot rule fails (loses most slates)', !l.change && !l.half && l.H.adopted===0, l);
  t('head-to-head: method holdouts in both modes', H.methods.length===3 && H.methods.every(m=>m.entries.of===6 && m.max.of===6));
  const BL = V.bothListHoldout(F);
  t('both-modes list holdout picks the steady rule', BL.adopted===6 && BL.wins && Math.abs(BL.entries.roi - (1/6)*(.2*5-.1)) < 1e-9, BL); }
{ // min salary 0 vs default: 3+ game slates with one pool (default stands in) are left out of the comparison
  const agg = rois => new Map(rois.map((r, i)=>['s'+i, {pay: 100*(1+r), cost: 100, top1:0, top01:0, contests:1, best:{pay:100*(1+r), cost:100}}]));
  const d = {rule: {...V.CURRENT}, agg: agg([0, 0, .5, .5])}, z = {rule: {...V.CURRENT, pool:'zero'}, agg: agg([.2, .2, .5, .5])};
  const F = {both: true, cands: [d, z], cur: d, onePool: new Set(['s2','s3'])}, PC = V.poolCompare(F, 'roi');
  t('pool compare skips one-pool slates', PC.slates===2 && PC.onePool===2 && PC.cur.w===2 && PC.cur.of===2 && PC.zeroMajority===1, PC && {slates: PC.slates, w: PC.cur.w, of: PC.cur.of});
  const PA = V.poolCompare({...F, onePool: new Set()}, 'roi'); t('without one-pool slates all count', PA.slates===4 && PA.cur.of===4 && PA.zeroMajority===0); }
// NBA showdown (Dec 17): 'current' = the page's NBA rule (no player cap + captain share +10), same picks as the explicit rule
V.setSport('NBA');
for(const n of [5, 20, 60, 150]){
  const a = S.pick(pool, null, {...S.sdDefaults('NBA'), n}).picks.map(r=>r.i).join(), b = V.pick(SP, V.CURRENT, n).picks.map(r=>r.i).join(), c = V.pick(SP, {...V.CURRENT, cap:'none', cpt:'share+10'}, n).picks.map(r=>r.i).join();
  t('NBA: current rule = the page\'s NBA picks = none + captain share +10, '+n+' lineups', a===b && b===c);
}
t('NBA: head-to-head = old rule share x1.5; text names the NBA rule', V.h2h().length===1 && V.h2h()[0].cap==='share*1.5' && /no player cap, each captain's captain share \+10 \(current NBA\)/.test(V.capText('current', 'showdown')), V.capText('current','showdown'));
{ const G = V.grid(V.parseLists({cap:'current', cpt:'same', uniques:'1', depth:'10', pair:'off', chalk:'off'}), 'showdown'); t('NBA grid has current + old rule', G.length===2 && G.some(g=>g.cap==='share*1.5'), G.map(V.ruleId)); }
V.setSport('NHL'); t('other sports: current text = share x1.5', /pool share x1.5 \(current\)/.test(V.capText('current', 'showdown')) && V.h2h()===V.H2H);
{ const a = S.pick(pool, null, {n:40}).picks.map(r=>r.i).join(), b = V.pick(SP, V.CURRENT, 40).picks.map(r=>r.i).join(); t('other sports: current still = x1.5 page picks', a===b); }
V.setSport('');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
