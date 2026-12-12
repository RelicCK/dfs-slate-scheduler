// SaberSim file checks.   node tests/sabersim-tests.js
const SB = require('../js/sabersim-core.js'), PC = require('../js/picker-core.js'), B = require('../js/backtest-core.js'), C = require('../js/dupe-core.js');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const csv = rows => C.toCSV(rows);
// DraftKings showdown pool: captain IDs 101..104, flex 1..8; one contest added in SaberSim
const H = ['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','','Proj Score','25th','50th','75th','85th','95th','99th','Ownership','Salary','Sim Optimals','Actual','CASH','Geomean','Single Game','Saber Score',
  'NFL Showdown $5K Big [$1K to 1st] (A @ B) ROI','NFL Showdown $5K Big [$1K to 1st] (A @ B) Sim Dupes','NFL Showdown $5K Big [$1K to 1st] (A @ B) Win Rate','NFL Showdown $5K Big [$1K to 1st] (A @ B) Cash Rate','NFL Showdown $5K Big [$1K to 1st] (A @ B) ROI StDev'];
const L = (c, f, proj, own, roi) => [String(c+100), ...f.map(String), '', proj, 50, proj-5, proj+5, proj+8, proj+12, proj+20, own, 49000, 1, '', 20, 10, 150, '', roi, 2, 0.001, 0.2, 5];
const poolText = csv([H, L(1,[2,3,4,5,6],80,200,0.5), L(2,[1,3,4,5,7],78,150,1.2), L(3,[1,2,4,5,8],76,120,-0.2), L(4,[1,2,3,5,6],70,90,0.1)]);
t('pool recognised, projections and Sim Savant pools are not', SB.isPool(poolText) && !SB.isProj(poolText) && !SB.isPool('CPT,FLEX,Proj,Top 1% (displayed)\n'));
const pool = SB.parsePool(poolText);
t('parse: slots, captain, rows, columns', pool.slots.length===6 && pool.capIdx===0 && pool.rows.length===4 && pool.cols['Proj Score'][1]===78 && isNaN(pool.rows[0].top1));
t('contest columns grouped', pool.contests.length===1 && pool.contests[0].roi && pool.contests[0].dupes && pool.contests[0].win && /Big/.test(pool.contests[0].name), pool.contests);
const ms = SB.metrics(pool).map(m=>m.key);
t('metrics: varying columns only (Sim Optimals, CASH, Saber Score constant/empty out), contest ROI in', ms.includes('Proj Score') && ms.includes('Ownership') && ms.includes('@c:roi') && ms.includes('@c:dupes') && !ms.includes('Sim Optimals') && !ms.includes('CASH') && !ms.includes('Saber Score'), ms);
const mp = SB.metricPool(pool, 'Proj Score'), mo = SB.metricPool(pool, 'Ownership'), mr = SB.metricPool(pool, '@roi');
const cc = pool.contests[0], kr = SB.contestKey('@c:roi', cc), kd = SB.contestKey('@c:dupes', cc);
t('per-contest metrics: raw column keys, Sim Dupes lowest first', kr==='raw:hi:'+cc.roi && kd==='raw:lo:'+cc.dupes && SB.contestKey('@c:roi', null)===null && SB.metricValues(pool, kr)===pool.cols[cc.roi] && SB.metricPool(pool, kd).rows.every(r=>isNaN(r.top1) || r.top1===-pool.cols[cc.dupes][r.i]));
t('metric pools: top1 = column (ownership lowest first), ranks', mp.rows[0].top1===80 && mp.rows[0].rank===1 && mo.rows[3].rank===1 && mr.rows[1].rank===1 && SB.metricPool(pool, 'Proj Score')===mp);
// DK projections: captain rows have their own IDs
const projText = csv([['DFS ID','Name','Pos','Salary','My Own','Adj Own'], ...[1,2,3,4,5,6,7,8].flatMap(i=>[[String(i+100),'P'+i,'WR','15000', String(i*2),'1'], [String(i),'P'+i,'WR','10000', String(i*5),'1']])]);
t('projections recognised', SB.isProj(projText) && !SB.isPool(projText));
const EH=['Entry ID','Contest Name','Contest ID','Entry Fee','CPT','FLEX','FLEX','FLEX','FLEX','FLEX','','Instructions'];
const plist = []; for(let i=1;i<=8;i++){ plist.push(['','','','','','','','','','','','CPT','P'+i+' ('+(i+100)+')','P'+i,String(i+100),'CPT']); plist.push(['','','','','','','','','','','','FLEX','P'+i+' ('+i+')','P'+i,String(i),'FLEX']); }
const entText = csv([EH, ['11','NFL Showdown $5K Big [$1K to 1st] (A @ B)','900','$5','','','','','','','',''], ...plist]);
const ent = PC.parseEntries(entText), key = PC.identity(pool, ent).key;
const own = SB.ownFn(projText, pool, key, PC);
t('DK projections: captain row -> cpt, flex row -> flex', own(key('101')).cpt===2 && own(key('1')).flex===5 && own(key('103')).cpt===6, own(key('101')));
const fdProj = csv([['DFS ID','Name','MVP Own','AnyFLEX Own'],['5-1','A','10','40']]);
t('FD projections use MVP / AnyFLEX Own', SB.ownFn(fdProj, null, k=>k, PC)('5-1').cpt===10 && SB.ownFn(fdProj, null, k=>k, PC)('5-1').flex===40);
t('file IDs for slate matching', SB.fileIds(poolText).has('101') && SB.fileIds(projText).has('8') && SB.fileIds('a,b\n1,2')===null);
t('spearman', Math.abs(SB.spearman([1,2,3,4],[10,20,30,40])-1)<1e-9 && Math.abs(SB.spearman([1,2,3,4],[4,3,2,1])+1)<1e-9);
// Backtest plumbing
const S = B.prepareSaberSim({poolText, entText, projText, sport:'NFL'});
t('prepareSaberSim: names, ownership, metrics', !S.skip && !!S.own && S.metrics.length>=5 && S.sport==='NFL', S.skip);
const sl = B.sbSlate(S, 'Proj Score');
t('sbSlate is cached per column and scores share the pool', B.sbSlate(S, 'Proj Score')===sl && sl.ptsKey===S.sb);
const r = B.sbRules('NFL', {cap:50, uniques:1, maxDupes:3});
t('sbRules: sport defaults, quality and floor off, SE gets the dupe cap', r.cap===50 && r.uniques===1 && r.maxDupes===3 && r.quality===0 && r.floor===0 && r.se.maxDupes===3 && r.se.quality===0);
t('grid size', B.sbGrid(['a','b']).length===2*3*3*5);
const res = PC.pick(sl.pool, ent, {n:2, quality:0, capPct:100, playerPct:100, uniques:0});
t('Picker runs on a SaberSim ranking', res.picks.map(x=>x.i).join()==='0,1', res.picks.map(x=>x.i));
t('combo ids', JSON.stringify(B.sbComboOf('Proj Score|own|5|'))==='{"metric":"Proj Score","pred":"own","limit":5,"sal":false}' && B.sbComboOf('Proj Score|sim|3|s').sal===true && B.sbComboOf('Proj Score|-||').pred===null && B.sbComboOf('Proj Score|-||').limit===null && B.sbComboOf('Small Slate | 1k-10k|own|1|s').metric==='Small Slate | 1k-10k' && B.sbComboOf('Small Slate | 1k-10k|own|1|s').sal===true);
{ const S = {sb:{contests:[{name:'NFL Showdown $20 Spy', dupes:'a'}, {name:'NFL Showdown $3 Flea Flicker', dupes:'b'}], cols:{a:[1], b:[2]}}};
  const m = B.sbSimColumn(S, {name:'NFL Showdown $3 Flea Flicker (MIN @ NE)'});
  t('Sim Dupes column: closest contest name', m && m.name==='NFL Showdown $3 Flea Flicker', m); }
t('pool percentiles (ties averaged, NaN kept)', [...B.sbPctl([3,1,2,NaN,2])].map(x=>isNaN(x)?'n':x).join()==='100,0,50,n,50');
t('names from SaberSim projections', SB.projNames('DFS ID,Name,Pos,My Own\n111,Justin Jefferson,WR,30\n222,Drake Maye,QB,40').get('222')==='Drake Maye');
{ const S = {sb:{contests:[{name:'NBA Showdown $15K Zone (HOU @ LAC)', roi:'r1', dupes:'d1'}, {name:'$5K Thu NBA Shot', roi:'r2'}], cols:{'Proj Score':Float64Array.of(1,2), r1:Float64Array.of(3,4), d1:Float64Array.of(1,2), r2:Float64Array.of(5,6)}}};
  const names = B.sbPatterns ? null : null; const C = {name:'NBA Showdown $15K Zone [$5K to 1st] (HOU @ LAC)'};
  t('closest added contest', B.sbContestCols(S, C).roi==='r1'); }
// SaberSim Picker
{ const SP = require('../js/sb-picker-core.js');
  const Sx = B.prepareSaberSim({poolText, entText, projText, sport:'NFL'}), Cn = {name:'NFL Showdown $5K Big [$1K to 1st] (A @ B)', n:4, field:1000};
  const a = SP.pickContest(Sx, Cn, {metric:'Proj Score', pred:'off', salTop:0});
  t('picker: ranked by the column, captain swap of a pick skipped, blank entries reported', a.picks.map(r=>r.i).join()==='0,1,2' && a.short===1 && a.notes.some(n=>/left blank/.test(n)), a);
  const b = SP.pickContest(Sx, Cn, {metric:'Geomean^', pred:'off', salTop:0});
  t('picker: missing column falls back to projection with a note', b.metricKey==='Proj Score' && b.notes.some(n=>/no Geomean/.test(n)));
  const c = SP.pickContest(Sx, {...Cn, n:2}, {metric:'Proj Score', pred:'own', limit:0.000001, salTop:0});
  t('picker: copies limit loosens when too few pass, and says so', c.picks.length===2 && c.strict===0 && c.notes.some(n=>/passed the rule/.test(n)), c.notes);
  const d = SP.pickContest(Sx, {...Cn, n:2}, {metric:'@c:roi', pred:'sim', limit:3, salTop:0});
  t('picker: your contest ROI ranking + Sim Dupes limit', d.metricKey.startsWith('raw:hi:') && d.picks[0].i===1 && d.predName.includes('Sim Dupes'), d);
  const all = SP.pickAll(Sx, {metric:'Proj Score', pred:'off', salTop:0}, {});
  const ex = SP.exposures(Sx, [{id:'all', label:'All', picks: a.picks}]), p1 = ex.rows.find(r=>r.key===Sx.key('1')), p8 = ex.rows.find(r=>r.key===Sx.key('8'));
  t('picker exposures: CPT / FLEX shares and projected own', Math.abs(p1.exp.all.cpt - 100/3) < 1e-9 && Math.abs(p1.exp.all.flex - 200/3) < 1e-9 && p1.own && p1.own.flex===5 && p8.exp.all.flex > 0, ex.rows.slice(0,3));
  const ls = SP.lineupStats(Sx, [{name: Cn.name, field: 1000, res: a}]), pj = ls.find(r=>r.label==='Projection'), rc = ls.find(r=>r.label==='Your contest: ROI');
  t('picker lineup numbers: picks and pool min/avg/max', pj.picks.max===80 && pj.picks.min===76 && pj.pool.min===70 && Math.abs(pj.pool.avg-76)<1e-9 && rc && rc.picks.n===3 && ls.some(r=>r.label==='Predicted copies (ownership)'), ls.map(r=>r.label));
  t('picker: upload file fills the entries', all.upload.filled===1 && all.contests.length===1 && /^Entry ID/.test(all.upload.csv));
  t('picker groups: size cutoffs like the study', SP.groupOf({se:true, field:99999})==='se' && SP.groupOf({field:4999})==='small' && SP.groupOf({field:5000})==='large' && SP.groupOf({field:null})==='small');
  const gr = SP.ruleFor({large:{metric:'Proj Score'}}, 'large'), gs = SP.ruleFor({large:{}}, 'se'), flat = SP.ruleFor({limit:3}, 'large');
  t('picker groups: per-size rules over size defaults; a flat rule applies everywhere', gr.metric==='Proj Score' && gr.pred==='off' && gr.salTop===30 && gs.pred==='off' && gs.salTop===0 && flat.limit===3 && flat.pred==='own');
  const e0 = ['small','large','se'].map(g=>SP.ruleFor({}, g, 'NBA')), n0 = SP.ruleFor({}, 'small', 'NFL'), nS = SP.ruleFor({small:{pred:'own', limit:2}}, 'small', 'NFL');
  t('picker groups: nothing saved -> each size uses its own default (large/SE no limit)', e0[0].pred==='own' && e0[1].pred==='off' && e0[2].pred==='off' && e0[2].salTop===0, e0.map(r=>r.pred));
  t('picker groups: NFL small defaults to no copies limit + skip top 15 by lift; large too; SE and NBA not; a saved rule still wins', n0.pred==='off' && n0.salTop===30 && n0.brkL===15 && SP.ruleFor({}, 'large', 'NFL').brkL===15 && SP.ruleFor({}, 'se', 'NFL').brkL===0 && SP.ruleFor({}, 'small', 'NBA').brkL===0 && nS.pred==='own' && nS.limit===2);
  const g2 = SP.pickAll(Sx, {small:{metric:'Proj Score', pred:'off', salTop:0}, large:{metric:'Proj Score', pred:'off', salTop:0}, se:{metric:'Proj Score', pred:'off', salTop:0}}, {});
  const gc = g2.contests[0];
  const bk = SP.pickContest(Sx, {...Cn, n:2}, {metric:'Proj Score', pred:'off', salTop:0, brkO:3});
  t('picker: skip top high-owned pairs runs and still fills', bk.picks.length===2, bk.notes);
  const bl = SP.pickContest(Sx, {...Cn, n:2}, {metric:'Proj Score', pred:'off', salTop:0, brkL:20});
  t('picker: skip top pairs by lift runs and still fills', bl.picks.length===2 && SP.DEFAULTS.brkL===0, bl.notes);
  t('study: by-lift / high-owned values go to 20', require('../js/backtest-core.js').SB_BREAK_K.join()==='3,5,10,15,20');
  t('picker groups: each contest carries its group and rule', SP.GROUPS.includes(gc.group) && gc.rule.metric==='Proj Score' && gc.res.picks.length>0, gc.group); }
{ // player pairs
  const L = [['a','b','c'],['a','b','d'],['a','b','e'],['c','d','e'],['a','c','e'],['b','d','c']];
  const st = SB.pairStats(L);
  t('pairs: share and lift (smoothed)', Math.abs(st.share('a')-4/6)<1e-9 && Math.abs(st.lift('a','b') - (3.5)/(6*(4/6)*(4/6)+0.5))<1e-9 && st.lift('a','b') > 1 && st.lift('a','d') < 1);
  const bl = SB.breakPairs(st, null, 'lift', 2), bo = SB.breakPairs(st, null, 'own', 2);
  t('pairs: break lists (lift > 1 by extra share; own = unpaired by own product)', bl.length===1 && bl[0].a==='a' && bl[0].b==='b' && bl.every(p=>p.lift>1) && bo.length===2 && bo.every(p=>p.lift<=1), [bl, bo]);
  const h = SB.holdsPairs(L, [{a:'a', b:'b'}]);
  t('pairs: rows holding a pair', [...h].join('')==='111000');
  const f0 = SB.pairFactor(L, st, 0), f1 = SB.pairFactor(L, st, 1);
  t('pairs: pair factor (w 0 = 1, w 1 = product of the lineup pairs\' lift)', f0.every(x=>x===1) && Math.abs(f1[0] - st.lift('a','b')*st.lift('a','c')*st.lift('b','c')) < 1e-9); }
{ // blends: weighted pool percentiles of several columns; Cash Rate part resolved per contest
  const P2 = SB.parsePool(poolText), c2 = P2.contests[0];
  P2.cols.Geomean = Float64Array.from([4,1,3,2]); P2.cols[c2.cash] = Float64Array.from([0.1,0.4,0.3,0.2]);
  const ks = SB.metrics(P2).filter(m=>m.blend);
  t('blends listed when their parts exist, cash ones per contest', ks.some(m=>m.key==='mix:g50p50' && !m.perContest) && ks.some(m=>m.key==='mix:gpc' && m.perContest) && SB.perContest('mix:p50c50') && !SB.perContest('mix:g70p30'), ks.map(m=>m.key));
  // Proj 80,78,76,70 -> pctl 100,66.7,33.3,0; Geomean^ 4,1,3,2 -> 100,0,66.7,33.3
  const v = SB.metricValues(P2, 'mix:g50p50');
  t('blend g50p50 = mean of percentiles', Math.abs(v[0]-100)<1e-9 && Math.abs(v[1]-100/3)<1e-6 && Math.abs(v[2]-50)<1e-6 && Math.abs(v[3]-100/6)<1e-6, [...v]);
  const v7 = SB.metricValues(P2, 'mix:g70p30');
  t('blend weights', Math.abs(v7[2]-(0.7*200/3+0.3*100/3))<1e-6, [...v7]);
  const kc = SB.contestKey('mix:p50c50', c2), vc = SB.metricValues(P2, kc);
  t('cash blend resolves to the contest column', kc==='mix:p50c50@raw:hi:'+c2.cash && SB.contestKey('mix:p50c50', null)===null && SB.contestKey('mix:g50p50', null)==='mix:g50p50' && Math.abs(vc[1]-(0.5*200/3+0.5*100))<1e-6, [kc, ...vc]);
  const mpb = SB.metricPool(P2, kc); t('blend metric pool ranks highest first', mpb.rows[1].rank===1, mpb.rows.map(r=>r.rank));
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
