// Backtest checks.   node tests/backtest-tests.js
const B = require('../js/backtest-core.js'), C = require('../js/dupe-core.js');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const csv = rows => C.toCSV(rows);
// players 1..8 named P1..P8; captain IDs = id + 100
const H=['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','Proj','Actual','Own','Top 1% (displayed)','Top 0.1%','Uniqueness'];
const L=(c,f,top)=>[String(c+100),...f.map(String),'80','','150%',top+'%','0.1%','50'];
const poolText = csv([H, L(1,[2,3,4,5,6],3), L(2,[1,3,4,5,7],2.9), L(8,[1,2,3,4,5],2.8)]);
const EH=['Entry ID','Contest Name','Contest ID','Entry Fee','CPT','FLEX','FLEX','FLEX','FLEX','FLEX','','Instructions'];
const plist = []; for(let i=1;i<=8;i++){ plist.push(['','','','','','','','','','','','CPT','P'+i+' ('+(i+100)+')','P'+i,String(i+100),'CPT']); plist.push(['','','','','','','','','','','','FLEX','P'+i+' ('+i+')','P'+i,String(i),'FLEX']); }
const entText = csv([EH, ['11','Big','900','$5','','','','','','','',''], ['12','Big','900','$5','','','','','','','',''], ['13','Single','901','$10','','','','','','','',''], ...plist]);
const slate = B.prepareSlate({poolText, poolName:'nfl-dk-x.csv', entText, projText:'', sport:'NFL'});
t('slate prepared with names', !slate.skip && slate.sport==='NFL', slate.skip);
// standings: 10 entries; P1..P7 points; P8 nobody drafted
const pts = {P1:10,P2:8,P3:6,P4:4,P5:2,P6:1,P7:0};
const lu = (c, f) => 'CPT '+c+' '+f.map(x=>'FLEX '+x).join(' ');
const pointsOf = (c, f) => pts[c]*1.5 + f.reduce((s,x)=>s+pts[x],0);
const SH = ['Rank','EntryId','EntryName','TimeRemaining','Points','Lineup','','Player','Roster Position','%Drafted','FPTS'];
const field = [];
for(let i=0;i<8;i++){ const c='P'+(1+i%3), f=['P4','P5','P6','P7', i%2?'P2':'P3'].filter(x=>x!==c); while(f.length<5) f.push('P3'); field.push(['', String(500+i), 'u'+i+' (1/3)', '0', '', lu(c,f.slice(0,5))]); }
field.push(['', '11', 'me (1/2)', '0', '', lu('P7',['P1','P2','P3','P4','P5'])]);
field.push(['', '12', 'me (2/2)', '0', '', lu('P6',['P1','P2','P3','P4','P5'])]);
for(const r of field){ const s = C.parseLineupString(r[5]); r[4] = String(pointsOf(s[0].name, s.slice(1).map(x=>x.name))); }
const prow = Object.entries(pts).map(([n,v])=>[n,'FLEX','50%',String(v)]);
const rows = [SH, ...field.map((r,i)=>[...r, '', ...(prow[i]||['','','',''])])];
const rec = {id:'900', name:'Big', fee:'$5', entries:['11','12']};
const Cn = B.prepareContest(csv(rows), 'contest-standings-900.csv', rec);
t('contest: my 2 entries found, max entries 3', Cn.my.length===2 && Cn.maxN===3 && Cn.fee===5, [Cn.my.length, Cn.maxN]);
// Picker: 3 lineups total (2 in Big, 1 in Single). Single gets pick #1, Big gets #2 and #3.
const out = B.runSlate(slate, [Cn], [rec, {id:'901', name:'Single', fee:'$10', entries:['13']}], {cap:100, player:100, uniques:0, floor:0, fieldMult:null}, 'entries');
t('entries mode: Big gets 2 lineups', out.length===1 && out[0].picker.n===2, out[0] && out[0].picker);
// pick #3 has P8 at captain: nobody drafted him, counted as missing (0 points)
t('undrafted player counted as missing', out[0].missing===1, out[0].missing);
const r2 = slate.pool.rows[1];
t('CPT points = 1.5x FLEX when nobody captained him', B.lineupPoints(r2, slate, Cn).points===pointsOf('P2',['P1','P3','P4','P5','P7']), B.lineupPoints(r2, slate, Cn));
t('played ROI is a number, cost = 2 x $5', out[0].played.cost===10 && isFinite(out[0].played.roi));
const mx = B.runSlate(slate, [Cn], [rec], {cap:100, player:100, uniques:0, floor:0, fieldMult:null}, 'max');
t('max mode picks the contest max (3)', mx[0].picker.n===3 && mx[0].want===3, mx[0].picker);
// single-entry contests get their own pick (as in the Picker): Big gets pool #1 and #2, the single entry the next
// lineup that isn't an exact copy of those (#3, captain P8, nobody drafted him)
const recSE = {id:'901', name:'NFL Showdown Single Entry', fee:'$10', entries:['13']};
const CSE = B.prepareContest(csv(rows), 'contest-standings-901.csv', recSE);
const outSE = B.runSlate(slate, [Cn, CSE], [rec, recSE], {cap:100, player:100, uniques:0, floor:0, fieldMult:null}, 'entries');
t('entries mode: single-entry contest picked separately, after the multi-entry picks', outSE.length===2 && outSE[0].picker.n===2 && outSE[0].missing===0 && outSE[1].picker.n===1 && outSE[1].missing===1, outSE.map(x=>[x.picker.n, x.missing]));
const outPl = B.runSlate(slate, [Cn, CSE], [rec, recSE], B.plainRules(), 'entries');
t('Top 1% only: single entry gets the very top lineup too (no avoiding the multi-entry picks)', outPl[1].picker.n===1 && outPl[1].missing===0 && B.seOpts(slate, B.plainRules().se, 1, [['x']]).avoid.length===0 && B.PLAIN.uniques===0 && B.PLAIN.quality===0 && B.PLAIN.fieldMult==null, outPl.map(x=>[x.picker.n, x.missing]));
t('single entry told by name or max 1 entry', B.isSE(recSE, null) && !B.isSE(rec, Cn) && B.isSE({name:'Big'}, {maxN:1}));
const so = B.seOpts(slate, {seCap:1, cap:25, player:50, fieldMult:4}, 4, []);
t('single-entry options: no caps or field rule, seCap as max per captain', so.capPct===100 && so.capN===1 && so.playerPct===100 && so.fieldMult==null && so.avoidUniques===1 && B.seOpts(slate, {}, 4).capN==null);
t('SE defaults: NFL floor 60, SE captain rule off', B.seDefaults('NFL').floor===60 && B.seDefaults('NFL').seCap==null && B.seDefaults('NHL').floor===20);
// real field copies: Picker lineups not in the field = 0 copies; your two entries are unique
t('copies tracked: Picker lineups known, your entries 0 copies', out[0].picker.known===2 && out[0].picker.copies===0 && out[0].played.known===2 && out[0].played.copies===0, [out[0].picker, out[0].played]);
{ // field copies of a lineup leave out your own entries
  const g = Cn.A.groups.get(Cn.my[0].key); t('fieldCopies leaves your entries out', B.fieldCopies(g, Cn)===0 && g.count===1); }
{ // max projected copies on the defaults: pool #1 (captain P1 at 90% CPT own, everyone 90%) is projected far over the cap in a 10-entry field
  const projText = csv([['Name','DFS ID','FLEX Proj','CPT Proj','FLEX Own','CPT Own'], ...[1,2,3,4,5,6,7,8].map(i=>['P'+i, String(i), '10', '15', i<=6 ? '90' : '5', i===1 ? '90' : '5'])]);
  const sl = B.prepareSlate({poolText, poolName:'nfl-dk-x.csv', entText, projText, sport:'NFL'});
  const base = {cap:100, player:100, uniques:0, floor:0, fieldMult:null, quality:0};
  const a = B.runSlate(sl, [Cn], [rec], base, 'max'), b = B.runSlate(sl, [Cn], [rec], {...base, maxDupes:1}, 'max');
  t('dupe cap drops the projected-chalk lineup (field 10: 10 x .9^6 = 5.3 copies)', a[0].picker.n===3 && b[0].picker.n===2, [a[0].picker.n, b[0].picker.n]);
  t('dupe cap is off without projections', B.runSlate(slate, [Cn], [rec], {...base, maxDupes:1}, 'max')[0].picker.n===3); }
const s = B.summarize(out, 'played'); t('summary', s.contests===1 && s.n===2 && Math.abs(s.roi - out[0].played.roi)<1e-9);
// leave one slate out: rules and a Sim Savant set as candidates
const R_ = (roi, n=1) => ({n, cost:n, pay:n*(1+roi), roi, cashed:0, top1:0, best:1});
const cand = (name, a, b) => ({rules:{name}, rows:[{slate:'A', key:'A|1', played:R_(0), picker:R_(a)}, {slate:'B', key:'B|1', played:R_(0), picker:R_(b)}]});
const L1 = B.leaveOneOut([cand('rules',0.5,-0.5), cand('set',-0.2,0.4)], 'roi');
t('leave one out: slate A judged by B (set wins B), slate B by A (rules win A)', L1.picks.map(p=>p.slate+':'+p.rules.name).join()==='A:set,B:rules' && Math.abs(B.summarize(L1.rows,'picker').roi - (-0.35))<1e-9, L1.picks);
const fake = (maxN, n) => ({maxN, std:{entries:{length:n}}});
t('contest size groups', B.sizeOf(fake(1, 90000))==='single' && B.sizeOf(fake(20, 4999))==='small' && B.sizeOf(fake(150, 5000))==='large');
// editable grid
t('grid: standard lists per type: showdown 9,600 (ownership caps off), classic 3,456 (no captain values), custom lists multiply', B.grid('NFL', B.gridFor({}, 'NFL', 'showdown')).length===9600 && B.gridSize(B.gridFor({}, 'NFL', 'showdown'))===9600 && B.gridSize(B.gridFor({}, 'NBA', 'classic'))===3456 && B.grid('NFL', B.gridFor({}, 'NFL', 'showdown')).filter(r=>r.cptField===1).length===4800 && JSON.stringify(B.gridFor({}, 'NFL', 'classic').minSal)==='[45000,47000,49000]' && B.gridFor({}, 'NFL', 'showdown').seCap.length===2 && B.grid('NFL', B.gridFor({}, 'NFL', 'classic')).every(r=>r.cap===B.defaults('NFL').cap && r.seCap==null) && B.grid('NFL',{cap:[35],player:[90],uniques:[2],floor:[0,20],fieldMult:[null],cptField:[null],ownSum:[null],ownProd:[null],sort:['top1','top01']}).length===4 && B.grid('NFL',{sort:['top01']}).every(r=>r.sort==='top01'));
// robust stats: one jackpot contest carries a setting
const rowsOf = list => list.map(([slate, pay], i)=>({slate, key: slate+'|'+i, picker:{n:1, cost:1, pay, roi:pay-1, top1:0}}));
const jack = B.slateAgg(rowsOf([['A',20],['A',0],['B',0],['C',0]])), steady = B.slateAgg(rowsOf([['A',1.2],['A',1.2],['B',1.2],['C',1.2]])), defA = B.slateAgg(rowsOf([['A',1],['A',1],['B',1],['C',1]]));
const sj = B.aggStats(jack, defA), ss = B.aggStats(steady, defA);
t('robust: jackpot ROI +400% but 0 without its best contest, 100% of payout from one contest', Math.abs(sj.roi-4)<1e-9 && Math.abs(sj.trim+1)<1e-9 && sj.jackpot===1 && sj.slatesBeat===1 && sj.slatesOf===3, sj);
t('robust ranking prefers steady, plain ROI prefers jackpot', B.scoreOf(ss,'robust') > B.scoreOf(sj,'robust') && B.scoreOf(sj,'roi') > B.scoreOf(ss,'roi') && B.scoreOf(ss,'slates')>B.scoreOf(sj,'slates'));
const H1 = B.holdout([{rules:'jack', agg:jack}, {rules:'steady', agg:steady}], defA, 'roi');
t('holdout: plain ROI picks steady when A is held out, jackpot otherwise', H1.picks.map(p=>p.slate+':'+p.c.rules).join()==='A:steady,B:jack,C:jack' && H1.of===3 && H1.beat===1, H1.picks.map(p=>p.c.rules));
// quality floor is a searchable value; quality values multiply the grid
{ const P = require('../js/picker-core.js');
  const sd = B.gridFor({}, 'NBA', 'showdown');
  t('quality floor in the search grid', B.gridSize({...sd, quality:[0,P.QUALITY]})===9600 && B.grid('NBA', {...sd, quality:[0,50,60]}).length===14400
    && B.ruleId({...B.defaults('NBA'), quality:0})!==B.ruleId(B.defaults('NBA')) && B.defaults('NBA').quality===P.QUALITY); }
// top 0.1% finishes are counted and added up next to top 1%
{ const rows = [{slate:'A', key:'A|1', picker:{n:2, cost:2, pay:5, roi:1.5, top1:2, top01:1}}, {slate:'B', key:'B|1', picker:{n:1, cost:1, pay:0, roi:-1, top1:0, top01:0}}, {slate:'B', key:'B|2', picker:{n:1, cost:1, pay:3, roi:2, top1:1}}];
  const ag = B.slateAgg(rows), st = B.aggStats(ag, ag);
  t('top 0.1% summed in summarize and slate stats (old rows without it count 0)', out[0].played.top01!=null && B.summarize(rows,'picker').top01===1 && st.top01===1 && st.top1===3); }
t('ownership caps in ruleId and game groups', B.ruleId({...B.defaults('NBA'), ownSum:50})!==B.ruleId(B.defaults('NBA')) && B.ruleId({...B.defaults('NBA'), ownProd:50})!==B.ruleId({...B.defaults('NBA'), ownSum:50})
  && ['1','2','3','4','5','7','8','12'].map(B.gamesGroup).join()===',2,3-4,3-4,5-7,5-7,8+,8+');
// NBA classic defaults (Dec 4, 2026): own classic set; NBA showdown and NBA single entry unchanged
{ const dc = B.defaults('NBA','classic'), ds = B.defaults('NBA'), se = B.seDefaults('NBA');
  t('NBA classic defaults: player 20, 3 uniques, floor 0, 4x, sum own 50, product own 75, min $49,000', dc.player===20 && dc.uniques===3 && dc.floor===0 && dc.fieldMult===4 && dc.ownSum===50 && dc.ownProd===75 && dc.minSal===49000, dc);
  t('NBA showdown defaults unchanged (25/80/2/40/4x, no own caps, no min salary)', ds.cap===25 && ds.player===80 && ds.uniques===2 && ds.floor===40 && ds.fieldMult===4 && ds.ownSum==null && ds.ownProd==null && ds.minSal==null && JSON.stringify(B.defaults('NBA','showdown'))===JSON.stringify(ds));
  t('NBA SE defaults unchanged, same for classic', se.floor===0 && se.player===80 && se.minSal==null && JSON.stringify(B.seDefaults('NBA classic'))===JSON.stringify(se));
  t('NBA classic rules key; other sports share one', B.ruleKey('NBA','classic')==='NBA classic' && B.ruleKey('NBA','showdown')==='NBA' && B.ruleKey('NFL','classic')==='NFL' && JSON.stringify(B.defaults('NBA classic'))===JSON.stringify(dc) && JSON.stringify(B.defaults('NFL','classic'))===JSON.stringify(B.defaults('NFL')));
  t('search combos carry no min salary (tried separately)', B.grid('NBA', B.gridFor({}, 'NBA', 'classic')).every(r=>r.minSal===null));
  t('slate type from the pool', B.fmtOf({pool:{capIdx:0}})==='showdown' && B.fmtOf({pool:{capIdx:-1}})==='classic'); }
{ // every slate counts once: slate A has 11 contests that all hit, B and C one contest each
  const row = (slate, pay, cost, top1) => ({slate, picker:{n:1, pay, cost, top1, top01:0, copies:0, heavy:0, known:1}});
  const rows = [...Array(11)].map(()=>row('A', 30, 10, 1)).concat([row('B', 0, 10, 0), row('C', 10, 10, 0)]);
  const agg = B.slateAgg(rows), ref = B.slateAgg([row('A', 10, 10, 0), row('B', 10, 10, 0), row('C', 10, 10, 0)]);
  const pc = B.aggStats(agg, ref), ps = B.aggStats(agg, ref, null, true);
  t('per contest: slate A dominates', Math.abs(pc.roi - (330+0+10)/130 + 1) < 1e-9);
  t('per slate: mean of slate ROIs, trim drops the best slate, jackpot from one slate', Math.abs(ps.roi - ((3+0+1)/3-1)) < 1e-9 && Math.abs(ps.trim - ((0+1)/2-1)) < 1e-9 && Math.abs(ps.jackpot - 0.75) < 1e-9 && ps.top1Slates===1 && ps.slatesBeat===1 && ps.slatesOf===3, ps);
  const H = B.holdout([{agg}], ref, 'robust', null, true);
  t('per-slate holdout: mean of held-out slate ROIs', Math.abs(H.roi - ((3+0+1)/3-1)) < 1e-9 && Math.abs(H.def.roi) < 1e-9, H);
}
{ // slimContest (memory): scores the same as the full contest
  const S = B.slimContest(Cn), strip = o => JSON.stringify(o, (k, v)=>k==='_played' ? undefined : v);
  const same = slate.pool.rows.every(r=>{ const a = B.lineupPoints(r, slate, Cn), b = B.lineupPoints(r, slate, S); return a.points===b.points && a.copies===b.copies && a.missing===b.missing; });
  t('slim contest: every pool lineup scores the same (points, copies, missing)', same);
  t('slim contest: your entries score the same', strip(B.playedOf(S))===strip(B.playedOf(Cn)), [B.playedOf(S), B.playedOf(Cn)]);
  const o1 = B.runSlate(slate, [Cn, CSE], [rec, recSE], {cap:100, player:100, uniques:0, floor:0, fieldMult:null}, 'max');
  const o2 = B.runSlate(slate, [B.slimContest(Cn), B.slimContest(CSE)], [rec, recSE], {cap:100, player:100, uniques:0, floor:0, fieldMult:null}, 'max');
  t('slim contest: runSlate results match', JSON.stringify(o1.map(x=>[x.picker, x.played, x.missing]))===JSON.stringify(o2.map(x=>[x.picker, x.played, x.missing])));
  t('slim contest keeps no field entries', !S.std.entries.length===false && !Array.isArray(S.std.entries) && S.std.entries.length===Cn.std.entries.length && B.sizeOf(S)===B.sizeOf(Cn));
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
