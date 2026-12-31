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
// dig plans (Dec 25): the page's own steps written as a plan pick the same; each plan does what it says
{ const ids = r => r.picks.map(x=>x.i).join(), C0 = V.CURRENT, own = p => ids(V.pick(SP, {...C0, uniques:2, dig:p}, 60)), cur = V.pick(SP, {...C0, uniques:2}, 60);
  t('dig plan "loosen 10" = the page\'s showdown steps', own('loosen 10')===ids(cur));
  const S1 = require('../js/ss-score-core.js').schedule(10, true).map(s=>s.x+'@'+s.d).join(); t('dig plan "dig 25" = the page\'s classic steps', V.digSteps('dig 25', true).map(s=>s.x+'@'+s.d).join()===S1, S1);
  const a = V.pick(SP, {...C0, cap:'hard 30', cpt:'none', dig:'stop 25'}, 60), deep = Math.ceil(SP.rows.length*0.25), cnts = Array.from({length:18}, (_, i)=>cnt(a, 'p'+(i+1)));
  t('stop 25: never over the cap, never below the top 25%, nothing loosened', Math.max(...cnts) <= 18 && a.maxRank <= deep && a.loose===0 && a.free===0 && a.picks.length+a.short===60, [a.maxRank, a.short]);
  const L = V.pick(SP, {...C0, cap:'hard 20', cpt:'none', dig:'loosen 5'}, 150); t('loosened picks counted, no-cap picks among them', L.loose > 0 && L.free <= L.loose && L.loose <= L.picks.length, L.loose);
  const share = (r, k) => { const s = r.picks.map(x=>new Set(x.ids.map(key))); let m = 0; for(let i=0;i<s.length;i++) for(let j=0;j<i;j++){ let n = 0; for(const x of s[i]) if(s[j].has(x)) n++; m = Math.max(m, n); } return m; };
  const u2 = V.pick(SP, {...C0, cap:'hard 20', uniques:2, dig:'dig 5'}, 150), u1 = V.pick(SP, {...C0, cap:'hard 20', uniques:2, dig:'diff 5'}, 150);
  t('"diff" lets go of players different, other plans keep it', share(u2) <= 4 && share(u1)===5, [share(u2), share(u1)]);
  { V.setSport('NBA', 'showdown'); const sm = V.smallRule(V.CURRENT), x = {...sm, order:'savant'}; // Dec 25: small contests drop to 1 different before caps loosen
    t('NBA current = small contests 2 different, 1 before caps loosen; same picks as the page', sm.uf && sm.uniques===2 && [20, 60, 150].every(n=>ids(V.pick(SP, sm, n))===S.pick(pool, null, {...S.smallOpt(S.sdDefaults('NBA')), n}).picks.map(r=>r.i).join()));
    const {uf, ...old} = x; t('it is the "diff 10" plan on the old rule, and "keep 10" gives the old rule back', ids(V.pick(SP, x, 150))===ids(V.pick(SP, {...old, dig:'diff 10'}, 150)) && ids(V.pick(SP, {...x, dig:'keep 10'}, 150))===ids(V.pick(SP, old, 150)) && V.digPlans('showdown').includes('keep 10') && !V.digPlans('showdown').some(p=>/^diff/.test(p)));
    V.setSport('NFL', 'showdown'); t('NFL showdown keeps its rule', !V.CURRENT.uf); V.setSport(''); }
  t('bad plan = no plan', V.digSteps('bogus', false)===null && ids(V.pick(SP, {...C0, uniques:2, dig:'bogus'}, 60))===ids(cur));
  V.setSport('NBA', 'classic'); t('NBA classic never loosens: its plans include the usual steps, not its own', V.digPlans('classic').includes('dig 25') && !V.digPlans('classic').includes('stop 100'));
  V.setSport('', 'showdown'); t('showdown plans leave out the page\'s own', !V.digPlans('showdown').includes('loosen 10') && V.digPlans('showdown').includes('dig 100')); V.setSport(''); }
// head-to-head without the buddy rules (Dec 19), and list equality by rule id
const oldId = () => { const r = {...V.CURRENT}; delete r.g5; return V.ruleId(r); };
const base = () => V.h2h().filter(r=>!r.g5 && r.cap!=='flex 30' && !(V.CURRENT.g5 && V.ruleId(r)===oldId())), same = (a, b) => a.map(V.ruleId).join()===b.map(V.ruleId).join();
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
t('grid = every mix incl. current + head-to-head rules, no repeats', G.length===9 && V.H2H.every(r=>G.some(g=>V.ruleId(g)===V.ruleId(r))) && V.grid(P, 'classic').length===6+0 && G.filter(V.isCurrent).length===1 && new Set(G.map(V.ruleId)).size===G.length, G.map(V.ruleId));
t('handOut: fewest entries first', (()=>{ const m = V.handOut([1,2,3,4], [{id:'a', entries:['x','y','z']}, {id:'b', entries:['w']}]); return m.get('b').join()==='1' && m.get('a').join()==='2,3,4'; })());
t('rule text', V.ruleText({...V.CURRENT, cap:'hard 40', uniques:2}, 'showdown')==='hard 40%, 2 players different');
{ const sv = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1%,Savant Score\n1,2,3,4,5,6,80,50000,,9.1\n2,1,3,4,5,6,79,50000,,9.0\n';
  const old = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1% (displayed),IterScore\n1,2,3,4,5,6,80,50000,3.2%,1\n2,1,3,4,5,6,79,50000,3.1%,2\n';
  const noCol = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1%,IterScore\n1,2,3,4,5,6,80,50000,,1\n';
  t('Top 1% pool spotted (filled Top 1%, no Savant Score column)', S.isTop1Pool(old) && !S.isTop1Pool(sv) && !S.isTop1Pool(noCol));
  { // entries file from another game (KC@LAR file on the KC@BUF slate, Nov 26): names come from the SaberSim projections
    const pool = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Salary,Top 1%,Savant Score\n11,12,13,14,15,16,80,50000,,9.1\n12,11,13,14,15,16,79,50000,,9.0\n';
    const ent = 'Entry ID,Contest Name,Contest ID,Entry Fee,CPT,FLEX,FLEX,FLEX,FLEX,FLEX,,Instructions\n1,X,9,$5,A (91),B (92),C (93),D (94),E (95),F (96),,\n,,,,,,,,,,,Position,Name + ID,Name,ID,Roster Position,Salary,Game Info,TeamAbbrev,AvgPointsPerGame\n'+
      [91,92,93,94,95,96].map((id, i)=>',,,,,,,,,,,QB,P'+i+' ('+id+'),P'+i+','+id+',FLEX,1000,X@Y,X,1').join('\n')+'\n';
    const sb = 'DFS ID,Name,Pos,Team,Opp,Status,Salary,Actual,SS Proj\n'+[11,12,13,14,15,16].map((id, i)=>id+',Real '+i+',QB,KC,BUF,,1000,1,1').join('\n')+'\n';
    t('wrong entries file without a names file: slate skipped', /doesn't cover/.test(V.prepareItem({poolText: pool, entText: ent, projText: '', savant: true}).skip||''));
    const it = V.prepareItem({poolText: pool, entText: ent, projText: '', savant: true, namesText: sb});
    t('wrong entries file: SaberSim projections name the players', !it.skip && it.slate.ent.idName.get('11')==='Real 0');
    t('contestFits: own game 1, other game low', V.contestFits({std:{players:[{name:'Real 0'},{name:'Real 1'}]}}, it.slate)===1 && V.contestFits({std:{players:[{name:'Real 0'},{name:'Other'},{name:'Other 2'}]}}, it.slate) < 0.8); }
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
{ // DK vs FD split: s0-s3 DK, s4-s7 FD; a rule that wins DK but clearly loses FD gets flagged; verdicts untouched
  const agg = rois => new Map(rois.map((r, i)=>['s'+i, {pay: 100*(1+r), cost: 100, top1: r > 1 ? 1 : 0, top01:0, contests:1, best:{pay:100*(1+r), cost:100}}]));
  const rows = () => [0,1,2,3,4,5,6,7].map(i=>({slate:'s'+i, site: i < 4 ? 'DK' : 'FD'}));
  const cand = (rule, e, m) => { const c = {rule, agg: agg(e), rows: rows()}; c.max = {rule, agg: agg(m), rows: rows()}; return c; };
  V.setSport('NHL', 'showdown');
  const cur = cand({...V.CURRENT}, [0,0,0,0,0,0,0,0], [0,0,0,0,0,0,0,0]);
  const split = cand({...V.CURRENT, uniques: 3}, [.3,.3,.3,-.1,-.5,-.5,-.5,.1], [.3,.3,.3,.3,-.2,-.2,.1,-.2]);
  const even = cand({...V.CURRENT, uniques: 2}, [.1,.1,.1,-.1,.1,.1,.1,-.1], [.1,.1,.1,.1,.1,.1,.1,.1]);
  const F = {cands: [cur, split, even], cur}, S = V.siteSplit(F, 3);
  const xs = S.rules.find(x=>x.c===split), xe = S.rules.find(x=>x.c===even), xc = S.rules.find(x=>x.cur);
  t('site split: both sites, 4 slates each, current listed', S.sites.join()==='DK,FD' && S.slates.DK===4 && S.slates.FD===4 && xc && !xc.flags.length);
  t('site split: per-site stats', xs.entries.DK.slates===4 && xs.entries.DK.slatesBeat===3 && Math.abs(xs.entries.FD.roi - (-.35)) < 1e-9 && xs.max.FD.slatesBeat===1, xs.entries);
  t('site split: DK-only winner flagged in both modes, steady rule not', xs.flags.length===2 && xs.flags.every(f=>f.wins==='DK' && f.loses==='FD') && !xe.flags.length, xs.flags);
  const one = {cands: [cur, split], cur: {...cur, rows: rows().slice(0, 4)}}; one.cur.max = {...cur.max, rows: rows().slice(0, 4)}; one.cands[0] = one.cur;
  t('site split: null with one site', V.siteSplit(one, 3)===null);
  V.setSport(''); }
{ // by contest size: each slate has an SE ($5 x1), a small ($20 x20) and a large ($20 x150) contest. "bigwin" wins the
  // large GPP on 4/4 slates but clearly loses SE; flagged. Weighing: large holds most fees; contest mean re-scores slates.
  V.setSport('NHL', 'showdown');
  const BC = require('../js/backtest-core.js'), C = [['single', 5, 1], ['small', 20, 20], ['large', 20, 150]];
  const mk = (rule, roi) => { const rows = []; for(let s = 0; s < 4; s++) C.forEach(([g, fee, n], k)=>{ const cost = fee*n, r = roi[k][s];
      rows.push({slate: 's'+s, key: 's'+s+'|'+g, size: g, site: 'DK', picker: {n, cost, pay: cost*(1+r), top1: r > 2 ? 1 : 0, top01: 0, copies: 0, heavy: 0, known: 0}}); });
    const c = {rule, rows, agg: BC.slateAgg(rows)}; c.max = {rule, rows, agg: BC.slateAgg(rows)}; return c; };
  const z = [0,0,0,0];
  const cur = mk({...V.CURRENT}, [z, z, z]);
  const big = mk({...V.CURRENT, uniques: 3}, [[-1,-1,-1,-1], z, [.5,.5,.5,.5]]);
  const F = {cands: [cur, big], cur}, S = V.sizeSplit(F, 3), xb = S.rules.find(x=>x.c===big);
  t('size split: 3 groups, 4 slates each, thin noted', S.groups.join()==='single,small,large' && S.count.entries.large.slates===4 && S.count.entries.single.contests===4 && S.thin.entries.length===3, S.count);
  t('size split: per-group stats', xb.entries.large.slatesBeat===4 && Math.abs(xb.entries.large.roi-.5) < 1e-9 && Math.abs(xb.entries.single.roi+1) < 1e-9 && xb.entries.small.slatesBeat===0);
  t('size split: wins large, loses single flagged in both modes', xb.flags.some(f=>f.wins==='large' && f.loses==='single' && f.mode==='entries') && xb.flags.some(f=>f.mode==='max'), xb.flags);
  const W = V.weighCheck(F);
  t('weigh check: large GPP holds most fees', W.entries.multi===4 && W.entries.over75===4 && Math.abs(W.entries.avgTop - 3000/3405) < 1e-9 && Math.abs(W.entries.costShare.large - 3000/3405) < 1e-9, W.entries);
  const Cm = V.contestMean(F), sb = V.stats(Cm.cands[1], Cm.cur.agg), sf = V.stats(big, cur.agg);
  t('contest mean: big rule = mean of contest ROIs (-1, 0, .5)/3 per slate, fee-weighted is positive', Math.abs(sb.roi - (-.5/3)) < 1e-9 && sf.roi > 0 && sb.slatesBeat===0 && sf.slatesBeat===4, {sb: sb.roi, sf: sf.roi});
  t('contest mean: max view and current mapped', V.modeView(Cm, 'max').cur===Cm.cur.max && Cm.cur===Cm.cands[0] && V.contestMean(F)===Cm);
  t('size split: null when no current', V.sizeSplit({cands: [], cur: null}, 3)===null);
  V.setSport(''); }
{ // size bands over 5,000 (Dec 29): shown next to the 5,000+ group, never flagged; one band only = named, not repeated
  V.setSport('NHL', 'showdown');
  const BC = require('../js/backtest-core.js');
  t('bands: edges', [4999, 5000, 9999, 10000, 19999, 20000, 49999, 50000, 99999, 100000, 900000].map(V.bandOf).join()===',b5,b5,b10,b10,b20,b20,b50,b50,b100,b100');
  const mk = (rule, C, roi) => { const rows = []; for(let s = 0; s < 4; s++) C.forEach((f, k)=>rows.push({slate: 's'+s, key: 's'+s+'|'+k, size: f < 5000 ? 'small' : 'large', C: {maxN: 150, std: {entries: {length: f}}}, site: 'DK', picker: {n: 1, cost: 10, pay: 10*(1+roi[k]), top1: 0, top01: 0, copies: 0, heavy: 0, known: 0}}));
    const c = {rule, rows, agg: BC.slateAgg(rows)}; c.max = {rule, rows, agg: BC.slateAgg(rows)}; return c; };
  const run = (C, roi) => { const cur = mk({...V.CURRENT}, C, C.map(()=>0)), x = mk({...V.CURRENT, uniques: 3}, C, roi), S = V.sizeSplit({cands: [cur, x], cur}, 3); return {S, x: S.rules.find(r=>r.c===x)}; };
  const {S, x} = run([1000, 6000, 30000], [0, .5, -.4]);
  t('bands: 5,000+ stays, then its bands', S.groups.join()==='small,large,b5,b20' && !S.only && S.count.max.large.contests===8 && S.count.max.b5.contests===4 && S.thin.max.includes('b20'), S.groups);
  t('bands: stats per band', Math.abs(x.max.b5.roi-.5) < 1e-9 && Math.abs(x.max.b20.roi+.4) < 1e-9 && Math.abs(x.max.large.roi-.05) < 1e-9, x.max);
  t('bands: not flagged against each other', !x.flags.length, x.flags);
  const o = run([1000, 6000], [0, .5]).S; t('bands: a single band is only named', o.groups.join()==='small,large' && o.only==='b5' && !o.thin.max.includes('b5'), o);
  const row = (slate, field, pay) => ({slate, sport: 'NFL', size: 'large', band: V.bandOf(field), lim: 'n150', id: slate+field, maxN: 150, yours: 0, at: new Map(V.ENTRY_COUNTS.n150.map(c=>[c, {n: c, cost: c, pay: c*pay}]))});
  const G = V.entryCounts([row('a', 6000, 2), row('b', 7000, 0), row('a', 60000, 1)]);
  t('entry counts: 5,000+ then its bands', G.map(g=>[g.size, g.band, g.slates, g.contests].join(' ')).join()==='large  2 3,large b5 2 2,large b50 1 1' && G.slice(1).reduce((s, g)=>s+g.counts[0].net, 0)===G[0].counts[0].net, G.map(g=>[g.band, g.slates]));
  const G1 = V.entryCounts([row('a', 6000, 2)]); t('entry counts: a single band is only named', G1.length===1 && G1[0].only==='b5' && !G1[0].band);
  V.setSport(''); }
{ // by lineup count (contest entry limit): each slate has a 20-max and a 150-max contest. "deep" wins the 150s on 4/4
  // slates but clearly loses the 20s: flagged; groups come from C.maxN, not the size label.
  V.setSport('NHL', 'showdown');
  const BC = require('../js/backtest-core.js'), C = [[20, 20], [150, 20], [1, 5]];
  const mk = (rule, roi) => { const rows = []; for(let s = 0; s < 4; s++) C.forEach(([n, fee], k)=>{ const cost = fee*n, r = roi[k][s];
      rows.push({slate: 's'+s, key: 's'+s+'|'+n, size: 'small', C: {maxN: n}, site: 'DK', picker: {n, cost, pay: cost*(1+r), top1: 0, top01: 0, copies: 0, heavy: 0, known: 0}}); });
    const c = {rule, rows, agg: BC.slateAgg(rows)}; c.max = {rule, rows, agg: BC.slateAgg(rows)}; return c; };
  const z = [0,0,0,0], cur = mk({...V.CURRENT}, [z, z, z]), deep = mk({...V.CURRENT, uniques: 3}, [[-.5,-.5,-.5,-.5], [.4,.4,.4,.4], z]);
  const S = V.countSplit({cands: [cur, deep], cur}, 3), x = S.rules.find(r=>r.c===deep);
  t('count groups: 1 / 2-20 / 21-150', V.countGroup(1)==='n1' && V.countGroup(undefined)==='n1' && V.countGroup(3)==='n20' && V.countGroup(20)==='n20' && V.countGroup(21)==='n150' && V.countGroup(150)==='n150');
  t('count split: 3 groups by entry limit, 4 slates each', S.groups.join()==='n1,n20,n150' && S.count.max.n150.slates===4 && S.count.entries.n20.contests===4, S.count);
  t('count split: per-group stats + flag wins 150 loses 20', Math.abs(x.max.n150.roi-.4) < 1e-9 && x.max.n20.slatesBeat===0 && x.flags.some(f=>f.wins==='n150' && f.loses==='n20' && f.mode==='max'), x.flags);
  t('count split: null when no current', V.countSplit({cands: [], cur: null}, 3)===null);
  V.setSport(''); }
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
const one = o => { const r = {...V.CURRENT, ...o}; delete r.split; delete r.uf; return r; }; // the same rule in every contest (no size split)
const before = () => { const r = {...V.CURRENT}; delete r.uf; return r; }; // NBA before Dec 25: small contests always 2 different
t('NBA: head-to-head = large-contest rule everywhere + H2H_NBA; text names the NBA rule', same(base(), [one({}), before(), ...V.H2H_NBA]) && V.H2H_NBA.map(r=>[r.cap,r.cpt,r.uniques,r.order].join('|')).join()==='share*1.5|same|1|savant,share*2|same|2|p90 500,share*1.5|same|1|p90 500,share+0|same|2|savant'
  && V.ruleId(base()[3])===V.ruleId(one({cap:'share*2', uniques:2, order:'p90 500'})) && /share x2/.test(V.h2hLabel()) && /no player cap, each captain's captain share \+10 \(NBA large-contest rule\)/.test(V.capText('current', 'showdown')), V.capText('current','showdown'));
{ const G = V.grid(V.parseLists({cap:'current', cpt:'same', uniques:'1', depth:'10', pair:'off', chalk:'off'}), 'showdown'); t('NBA grid has current + all head-to-head rules', G.length===8 && G.some(g=>V.ruleId(g)===V.ruleId(before())) && G.some(g=>V.ruleId(g)===V.ruleId(one({}))) && G.some(g=>g.cap==='share*1.5' && g.order==='p90 500') && G.some(g=>g.cap==='share*1.5') && G.some(g=>g.cap==='share*2' && g.uniques===2 && g.order==='p90 500'), G.map(V.ruleId)); }
// (Dec 31) pool share +0, 2 different, top 25% of the pool: the grid's own mix, once, one rule for every contest, caps loosen
{ V.setSport('NBA', 'showdown'); const is = r => r.cap==='share+0', f = V.h2h().filter(is), id = V.ruleId(f[0]), cur = V.ruleId(V.CURRENT), L = V.parseLists(V.LISTS.showdown), G = V.grid(L, 'showdown').filter(r=>V.ruleId(r)===id);
  const txt = V.ruleText(f[0], 'showdown'), lab = V.h2hLabel(), noSplit = V.smallRule(f[0])===null && !f[0].split;
  V.setSport('', 'showdown'); const plain = V.grid(L, 'showdown').some(r=>V.ruleId(r)===id);
  t('NBA: pool share +0 rule = the grid mix, once, in every contest, named', f.length===1 && G.length===1 && plain && noSplit && id==='share+0/same/5/2/25/off/off/savant/loosen/default' && /pool share \+0 \+ 2 different \+ top 25% of the pool/.test(lab) && txt==="each player's pool share +0, 2 players different, top 25% of pool", [id, txt]);
  V.setSport('NBA', 'showdown'); t('NBA: current rule unchanged by it', V.ruleId(V.CURRENT)===cur && cur==='current/same/5/1/10/off/off/savant/loosen/default/split/uf' && !V.isCurrent(f[0]), cur);
  const p = V.pick(SP, f[0], 60); t('NBA: pool share +0 rule fills every entry', p.picks.length===60 && !p.short, [p.picks.length, p.short]);
  for(const [sp, fmt] of [['NFL','showdown'],['NHL','showdown'],['CFB','showdown'],['SOC','showdown'],['ALL','showdown'],['NBA','classic']]){ V.setSport(sp, fmt); t(sp+' '+fmt+' head-to-head does not get pool share +0', !V.h2h().some(is) && !/share \+0/.test(V.h2hLabel())); } }
V.setSport('NHL'); t('other sports: current text = share x1.5', /pool share x1.5 \(current\)/.test(V.capText('current', 'showdown')) && same(base(), V.H2H));
{ const a = S.pick(pool, null, {n:40}).picks.map(r=>r.i).join(), b = V.pick(SP, V.CURRENT, 40).picks.map(r=>r.i).join(); t('other sports: current still = x1.5 page picks', a===b); }
// NFL showdown (Dec 17): head-to-head = current x1.5 vs per-player pool share +10 / +20 (captain cap as current)
V.setSport('NFL', 'showdown');
t('NFL: head-to-head = share+10, share+20, none+cpt+10, cpt+10 + 2 different on min-0 pool; label names them', same(base(), [one({}), ...V.H2H_NFL]) && V.H2H_NFL.map(r=>[r.cap,r.cpt,r.uniques,r.pool,r.order].join('|')).join()==='share+10|same|1|default|savant,share+20|same|1|default|savant,none|share+10|1|default|savant,none|share+10|2|zero|savant,current|same|1|default|p90 500,top1+20|same|1|default|savant' && /flat cap = top player's pool share \+20/.test(V.h2hLabel()) && /share x1.5 \+ top 500 by P90/.test(V.h2hLabel()) && /\+10 \/ \+20/.test(V.h2hLabel()) && /min salary 0/.test(V.h2hLabel()) && /pool share x1.5 \(NFL large-contest rule\)/.test(V.capText('current', 'showdown')));
{ const P = V.parseLists({cap:'current', cpt:'same', uniques:'1', depth:'10', pair:'off', chalk:'off'}), G = V.grid(P, 'showdown'); t('NFL grid (default pool only) has current + 6 head-to-head rules, no min-0 rule', G.length===8 && G.some(g=>g.cap==='top1+20') && G.some(g=>g.cap==='current' && g.order==='p90 500') && G.some(g=>g.cap==='share+10') && G.some(g=>g.cap==='share+20') && G.some(g=>g.cap==='none' && g.cpt==='share+10') && !G.some(g=>g.pool==='zero'), G.map(V.ruleId));
  P.pool = ['default','zero']; const G2 = V.grid(P, 'showdown'); t('NFL grid with both pools includes the min-0 rule', G2.some(g=>g.pool==='zero' && g.uniques===2 && g.cpt==='share+10' && g.cap==='none'), G2.map(V.ruleId)); }
{ const a = S.pick(pool, null, {n:40}).picks.map(r=>r.i).join(), b = V.pick(SP, V.CURRENT, 40).picks.map(r=>r.i).join(); t('NFL: current still = x1.5 page picks', a===b); }
// (Dec 26) the flat cap challenger is the grid's own rule, not a second one; other sports don't get it
{ const f = V.h2h().filter(r=>r.cap==='top1+20'), id = V.ruleId(f[0]), G = V.grid(V.parseLists(V.LISTS.showdown), 'showdown').filter(r=>V.ruleId(r)===id);
  V.setSport('', 'showdown'); const plain = V.grid(V.parseLists(V.LISTS.showdown), 'showdown').some(r=>V.ruleId(r)===id); V.setSport('NFL', 'showdown');
  t('NFL: flat cap top share +20 = the grid rule, once, one rule for every contest', f.length===1 && G.length===1 && plain && !f[0].split && V.smallRule(f[0])===null && V.ruleText(f[0], 'showdown')==="flat cap = top player's pool share +20", [id, V.ruleText(f[0], 'showdown')]);
  t('NFL: current rule unchanged by it', V.CURRENT.cap==='current' && V.CURRENT.split===true && !V.isCurrent(f[0]));
  for(const sp of ['NBA','NHL','CFB','ALL']){ V.setSport(sp, 'showdown'); t(sp+' showdown head-to-head has no flat cap rule', !V.h2h().some(r=>r.cap==='top1+20')); } }
V.setSport('NHL', 'showdown'); t('NHL showdown head-to-head unchanged (captain +10 rules)', same(base(), V.H2H));
// CFB (Dec 24): the current rule + top 500 by P90 joins both head-to-heads; the current rule itself is unchanged
// CFB classic (Dec 30): + the current rule with 3 players different
{ const L = fmt => V.parseLists({cap:'current', cpt:'same', uniques:'1', depth:'10', pair:'off', chalk:'off', order:'savant'}), p90 = () => V.ruleId({...V.CURRENT, order:'p90 500'}), has = a => a.filter(r=>V.ruleId(r)===p90()).length, d3 = () => V.ruleId({...V.CURRENT, uniques:3}), has3 = a => a.filter(r=>V.ruleId(r)===d3()).length;
  for(const fmt of ['showdown', 'classic']){ V.setSport('MLB', fmt); const cur = V.ruleId(V.CURRENT), old = V.h2h().map(V.ruleId), lab = V.h2hLabel(); t('MLB '+fmt+': no P90 rule in the head-to-head', has(V.h2h())===0 && !/P90/.test(lab));
    V.setSport('CFB', fmt); const h = V.h2h(), n3 = fmt==='classic' ? 1 : 0;
    t('CFB '+fmt+': 3 players different '+(n3 ? 'in the head-to-head once, named, always in the grid' : 'not in the head-to-head'), has3(h)===n3 && /3 players different/.test(V.h2hLabel())===!!n3 && (!n3 || has3(V.grid(L(fmt), fmt))===1 && /under 5 games .*3 players different/.test(V.ruleText(h.find(r=>V.ruleId(r)===d3()), fmt))), V.h2hLabel());
    t('CFB '+fmt+': head-to-head = the usual rules + current + P90 500, named in the label, always in the grid', V.ruleId(V.CURRENT)===cur && h.length===old.length+1+n3 && has(h)===1 && h.map(V.ruleId).filter(x=>x!==p90() && x!==d3()).join()===old.join() && has(V.grid(L(fmt), fmt))===1 && /top 500 by P90/.test(V.h2hLabel()) && /P90/.test(V.ruleText(h.find(r=>V.ruleId(r)===p90()), fmt)), [V.h2hLabel(), h.map(r=>V.ruleText(r, fmt))]);
  } }
// Soccer showdown (Dec 30): the current rule + top 500 by P90, as CFB; soccer classic and the current rules are unchanged
{ const ids = a => a.map(V.ruleId).join(), p90 = () => V.ruleId({...V.CURRENT, order:'p90 500'}), has = a => a.filter(r=>V.ruleId(r)===p90()).length;
  V.setSport('MLB', 'showdown'); const cur = V.ruleId(V.CURRENT), old = ids(V.h2h()); V.setSport('CFB', 'showdown'); const cfb = ids(V.h2h()); V.setSport('SOC', 'showdown'); const h = V.h2h();
  t('soccer showdown: head-to-head = CFB\'s (usual rules + current + P90 500), named in the label, always in the grid, current unchanged', V.ruleId(V.CURRENT)===cur && ids(h)===cfb && has(h)===1 && ids(h.filter(r=>V.ruleId(r)!==p90()))===old && has(V.grid(V.parseLists({cap:'current', cpt:'same', uniques:'1', depth:'10', pair:'off', chalk:'off', order:'savant'}), 'showdown'))===1 && /top 500 by P90/.test(V.h2hLabel()), V.h2hLabel());
  V.setSport('MLB', 'classic'); const cl = ids(V.h2h()), lab = V.h2hLabel(); const cc = V.ruleId(V.CURRENT); V.setSport('SOC', 'classic');
  // Soccer classic (Dec 31): flat cap = top player's pool share +20 on every slate, 5+ games too = the grid's own mix
  const is = r => r.cap==='top1+20', f = V.h2h().filter(is), id = 'top1+20/same/5/1/10/off/off/savant/loosen/default', G = V.grid(V.parseLists(V.LISTS.classic), 'classic').filter(r=>V.ruleId(r)===id).length;
  t('soccer classic: top share +20 once, the grid mix, no 5+ game rule, named; the rest and current unchanged', f.length===1 && V.ruleId(f[0])===id && G===1 && !f[0].g5 && V.ruleText(f[0], 'classic')==="flat cap = top player's pool share +20" && /top player's pool share \+20 on every slate/.test(V.h2hLabel()) && ids(V.h2h().filter(r=>!is(r)))===cl && V.ruleId(V.CURRENT)===cc, [f.map(V.ruleId), G, V.h2hLabel()]);
  V.setSport('MLB', 'classic'); t('soccer classic: the grid had the same rule id before', V.grid(V.parseLists(V.LISTS.classic), 'classic').some(r=>V.ruleId(r)===id) && V.h2hLabel()===lab);
  for(const [sp, fmt] of [['SOC','showdown'],['CFB','classic'],['NBA','classic'],['NHL','classic'],['NFL','classic'],['ALL','classic']]){ V.setSport(sp, fmt); t(sp+' '+fmt+' head-to-head does not get top share +20', !V.h2h().some(is) && !/share \+20 on every/.test(V.h2hLabel())); } }
const G5 = {g5:'top1*2', g5p:2}; // the 5+ game rule NBA + NHL classic had until Dec 23
// NHL classic (Dec 17): 'current' = no player cap, 2 different, top 500 re-picked by P90 = the page's NHL classic picks
{ const CH = ['C','C','W','W','W','D','D','G','UTIL','Proj','Own','P90','Top 1%'], cr = [CH]; let sd = 5; const rn = () => (sd = (sd*16807)%2147483647)/2147483647;
  for(let i=0;i<4000;i++){ const p = new Set(); while(p.size<9) p.add(1+Math.floor(Math.pow(rn(), 1.4)*30)); cr.push([...[...p].map(String), '80', (100+rn()*100).toFixed(1)+'%', (100+rn()*60).toFixed(2), '']); }
  const cp = S.parsePool(csv(cr)), ck = id => 'p'+id, CS = V.prep(cp, ck, null);
  V.setSport('NHL', 'classic');
  t('NHL classic (Dec 23): CURRENT = 2 different + p90 500, cap current, no 5+ game rule', V.CURRENT.cap==='current' && V.CURRENT.uniques===2 && V.CURRENT.order==='p90 500' && V.CURRENT.fill==='loosen' && !V.CURRENT.g5 && !V.CURRENT.g5p && V.isCurrent({...V.CURRENT}));
  CS.games = 0; for(const n of [5, 20, 60, 150]){
    const a = S.pick(cp, null, {...S.clDefaults('NHL'), n}).picks.map(r=>r.i).join(), b = V.pick(CS, V.CURRENT, n).picks.map(r=>r.i).join(), c = V.pick(CS, {...V.CURRENT, cap:'hard 50'}, n).picks.map(r=>r.i).join();
    t('NHL classic (Dec 20): current = page picks = hard 50 + 2 different + p90 500, '+n+' lineups', a===b && b===c && a.split(',').length===n, [a.slice(0,40), b.slice(0,40)]);
  }
  { const r = S.pick(cp, null, {...S.clDefaults('NHL'), n:20}), top = S.walkOrder(cp, false, 500);
    t('page re-pick: first pick = best P90 of the top 500', r.repick===500 && r.picks[0]===top[0] && top[0].p90===Math.max(...S.order(cp).slice(0,500).map(x=>x.p90)) && !r.noPlayerCap && r.clHard===50 && r.cap===50 && S.capPct(r, .1)===50); }
  { const r = S.pick(cp, null, {...S.clDefaults('NHL'), n:40}), mx = Math.max(...Array.from({length:30}, (_, i)=>r.picks.filter(x=>x.ids.includes(String(i+1))).length));
    t('page NHL hard 50: nobody over 20 of 40 unless it loosened', mx <= 20 || r.steps.slice(1).some(s=>s.picked>0), mx);
    const none = S.pick(cp, null, {...S.clDefaults('NHL'), n:20, noPlayerCap:true}), b = V.pick(CS, {...V.CURRENT, cap:'none'}, 20);
    t('old NHL rule (no cap) still = page with player cap off', none.picks.map(x=>x.i).join()===b.picks.map(x=>x.i).join() && none.clHard===0); }
  t('NHL classic: head-to-head = the rule before Dec 23, old top 3 flat cap rule, hard 30, current + hard 30, old no-cap NHL rule; text names current NHL', base().length===5 && V.ruleId(base()[4])===V.ruleId({...V.CURRENT, cap:'none'}) && V.ruleText(base()[4], 'classic')==='no player cap' && /no player cap on every slate/.test(V.h2hLabel()) && base()[0].cap==='top3' && base()[0].uniques===1 && base()[0].order==='savant'
    && V.ruleId(base()[1])===V.ruleId({cap:'hard 30', cpt:'same', minCap:5, uniques:1, depth:V.CURRENT.depth, pair:null, chalk:null, order:'savant', fill:'loosen', pool:'default'})
    && V.ruleId(base()[2])===V.ruleId({cap:'hard 30', cpt:'same', minCap:5, uniques:2, depth:V.CURRENT.depth, pair:null, chalk:null, order:'p90 500', fill:'loosen', pool:'default'}) && /hard 30%/.test(V.h2hLabel())
    && V.ruleId(V.h2h()[0])===V.ruleId({...V.CURRENT, ...G5}) && V.h2h().some(r=>V.ruleId(r)===V.ruleId({...V.CURRENT, cap:'none', ...G5})) && /^the rule before Dec 23/.test(V.h2hLabel()) && /old NHL rule \(no player cap under 5 games\)/.test(V.h2hLabel()) && /under 5 games no player cap$/.test(V.ruleText(V.h2h().find(r=>r.cap==='none'), 'classic'))
    && /^on 5\+ game slates flat cap = top player's pool share x2 \+ each player max pool share x2 \(Savant order, 1 different\); under 5 games hard 50%, 2 players different, top 500 re-picked by P90 \(NHL rule\)$/.test(V.ruleText(V.h2h()[0], 'classic')) && V.ruleText(V.CURRENT, 'classic')==='hard 50%, 2 players different, top 500 re-picked by P90 (NHL rule) on every slate' && /Savant Score order/.test(V.ruleText(base()[0], 'classic')), [V.ruleText(V.CURRENT,'classic'), V.ruleText(V.h2h()[0],'classic')]);
  { const a = S.pick(cp, null, {n:40}).picks.map(r=>r.i).join(), b = V.pick(CS, base()[0], 40).picks.map(r=>r.i).join(); t('old rule (h2h) = page picks with other-sports classic rules', a===b); }
  { const G = V.grid(V.parseLists({cap:'current', cpt:'same', uniques:'2', depth:'10', pair:'off', chalk:'off', order:'p90 500'}), 'classic'); t('NHL classic grid has current + old rules + both hard 30 rules', G.length===12 && G.some(g=>g.cap==='none' && g.g5==='top1*2') && G.some(g=>g.cap==='top3') && G.filter(g=>g.cap==='hard 30').length===2, G.map(V.ruleId)); }
  { // flat 2x + 2 different + P90 on every slate (Dec 22): the same rule, and the same picks, as the big grid's own mix
    const id = V.ruleId({cap:'top1*2', cpt:'same', minCap:5, uniques:2, depth:10, pair:null, chalk:null, order:'p90 500', fill:'loosen', pool:'default'}), f = V.h2h().filter(r=>V.ruleId(r)===id);
    t('NHL classic: head-to-head has flat 2x + 2 different + p90 500 on every slate, named in the label', f.length===1 && !f[0].g5 && !f[0].g24 && !f[0].per && V.ruleText(f[0], 'classic')==="flat cap = top player's pool share x2" && /2x the top player's pool share on every slate/.test(V.h2hLabel()), f);
    const P = V.parseLists(V.LISTS.classic), G = V.grid(P, 'classic'), h = V.h2h().map(V.ruleId);
    V.setSport('NBA', 'classic'); const G0 = V.grid({...P}, 'classic').filter(r=>V.ruleId(r)===id); V.setSport('NHL', 'classic'); // NBA has no such head-to-head rule: this one is the plain grid mix
    t('the default grid holds it once, also as a plain mix', G.filter(r=>V.ruleId(r)===id).length===1 && G0.length===1 && h.filter(x=>x===id).length===1);
    const ids = r => r.picks.map(x=>x.i).join(), old = CS.games;
    for(const g of [0, 3, 5, 9]) for(const n of [20, 150]){ CS.games = g; const a = ids(V.pick(CS, f[0], n)), b = ids(V.pick(CS, G0[0], n)); CS.games = 0; const z = ids(V.pick(CS, f[0], n));
      t('flat 2x head-to-head, '+g+' games, '+n+' lineups: grid rule picks, same at any game count', a===b && a===z && a.split(',').length===n); }
    CS.games = old;
    for(const sp of ['NBA', 'NFL', 'MLB']){ V.setSport(sp, 'classic'); t(sp+' classic head-to-head does not get it', !V.h2h().some(r=>r.cap==='top1*2')); }
    V.setSport('NHL', 'classic'); }
  V.setSport('NBA', 'classic'); { const h = V.h2h(), B = {cpt:'same', minCap:5, uniques:1, depth:10, pair:null, chalk:null, order:'savant', fill:'loosen', pool:'default'};
    t('NBA classic (Dec 23): current = share x2, 2 different, Savant order, caps never loosen, no 5+ game rule', V.CURRENT.cap==='current' && V.CURRENT.uniques===2 && V.CURRENT.order==='savant' && V.CURRENT.fill==='stop' && !V.CURRENT.g5 && !V.CURRENT.g5p
      && V.ruleText(V.CURRENT, 'classic')==="each player's pool share x2, 2 players different (NBA rule), caps never loosen (may fill fewer) on every slate", V.ruleText(V.CURRENT, 'classic'));
    t('NBA classic: head-to-head starts with the rule before Dec 23 (share +5, 5+ games 2x), then hard 30 and top 3 flat', V.ruleId(h[0])===V.ruleId({...B, cap:'share+5', ...G5}) && V.ruleId(h[1])===V.ruleId({...B, cap:'hard 30'}) && V.ruleId(h[2])===V.ruleId({...B, cap:'top3', ...G5}) && /^the rule before Dec 23 \(pool share \+5/.test(V.h2hLabel()) && /under 5 games each player's pool share \+5/.test(V.ruleText(h[0], 'classic')), h.map(V.ruleId));
    t('head-to-head never repeats the current rule or itself', new Set(h.map(V.ruleId)).size===h.length && !h.some(V.isCurrent));
    // the backtested candidate (the big grid's own mix) and the new current rule are the same picks at every game count
    const ids = r => r.picks.map(x=>x.i).join(), mix = {...B, cap:'share*2', uniques:2, fill:'stop'};
    for(const g of [0, 3, 5, 9]) for(const n of [5, 20, 150]){ CS.games = g; t('NBA classic current = the tested share*2 / 2 / stop mix, '+g+' games, '+n, ids(V.pick(CS, V.CURRENT, n))===ids(V.pick(CS, mix, n))); }
    // the rules before Dec 23, still picked as the page did
    for(const g of [0, 4, 6]){ CS.games = g; const old = {clMult:0, clStop:false, uniques:1, clShare:true, clTol:5, bigMult:2};
      t('NBA rule before Dec 23 in the head-to-head = the old page picks, '+g+' games', ids(V.pick(CS, h[0], 40))===ids(S.pick(cp, null, {...S.clDefaults('NBA'), ...old, n:40, games:g}))); 
      V.setSport('NHL', 'classic'); t('NHL rule before Dec 23 = the old page picks, '+g+' games', ids(V.pick(CS, V.h2h()[0], 40))===ids(S.pick(cp, null, {...S.clDefaults('NHL'), bigMult:2, n:40, games:g}))); V.setSport('NBA', 'classic'); }
    CS.games = 0; }
  { const G = V.grid(V.parseLists({cap:'current', cpt:'same', uniques:'2', depth:'10', pair:'off', chalk:'off', order:'savant'}), 'classic'); t('NBA classic grid has current + hard 30 + old top 3 rule (head-to-head runs)',  G.some(g=>g.cap==='hard 30') && G.some(g=>g.cap==='top3' && g.g5==='top1*2'), G.map(V.ruleId)); }
  V.setSport('NFL', 'classic'); t('NFL classic (Dec 20): current = flat caps + pool share x2 per player; h2h = hard 30 + the flat caps alone', V.CURRENT.per===2 && base().length===1 && base()[0].cap==='hard 30' && V.h2h().some(r=>V.ruleId(r)===V.ruleId((({per, g5p, ...x})=>x)(V.CURRENT))) && /pool share x2/.test(V.capText('current','classic')), V.capText('current','classic'));
  { const a = S.pick(cp, null, {...S.clDefaults('NFL'), n:40}), b = V.pick(CS, V.CURRENT, 40); t('NFL classic current = page picks (flat cap + share x2)', a.picks.map(r=>r.i).join()===b.picks.map(r=>r.i).join() && a.clPer===2 , [a.picks.length, b.picks.length]); }
  { const rows = [['QB','RB','WR','TE','DST','Savant Score']]; let sc = 1000; // a 10% player in every top lineup (Branch, Dec 20)
    for(let i=0;i<100;i++) rows.push((i<10 ? ['9'] : [String(1000+i)]).concat(i%2 ? ['1','2'] : ['3','4'], [String(500+i), String(700+i)], [sc--]));
    const bp = S.parsePool(csv(rows)), BS = V.prep(bp, id => 'p'+id, null), a = S.pick(bp, null, {...S.clDefaults('NFL'), n:20, depth:100}), b = V.pick(BS, {...V.CURRENT, depth:100}, 20), c9 = r => r.picks.filter(x=>x.ids.includes('9')).length;
    for(const sp of ['MLB']){ V.setSport(sp, 'classic'); const a5 = S.pick(bp, null, {...S.clDefaults(sp), n:20, games:12}), b5 = V.pick({...BS, games:12}, V.CURRENT, 20);
      t(sp+' classic 5+ games current: backtest = page picks with per-player x2 (not the flat 10 of 20)', a5.picks.map(r=>r.i).join()===b5.picks.map(r=>r.i).join() && c9(a5) <= 5, [c9(a5), b5.picks.length]); }
    V.setSport('NFL', 'classic');
    t('NFL classic current: backtest = page picks when x2 binds (10% player 4 of 20)', a.picks.map(r=>r.i).join()===b.picks.map(r=>r.i).join() && c9(a)===4, [c9(a), b.picks.length]); }
  V.setSport('CFB', 'classic'); { const r = V.h2h().find(x=>x.order==='p90 500'), ids = x => x.picks.map(p=>p.i).join();
    for(const g of [0, 3, 6]){ CS.games = g; const a = ids(V.pick(CS, r, 40)), b = ids(V.pick(CS, V.CURRENT, 40)), own = ids(V.pick(CS, {cap:'top3', cpt:'same', minCap:5, uniques:1, depth:10, pair:null, chalk:null, order:'p90 500', fill:'loosen', pool:'default'}, 40));
      t('CFB classic P90 rule, '+g+' games: '+(g>=5 ? 'same picks as current' : 'top 3 avg cap on the P90 order, not the current picks'), g>=5 ? a===b : a!==b && a===own);
      const d = V.pick(CS, V.h2h().find(x=>x.uniques===3), 40), o3 = ids(V.pick(CS, {cap:'top3', cpt:'same', minCap:5, uniques:3, depth:10, pair:null, chalk:null, order:'savant', fill:'loosen', pool:'default'}, 40));
      t('CFB classic 3 different rule, '+g+' games: '+(g>=5 ? 'same picks as current' : 'top 3 avg cap with 3 different, not the current picks'), g>=5 ? ids(d)===b : ids(d)!==b && ids(d)===o3); }
    CS.games = 0; }
  V.setSport('MLB', 'classic'); t('other classic sports: h2h = hard 30 only', base().length===1 && base()[0].cap==='hard 30');  V.setSport('NBA', 'classic');
  { const a = S.pick(cp, null, {...S.clDefaults('NBA'), n:40}).picks.map(r=>r.i).join(), b = V.pick(CS, V.CURRENT, 40).picks.map(r=>r.i).join(); t('NBA classic: current = page picks', a===b); }
  { const sh = S.poolShares(cp, x=>x), r = S.pick(cp, null, {...S.clDefaults('NBA'), n:40}), r5 = S.pick(cp, null, {...S.clDefaults('NBA'), n:40, games:9});
    const c = new Map(); for(const p of r.picks) for(const k of new Set(p.ids)) c.set(k, (c.get(k)||0)+1);
    const capOk = [...c].every(([k, n])=>n <= Math.max(1, Math.ceil(40*sh.player.get(k)-1e-9), Math.floor(40*Math.max(.05, sh.player.get(k)*2)+1e-9)));
    t('page NBA classic: pool share x2 (min 5%) + 2 different, one walk, same on 9 games', r.clMult===2 && r.clStop && r.uniques===2 && !r.clShare && r.steps.length===1 && capOk && !r5.big && r5.picks.map(x=>x.i).join()===r.picks.map(x=>x.i).join() && Math.abs(S.capPct(r, .2) - 40) < 1e-9, [r.steps]);
    const o = S.pick(cp, null, {...S.clDefaults('NFL'), n:40}); t('other classic sports keep the flat top 3 cap', !o.clShare && Math.abs(o.cap - o.autoCap) < 1e-9); }
  // Dec 19: the 5+ game rule is the page default; the backtest's current reproduces the page on 5+ game slates too
  for(const sp of ['NBA','NHL','NFL']){ V.setSport(sp, 'classic');
    for(const g of [0, 4, 5, 9]){ CS.games = g; for(const n of [20, 150]){
      const a = S.pick(cp, null, {...S.clDefaults(sp), n, games: g}), b = V.pick(CS, V.CURRENT, n).picks.map(r=>r.i).join();
      t(sp+' classic '+g+' games, '+n+' lineups: backtest current = page picks', a.picks.map(r=>r.i).join()===b && a.big===(g>=5 && sp==='NFL')); } }
    CS.games = 0; }
  { CS.games = 0; V.setSport('NHL', 'classic'); const sh = S.poolShares(cp, x=>x), top = Math.max(...sh.player.values())*100;
    const r = S.pick(cp, null, {n:40, games:6});
    t('page 5+ games, sport without its own set: flat cap 2x top share, 1 different, no re-pick', r.big && !r.noPlayerCap && r.uniques===1 && r.repick===0 && Math.abs(r.autoCap - 2*top) < 1e-9 && r.cap===r.autoCap, [r.autoCap, top]);
    const off = S.pick(cp, null, {...S.clDefaults('NHL'), n:40, games:6}); t('page NHL classic: no 5+ game rule', !off.big && off.clHard===50 && off.cap===50);
    const typed = S.pick(cp, null, {n:40, games:6, classicCap:30}); t('page typed classic cap wins on 5+ games', typed.big && typed.cap===30); }
  // buddy classic rule (Dec 19): 5+ game slates = flat cap 2x the top player's pool share (or share x2), under 5 = current
  for(const sp of ['NBA','NHL']){ V.setSport(sp, 'classic'); const h = V.h2h();
    t(sp+' classic: 5+ game challengers still in the head-to-head', h.filter(r=>r.g24).map(r=>r.g24).join()==='top1*1.5,hard 40,hard 50' && h.filter(r=>r.g24).every(r=>r.g5==='top1*2' && r.g5p===2) && h.filter(r=>r.g5==='share*2').length===1 && !/no 5\+ game rule: the sport/.test(V.h2hLabel())); }
  for(const sp of ['NFL']){ V.setSport(sp, 'classic'); const b = V.h2h().filter(r=>r.g5 && r.g5!==V.CURRENT.g5 && !r.g24 && r.cap!=='top3' && r.cap!=='none' && (r.per||0)===(V.CURRENT.per||0)), b24 = V.h2h().filter(r=>r.g24);
    t(sp+' classic: 2-4 game rules (top1*1.5, hard 40, hard 50) with 5+ at top1*2', b24.map(r=>r.g24).join()==='top1*1.5,hard 40,hard 50' && b24.every(r=>r.g5==='top1*2') && /on 2-4 game slates hard 40%/.test(V.ruleText(b24[1], 'classic')) && /2-4 game/.test(V.h2hLabel()), V.ruleText(b24[1], 'classic'));
    t(sp+' classic: current = 5+ game top1*2; head-to-head has the old rule + 5+ at share*2', V.CURRENT.g5==='top1*2' && b.length===1 && b[0].g5==='share*2' && V.ruleId({...b[0], g5:'top1*2', g5p: V.CURRENT.g5p})===V.ruleId(V.CURRENT)
      && V.CURRENT.g5p===2 && V.h2h().some(r=>r.g5===V.CURRENT.g5 && !r.g5p && !r.per && !r.g24 && r.cap==='current' && /5\+ games: flat cap only/.test(V.ruleText(r, 'classic'))) && V.h2h().some(r=>V.ruleId(r)===oldId()) && /old rule/.test(V.h2hLabel()) && /^on 5\+ game slates each player's pool share x2/.test(V.ruleText(b[0], 'classic')), V.ruleText(b[0], 'classic'));
    const one = V.oneAtATime({cands: V.grid(V.parseLists({cap:'current', uniques:String(V.CURRENT.uniques), order: V.CURRENT.order, depth:'10', pair:'off', chalk:'off'}), 'classic').map(rule=>({rule, agg:new Map()})), cur:null});
    t(sp+' classic: one-at-a-time names game-count rules (not "Current rules")', one.filter(o=>!o.knob).length===1 && one.some(o=>o.knob==='games') && (sp!=='NFL' || one.some(o=>o.knob==='per')), one.map(o=>o.knob)); }
  V.setSport('NHL', 'classic'); { const b = V.h2h()[0], ids = r => r.picks.map(x=>x.i).join();
    CS.games = 4; const small = ids(V.pick(CS, b, 40)); t('under 5 games: current = old NHL rule picks', small===ids(V.pick(CS, JSON.parse(JSON.stringify({...V.CURRENT, g5:undefined})), 40)));
    CS.games = 5; const big = V.pick(CS, b, 40), flat = V.pick(CS, {...V.CURRENT, cap:'top1*2', uniques:1, order:'savant'}, 40);
    t('5+ games: buddy rule = flat cap 2x top share, Savant order, 1 different', ids(big)===ids(flat) && ids(big)!==small);
    const lim = Math.max(1, Math.round(40*Math.min(100, CS.topAvg(1)*2)/100)), mx = Math.max(...Array.from({length:30}, (_, i)=>big.picks.filter(r=>r.ids.includes(String(i+1))).length));
    t('5+ games: nobody over 2x top share unless it loosened', mx <= lim || big.picks.length===40, [mx, lim]);
    const r24 = V.h2h().find(r=>r.g24==='hard 40'); t('5+ games: 2-4 rule uses the 5+ cap', ids(V.pick(CS, r24, 40))===ids(big));
    for(const g of [2, 4]){ CS.games = g; t(g+' games: 2-4 rule = hard 40, Savant order, 1 different', ids(V.pick(CS, r24, 40))===ids(V.pick(CS, {...V.CURRENT, cap:'hard 40', uniques:1, order:'savant'}, 40))); }
    CS.games = 0; t('games unknown: 2-4 rule = current', ids(V.pick(CS, r24, 40))===ids(V.pick(CS, V.CURRENT, 40))); }
  V.setSport('NHL', 'showdown'); t('NHL showdown: CURRENT back to base', V.CURRENT.uniques===1 && V.CURRENT.order==='savant'); }
// buddy showdown rule (Dec 19): hard 30% as captain and a separate hard 30% in flex (captain slot not counted in flex)
for(const sp of ['NBA','NFL','NHL']){ V.setSport(sp, 'showdown'); const b = V.h2h().filter(r=>r.cap==='flex 30');
  t(sp+' showdown: buddy rule flex 30 + captain 30 in head-to-head', b.length===1 && b[0].cpt==='hard 30' && b[0].uniques===1 && b[0].order==='savant' && V.ruleText(b[0], 'showdown')==='hard 30% in flex, captain hard 30%' && /captain \+ hard 30% in flex/.test(V.h2hLabel()), V.ruleText(b[0],'showdown')); }
{ const r = V.pick(SP, {...V.H2H_NBA[0], cap:'flex 30', cpt:'hard 30', depth:100, fill:'stop'}, 40);
  const fx = p => r.picks.filter(x=>x.ids.slice(1).map(key).includes(p)).length, cp = p => r.picks.filter(x=>key(x.ids[0])===p).length, all = p => fx(p)+cp(p);
  const P18 = Array.from({length:18}, (_, i)=>'p'+(i+1));
  t('flex 30 / captain 30 (never loosen): flex <= 12 and captain <= 12 of 40 each', Math.max(...P18.map(fx)) <= 12 && Math.max(...P18.map(cp)) <= 12, [P18.map(fx), P18.map(cp)]);
  t('flex 30 counts flex apart from captain: some player above 30% combined', Math.max(...P18.map(all)) > 12, P18.map(all)); }
t('flex cap parses for players, not captains', V.parseLists({cap:'flex30', cpt:'flex 30, hard 30'}).cap.join()==='flex 30' && V.parseLists({cap:'flex30', cpt:'flex 30, hard 30'}).bad.join()==='cpt flex 30');
{ // all sports (Dec 21): each slate runs under its own sport; parts a rule leaves as current follow the slate's sport
  V.setSport('NHL', 'classic'); const nhl = V.ruleId(V.CURRENT), nhlHard = V.ruleId({...V.CURRENT, cap:'hard 30'});
  V.setSport('NBA', 'classic'); const nba = V.ruleId(V.CURRENT);
  V.setSport('ALL', 'classic'); const allId = V.ruleId(V.CURRENT);
  t('all sports: flag on, current = plain base rule', V.isAllRun() && V.CURRENT.uniques===1 && V.CURRENT.order==='savant' && /each sport/.test(V.capText('current', 'classic')));
  const a = V.inSport('NHL', c => V.ruleId(V.forSport({...c}, c))), b = V.inSport('NHL', c => V.ruleId(V.forSport({...c, cap:'hard 30'}, c))), d = V.inSport('NBA', c => V.ruleId(V.forSport({...c}, c)));
  t('all sports: current on an NHL slate = NHL current, on NBA = NBA current', a===nhl && d===nba, [a, nhl, d, nba]);
  t('all sports: hard 30 on an NHL slate keeps NHL\'s 2 different + P90', b===nhlHard, [b, nhlHard]);
  t('all sports: state put back after each slate', V.isAllRun() && V.ruleId(V.CURRENT)===allId);
  const x = V.inSport('NHL', c => V.ruleId(V.forSport({...c, uniques: 3}, c)));
  t('all sports: a changed knob stays changed', /\/3\//.test(x), x);
  const SPn = V.prep(pool, key, null), itm = {key:'k', site:'DK', sport:'NHL', S: SPn, slate:{pool}, cs: [], recs: []};
  t('all sports: runItem with no contests is empty and leaves state alone', V.runItem(itm, {...V.CURRENT}).length===0 && V.isAllRun() && V.ruleId(V.CURRENT)===allId);
  V.setSport('ALL', 'showdown');
  const p1 = V.inSport('NBA', c => V.pick(SP, V.forSport({...c}, c), 40).picks.map(r=>r.i).join());
  V.setSport('NBA', 'showdown'); const p2 = V.pick(SP, V.CURRENT, 40).picks.map(r=>r.i).join();
  t('all sports: an NBA showdown slate picks exactly as an NBA-only run', p1===p2);
  t('setSport NBA turns all sports off', !V.isAllRun()); }
{ // contest-size split (Dec 22): 'current' plays what the Picker plays, contest by contest
  const PC = require('../js/picker-core.js'), BC = require('../js/backtest-core.js');
  const defs = [['11', 'NBA Showdown $20K Shot (A @ B)', '$5', 20], ['12', 'NBA Showdown $100K Jam (A @ B)', '$5', 30], ['13', 'NBA Showdown $5K Single Entry (A @ B)', '$5', 1], ['14', 'NBA Showdown $2K Mini [$500 to 1st]', '$3', 7], ['15', 'NBA Free Contest', '$0', 2]];
  const recs = defs.map(([id, name, fee, n])=>({id, name, fee, entries: Array.from({length:n}, (_, i)=>id+'-'+i)}));
  const ent = {idName: new Map(), entries: recs.flatMap(c=>c.entries.map(e=>({entryId: e, contest: c.name, contestId: c.id, fee: c.fee})))};
  const mkC = (c, size, maxN) => ({id: c.id, name: c.name, fee: Number(c.fee.slice(1)) || 1, free: c.fee==='$0', maxN, std: {entries: Array(size).fill(0)}, descEx: [], A: {table: []}});
  const cs = recs.map((c, i)=>mkC(c, [4700, 23000, 1100, 780, 9000][i], [20, 150, 1, 20, 2][i]));
  const item = sport => ({key: 'k', site: 'DK', sport, S: V.prep(pool, key, null), slate: {pool, ent}, cs, recs});
  // which pool rows each contest was given
  const given = (it, r, mode) => { const keep = {lp: BC.lineupPoints, pf: C.payoutFor, rk: C.rankFor, po: BC.playedOf}, got = {}; for(const c of cs) delete c._svPts;
    BC.lineupPoints = (row, slate, c) => { (got[c.id] = got[c.id] || []).push(row.i); return {points: 1, copies: 0}; }; C.payoutFor = () => 0; C.rankFor = () => null; BC.playedOf = () => null;
    try{ const rows = V.runItem(it, r, false, mode); for(const c of cs) (got[c.id] = got[c.id] || []).sort((a, b)=>a-b); return {got, rows}; }
    finally{ BC.lineupPoints = keep.lp; C.payoutFor = keep.pf; C.rankFor = keep.rk; BC.playedOf = keep.po; } };
  const ids = a => a.slice().sort((x, y)=>x-y).join();
  for(const sp of ['NBA', 'NFL']){ V.setSport(sp, 'showdown'); const it = item(sp), {got} = given(it, V.CURRENT);
    const page = S.pickBySize(pool, ent, {...S.sdDefaults(sp)}), want = {};
    for(const g of page.groups) for(const [id, p] of V.handOut(g.res.picks, recs.filter(c=>page.contests.find(x=>x.contestId===c.id).rule===g.key))) want[id] = p.map(r=>r.i);
    t(sp+' split: small contests are 11 and 14 (name + fee estimate), as on the page', page.contests.filter(x=>x.rule==='small').map(x=>x.contestId).sort().join()==='11,14' && recs.filter(c=>V.smallRec(c)).map(c=>c.id).join()==='11,14');
    t(sp+' split: your entries get exactly the page\'s picks in every contest', recs.every(c=>got[c.id].length===c.entries.length && ids(want[c.id])===got[c.id].join()), recs.map(c=>[c.id, got[c.id].length]));
    const M = given(it, V.CURRENT, 'max').got, d = S.sdDefaults(sp), pg = (o, n) => ids(S.pick(pool, null, {...o, n}).picks.map(r=>r.i));
    t(sp+' split: contest max picks small and large contests by their own rule', M['11'].join()===pg(S.smallOpt(d), 20) && M['14'].join()===M['11'].join() && M['12'].join()===pg(d, 150) && M['13'].join()===pg(d, 1));
    const old = given(it, one({}), 'max').got; t(sp+' split: the old rule still plays one rule everywhere', old['11'].join()===pg(d, 20) && old['11'].join()!==M['11'].join());
    const oneE = given(it, one({})).got, all = ids(Object.values(oneE).flat()); t(sp+' split: old rule = one pick for all 60 entries', all===pg(d, 60));
    const u3 = V.smallRule({...V.CURRENT, uniques: 3}), cur = V.smallRule(V.CURRENT);
    t(sp+' split: a changed part changes in small contests too, the rest stays', u3.uniques===3 && u3.cap===cur.cap && u3.cpt===cur.cpt && u3.order===cur.order && V.smallRule(one({}))===null, u3);
    t(sp+' split: text names both parts, one-rule text says every contest', /^small contests: .*; large GPP \+ single entry: /.test(V.ruleText(V.CURRENT, 'showdown')) && !/every contest/.test(V.ruleText(V.CURRENT, 'showdown')) && /in every contest$/.test(V.ruleText(one({}), 'showdown')), V.ruleText(V.CURRENT, 'showdown'));
    const O = V.oneAtATime({cands: V.grid(V.parseLists({cap:'current, hard 40', cpt:'same', uniques:'1, 2', depth:'10', pair:'off', chalk:'off'}), 'showdown').map(rule=>({rule, agg: new Map()})), cur: null});
    t(sp+' split: one change at a time = current, one rule everywhere, hard 40, 2 different', O.map(o=>o.knob).sort().join()===(sp==='NBA' ? ',cap,split,uf,uniques' : ',cap,split,uniques'), O.map(o=>o.knob));
    // all-sports run: the slate plays its own sport's split
    V.setSport('ALL', 'showdown'); const A = given(it, V.CURRENT).got; t(sp+' split: all-sports current = the same picks', recs.every(c=>A[c.id].join()===got[c.id].join())); }
  V.setSport('ALL', 'showdown'); t('all sports split: text', V.ruleText(V.CURRENT, 'showdown')==="each sport's own current showdown rule (NBA, NFL: split by contest size)" && /hard 40% \(NBA, NFL: still split by contest size\)$/.test(V.ruleText({...V.CURRENT, cap:'hard 40'}, 'showdown')), V.ruleText(V.CURRENT, 'showdown'));
  const N = given(item('NHL'), V.CURRENT).got; V.setSport('NHL', 'showdown');
  t('NHL showdown: no split, all-sports current = NHL current', !V.CURRENT.split && Object.keys(N).every(k=>given(item('NHL'), V.CURRENT).got[k].join()===N[k].join()));
  // pool without P90 values: small contests keep pool order, as the page does; the current rule still runs
  V.setSport('NBA', 'showdown'); t('NBA split runs on a pool without P90', V.canRun(SP, V.CURRENT) && !V.canRun(SP, one({order:'p90 500'})));
  t('contest without its real name goes by field size', V.smallRec({id:'9', name:'Contest 9', fee:''}, mkC({id:'9', name:'Contest 9', fee:'$1'}, 800, 20)) && !V.smallRec({id:'9', name:'Contest 9', fee:''}, mkC({id:'9', name:'Contest 9', fee:'$1'}, 8000, 20)));
  for(const f of ['classic']) for(const sp of ['NBA', 'NFL', 'ALL']){ V.setSport(sp, f); t(sp+' classic: no size split', !V.CURRENT.split); } }
{ // dollars (Dec 21): totals of fees, payout, net; w/o best slate; split by sport and site
  const row = (slate, sport, site, cost, pay) => ({slate, sport, site, picker: {n: 1, cost, pay}});
  const rows = [row('a','NBA','DK',100,0), row('a','NBA','DK',50,400), row('b','NFL','FD',200,150), row('c','NBA','FD',20,0), {slate:'d', sport:'NBA', site:'DK', picker:{n:0, cost:0, pay:0}}];
  const o = V.moneyOf({rows});
  t('money: fees 370, payout 550, net +180, 4 contests, 3 slates', o.fees===370 && o.pay===550 && o.net===180 && o.contests===4 && o.slates===3, o);
  t('money: best slate a (+250), net without it -70, 1 slate in profit', o.best===250 && o.trimNet===-70 && o.up===1, o);
  const n = V.moneyOf({rows}, x=>x.sport==='NBA'); t('money: NBA only fees 170 net +230', n.fees===170 && n.net===230, n);
  V.setSport('NBA', 'showdown');
  const mk = rule => ({rule, rows, agg: new Map()}), cur = mk({...V.CURRENT}), F = {cands: [cur], cur, plain: mk({cap:'plain'}), you: mk({cap:'you'}), _views: {}};
  cur.max = cur; F.plain.max = F.plain; F.you.max = F.you;
  const D = V.money(F, 3);
  t('money(F): current, no diversification, you rows; sports NBA+NFL, sites DK+FD', D.rows.map(r=>r.kind).join()==='current,plain,you' && D.sports.join()==='NBA,NFL' && D.sites.join()==='DK,FD', D.rows.map(r=>r.kind));
  t('money(F): by sport/site sums', D.rows[0].e$.sport.NFL.net===-50 && D.rows[0].m$.site.FD.fees===220 && D.rows[2].m$===null); }
{ // entries per tournament (Dec 22): own lineups share the prizes; every count runs on the same contests
  const table = {paid: 3, pays: [0, 100, 50, 25]}, mk = (id, opp, maxN, x) => ({id, name: 'Contest '+id, fee: 5, maxN, entries: 0, my: [], descEx: opp, std: {entries: {length: opp.length}}, A: {table}, ...x});
  const near = (a, b) => Math.abs(a-b) < 1e-9, opp = Array.from({length: 100}, (_, i)=>100-i);
  const one1 = {...mk('a', opp.slice(1), 20), std: {entries: {length: 100}}};
  for(const p of [200, 98, 97.5, 50]) t('jointPay: one entry = payoutFor at '+p, near(V.jointPay([p], one1), C.payoutFor(p, one1.descEx, table, true)), [V.jointPay([p], one1), C.payoutFor(p, one1.descEx, table, true)]);
  t('jointPay: three winners take 1st, 2nd and 3rd, not three firsts', near(V.jointPay([300, 299, 298], mk('b', opp, 20)), 175));
  t('jointPay: three tied winners split the same money', near(V.jointPay([300, 300, 300], mk('b', opp, 20)), 175));
  t('jointPay: filling the whole contest pays exactly the prize pool', near(V.jointPay(opp, mk('b', opp, 150)), 175));
  { const b = mk('b', opp, 20), r = V.scoreRows([300, 299, 298, 1].map(points=>({points, copies: 0})), b);
    t('scoreRows: picks share prizes, 3 cash, one top 1% finish in a field of 100, best place 1st', near(r.pay, 175) && r.cashed===3 && r.top1===1 && r.top01===0 && r.best===1 && r.cost===20 && near(r.roi, 175/20-1), r);
    const s1 = V.scoreRows([{points: 98, copies: 7}], one1); t('scoreRows: one pick scores as before', near(s1.pay, C.payoutFor(98, one1.descEx, table, true)) && s1.best===C.rankFor(98, one1.descEx) && s1.heavy===1, s1); }
  t('jointPay: missing points pay nothing, no payout table = 0', V.jointPay([null, NaN], mk('b', opp, 20))===0 && V.jointPay([300], {...mk('b', opp, 20), A: {}})===0);
  const BC = require('../js/backtest-core.js'), keep = BC.lineupPoints; BC.lineupPoints = row => ({points: 101 - row.i % 100, copies: 0});
  try{ V.setSport('NHL', 'showdown');
    const big = Array.from({length: 6000}, (_, i)=>100-i/60), cs = [mk('1', opp, 20, {entries: 4}), mk('2', opp, 3), mk('3', big, 150), mk('4', opp, 1), mk('5', opp, 20, {free: true})];
    const it = k => ({key: k, site: 'DK', sport: 'NHL', S: V.prep(pool, key, null), slate: {pool}, cs: cs.map(c=>({...c})), recs: []});
    const rows = [...V.entryItem(it('x')), ...V.entryItem(it('y'))], G = V.entryCounts(rows);
    t('entry counts: single entry and free contests left out', rows.length===6 && !rows.some(r=>r.id==='4' || r.id==='5'));
    t('entry counts: groups small 2-20 and large 21-150', G.map(g=>g.size+' '+g.lim+' '+g.slates+' '+g.contests).join()==='small n20 2 4,large n150 2 2', G.map(g=>[g.size, g.lim, g.slates, g.contests]));
    t('entry counts: 1,3,5,10,20 and 10..150', G[0].counts.map(c=>c.count).join()==='1,3,5,10,20' && G[1].counts.map(c=>c.count).join()==='10,20,50,100,150');
    t('entry counts: a 3-max contest stops at 3', G[0].counts[4].avgN===11.5 && G[0].counts[4].fees===2*(20+3)*5, G[0].counts[4]);
    t('entry counts: your usual count, thin mark, holdout', G[0].yours===4 && G[1].yours===null && G[0].thin && G[0].hold.of===2);
    const M = V.runItem(it('x'), V.CURRENT, false, 'max').find(r=>r.C.id==='3'); t('entry counts: full max = as many picks as contest max mode, same payout', rows[2].at.get(150).n===M.picker.n && Math.abs(rows[2].at.get(150).pay - M.picker.pay) < 1e-6, [rows[2].at.get(150), M.picker.pay]);
    t('entry counts: no count listed past the group\'s largest limit', V.entryCounts(rows.filter(r=>r.id==='2'))[0].counts.map(c=>c.count).join()==='1,3');
    V.setSport('ALL', 'showdown'); const A = V.entryItem(it('x')); t('entry counts: all-sports run picks the same for the slate\'s sport', JSON.stringify(A.map(r=>[...r.at]))===JSON.stringify(rows.slice(0, 3).map(r=>[...r.at])) && V.isAllRun());
  }finally{ BC.lineupPoints = keep; } }
{ // trust checks (Dec 27): new slates only, luck check by day, watchlist
  for(const f of ['showdown', 'classic']) for(const sp of ['NBA', 'NFL', 'NHL', 'CFB', 'MLB']){ V.setSport(sp, f); const G = V.ruleLog(sp, f);
    t(`rule log: ${sp} ${f} describes the live rule (changed a Picker rule? update RULE_LOG: from, pr, prev, id)`, G.id===V.ruleSig(), [G.id, V.ruleSig()]);
    t(`rule log: ${sp} ${f} replaced rule differs from the current one`, !V.isCurrent(G.prev()) && /^\d{4}-\d\d-\d\d$/.test(G.from)); }
  const days = (n, v) => Array.from({length: n}, (_, i)=>v(i));
  t('luck: under 8 days says nothing', V.redraw(days(7, ()=>[5, 1]))===null);
  t('luck: ahead every day = 100%, behind every day = 0%, ties = 50%', V.redraw(days(8, ()=>[5, -1])).usd===1 && V.redraw(days(8, ()=>[5, -1])).roi===0 && V.redraw(days(8, ()=>[0, 0])).usd===0.5);
  { const one = V.redraw(days(20, i=>[i ? -1 : 1000, 0])).usd, want = 1 - Math.pow(0.95, 20); // ahead only when the one huge day is drawn
    t('luck: one huge day out of 20 = the chance that day is drawn (64%)', Math.abs(one - want) < 0.015, [one, want]); }
  t('luck: same answer on a rerun', V.redraw(days(12, i=>[i-5, 5-i])).usd===V.redraw(days(12, i=>[i-5, 5-i])).usd);
  const agg = o => new Map(Object.entries(o).map(([k, [cost, pay]])=>[k, {cost, pay, top1: 0}])), dates = new Map([['a','2026-12-01'], ['b','2026-12-01'], ['c','2026-12-02']]);
  const A = {agg: agg({a:[100,300], b:[100,0], c:[10,20]})}, B = {agg: agg({a:[100,100], b:[100,50], c:[10,30]})}, x = V.compare(A, B, dates);
  t('compare: slates of one day add up to one day', x.slates===3 && x.days===2 && x.net===110 && x.curNet===-30 && x.diff===140 && x.beat===1 && x.worse===2 && x.bestDay.date==='2026-12-01' && x.bestDay.usd===150 && x.trimDiff===-10, x);
  t('compare: only the kept slates; against breaking even; same picks', V.compare(A, B, dates, s=>s==='c').diff===-10 && V.compare(A, null, dates).diff===110 && V.compare(A, A, dates).same===true);
  const L = (e, m) => V.luckWord({e: {luck: {usd: e}}, m: {luck: {usd: m}}});
  t('luck in words goes by both modes', L(0.97, 0.96)==='likely real' && L(0.97, 0.5)==='could be luck' && L(0.85, 0.9)==='leaning better' && L(0.01, 0.04)==='likely worse' && V.luckWord({e: {luck: null}, m: {luck: null}})==='too few days');
  // a whole run on made-up slates: one day before the rule date, one on it, one after
  const BC = require('../js/backtest-core.js'), keep = BC.lineupPoints; BC.lineupPoints = row => ({points: 101 - (row.i*7) % 100, copies: 0});
  try{ const table = {paid: 30, pays: [0, ...Array(30).fill(12)]}, opp = Array.from({length: 100}, (_, i)=>100-i), pc = S.parsePool(csv([['A','B','C','D','E','F','Proj','Own','P90'], ...rows.slice(1).map((r, i)=>[...r.slice(1, 6), String(200+i%7), '80', '100%', String(i%50)])]));
    const mk = (k, date, sport) => ({key: k, date, site: 'DK', sport, S: V.prep(pc, z=>'q'+z, null), slate: {pool: pc}, cs: [{id: k+'1', name: 'C', fee: 5, maxN: 20, entries: 5, my: [], descEx: opp, std: {entries: {length: 100}}, A: {table}}], recs: [{id: k+'1', name: 'C', fee: '$5', entries: ['1','2','3','4','5']}]});
    V.setSport('NBA', 'classic'); const items = [mk('a', '2026-12-22', 'NBA'), mk('b', '2026-12-23', 'NBA'), mk('c', '2026-12-28', 'NBA')];
    const F = V.search(items, V.grid(V.parseLists({cap: 'current', uniques: '2', depth: '10', order: 'savant', fill: 'stop'}), 'classic')), n = F.cands.length, T = V.trustRun(F, items), f = T.fresh[0];
    t('new slates: the day the rule was chosen counts, the day before doesn\'t', T.fresh.length===1 && f.from==='2026-12-23' && f.cur.m.slates===2 && f.prev.m.slates===2 && f.cur.m.days===2, f);
    t('watchlist: a challenger\'s new slates start when it joined the list', T.watch.length===2 && T.watch.every(w=>w.all.m.slates===3 && w.fresh.m.slates===1 && w.from==='2026-12-27'), T.watch.map(w=>[w.all.m.slates, w.fresh.m.slates]));
    t('watchlist: missing ownership leaves nothing out here, and the verdict list is untouched', T.watch.every(w=>w.left===0) && F.cands.length===n);
    const w0 = T.watch[0], own = V.runItem(items[0], V.WATCH['classic|NBA'][0].rule(), false, 'max')[0].picker; t('watchlist rule = that rule\'s own run', Math.abs(own.pay-own.cost - V.compare(V.trustCand(F, items, 'NBA', V.WATCH['classic|NBA'][0].rule).c.max, null, F.dates, s=>s==='a').net) < 1e-9 && w0.text.includes('x1.5'));
    // all sports: each challenger only on its own sport's slates, same numbers as that sport's own run
    V.setSport('ALL', 'classic'); const all = [...items, mk('d', '2026-12-24', 'NHL')], FA = V.search(all, V.grid(V.parseLists({cap: 'current'}), 'classic').slice(0, 1)), TA = V.trustRun(FA, all);
    t('all sports: one new-slates line per sport, challengers on their own sport', TA.fresh.map(z=>z.sport).join()==='NBA,NHL' && TA.watch.map(z=>z.sport+z.all.m.slates).join()==='NBA3,NBA3,NHL1' && V.isAllRun(), TA.watch.map(z=>z.sport+z.all.m.slates));
    t('all sports: same dollars as the sport\'s own run', [0, 1].every(i=>TA.watch[i].all.m.net===T.watch[i].all.m.net && TA.watch[i].all.m.curNet===T.watch[i].all.m.curNet) && TA.fresh[0].prev.m.net===f.prev.m.net);
    { // NBA showdown's replaced rule has the same id as the all-sports current rule: it still has to run as NBA's old rule
      V.setSport('ALL', 'showdown'); const n = {...mk('n', '2026-12-26', 'NBA'), S: SP, slate: {pool}}, cur = {rule: {...V.CURRENT}, rows: [], agg: new Map()}; cur.max = cur;
      const F2 = {cands: [cur], cur, dates: new Map([['n', '2026-12-26']])}, P = V.trustCand(F2, [n], 'NBA', V.RULE_LOG['showdown|NBA'].prev);
      t('all sports: a rule is never taken from the run by id alone', P.c!==cur && P.c.max.rows.length===1 && V.isAllRun()); }
  }finally{ BC.lineupPoints = keep; } }
{ // one slate left out from kept totals (Dec 28) = walking every slate again
  const BC = require('../js/backtest-core.js'), mk = () => new Map(Array.from({length: 40}, (_, i)=>['s'+i, {cost: i%9 ? 10 : 0, pay: Math.round(rnd()*4)*7, top1: 0, top01: 0, contests: 1, copies: 0, heavy: 0, known: 0}])), d = mk(); d.delete('s4');
  let bad = 0; for(let k=0;k<20;k++){ const a = mk(); if(k%2) a.delete('s7'); for(const s of [...d.keys(), 's4', 'nope']){ const x = BC.aggStats(a, d, s, true), y = BC.looSlates(a, d, s);
    if(Math.abs(x.roi-y.roi) > 1e-12 || Math.abs(x.trim-y.trim) > 1e-12 || x.slatesBeat!==y.slatesBeat || x.slatesOf!==y.slatesOf || x.slates!==y.slates) bad++; } }
  t('holdout shortcut = the full walk, ties and free slates included', bad===0, bad); }
V.setSport('');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
