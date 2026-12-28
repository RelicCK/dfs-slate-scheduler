// Contests page checks.   node tests/contests-tests.js
const K = require('../js/contests-core.js'), C = require('../js/dupe-core.js');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };

// DK standings: 10 entries, mine are 11 (rank 1) and 12 (rank 10)
const SH = ['Rank','EntryId','EntryName','TimeRemaining','Points','Lineup'];
const rows = [SH];
for(let i=0;i<10;i++) rows.push([String(i+1), i===0 ? '11' : i===9 ? '12' : String(500+i), i===0||i===9 ? 'me (1/2)' : 'u'+i, '0', String(100-i*5), 'CPT A FLEX B FLEX C FLEX D FLEX E FLEX F'.replace('F', 'F'+i)]);
const rec = {id:'900', name:'Big', fee:'$5', entries:['11','12'], result:{hash:'h1'}};
const s = K.summarize(C.toCSV(rows), 'contest-standings-900.csv', rec);
t('found both entries, field 10', s.found===2 && s.field===10, s);
t('best rank 1, top 1% counts rank 1 only', s.best===1 && s.top1===1 && s.top01===0, s);
t('estimate: rank 1 paid, rank 10 not', s.cashed===1 && s.est > 0, s);
t('DK has no real winnings', s.won===null);

// Real DraftKings prizes: places paid from the contest's own table, ties share, places dropped once paid
t('places kept until paid: 1st alone, 10th alone', JSON.stringify(s.pos)==='[[1,1,1],[10,1,1]]', s.pos);
const paid = K.applyPrizes(s, {p:[[1,1,20],[2,3,5]]});
t('real prizes: 1st wins $20, 10th nothing', paid.won===20 && paid.cashed===1 && !paid.pos && s.won===null, paid);
t('ties share: 2 of 3 entries tied for 2nd over $10, $6, $0 -> 2 x $5.33', K.payPlaces([[2,3,2]], [[1,1,50],[2,2,10],[3,3,6]]).won===10.67);
t('a tie across the last paid place, inside a wide tier', K.payPlaces([[95,10,1]], [[1,1,500],[2,100,8]]).won===4.8);
t('no table yet, or DraftKings dropped the contest: estimate stays', K.applyPrizes(s, null)===s && K.applyPrizes(s, {gone:1})===s);
{ const tie = [SH]; for(let i=0;i<4;i++) tie.push([String(i<3?1:4), String(20+i), 'u'+i, '0', i<3?'50':'40', 'CPT A FLEX B FLEX C FLEX D FLEX E FLEX F'+i]);
  const x = K.summarize(C.toCSV(tie), 'contest-standings-1.csv', {id:'1', fee:'$5', entries:['20','21','23']});
  t('summarize: 2 of mine in a 3-way tie for 1st, one 4th', JSON.stringify(x.pos)==='[[1,3,2],[4,1,1]]', x.pos); }

// FD results file with a Won column
const FH = ['Rank','Entry Id','Entry Name','Points','Lineup','Won'];
const fd = [FH, ['1','7','me','90','MVP A UTIL B UTIL C UTIL D UTIL E','$25.00'], ['2','8','x','80','MVP B UTIL A UTIL C UTIL D UTIL E','$0']];
const s2 = K.summarize(C.toCSV(fd), 'Contest-1-2.csv', {id:'1-2', fee:'$5', entries:['7']});
t('FD real winnings read', s2.won===25 && s2.cashed===1, s2);

// rows / totals
const L = {slates:{
  a:{date:'2026-12-01', site:'DK', sport:'NBA', label:'DEN@PHI', games:['DEN@PHI'], contests:{
    '900':{id:'900', name:'Big', fee:'$5', entries:['11','12'], result:{hash:'h1'}},
    '901':{id:'901', name:'Extra', fee:'$20', entries:[], extra:{size:100}}}},
  b:{date:'2026-12-02', site:'FD', sport:'NFL', label:'3 games from 1:00 PM', games:['A@B','C@D','E@F'], contests:{
    '1-2':{id:'1-2', name:'FD one', fee:'$5', entries:['7'], result:null}}}}};
const sums = {[K.sumKey(L.slates.a.contests['900'])]: s, [K.sumKey({result:{hash:'fd'}, entries:['7']})]: s2};
const R = K.slateRows(L, sums);
t('two slates, newest first, extras left out', R.length===2 && R[0].key==='b' && R[1].contests.length===1, R.map(r=>r.key));
t('fees = fee x entries', R[1].fees===10 && R[0].fees===5);
t('format from games', R[0].format==='classic' && R[1].format==='showdown');
t('extras on request', K.slateRows(L, sums, true)[1].contests.length===2);
{ const ck = K.sumKey(L.slates.a.contests['900']), c0 = m => K.slateRows(L, m)[1].contests[0];
  const v1 = c0({[ck]: {...s, v:1, pos: undefined}}), fd1 = c0({[ck]: {...s2, v:1}});
  t('results cached before real prizes: DK shown but read again, FD kept', v1.sum && v1.old===true && fd1.sum && fd1.old===false);
  const T1 = K.addUp(K.slateRows(L, sums)), T2 = K.addUp(K.slateRows(L, {[ck]: paid}));
  t('totals count estimates, and are real once paid', T1.estimated===1 && !T1.real && T2.estimated===0 && T2.real && T2.net===10, [T1, T2]); }
const T = K.addUp(R);
t('totals: 1 contest read, back = est', T.read===1 && T.paidIn===10 && Math.abs(T.back - s.est) < 1e-9 && T.pending===1, T);
const D = K.byDay(R);
t('by day', D['2026-12-01'].contests===1 && D['2026-12-02'].sports[0]==='NFL');
t('filter by site + text', K.filterRows(R, {site:'DK'}).length===1 && K.filterRows(R, {q:'big'}).length===1 && K.filterRows(R, {from:'2026-12-02'}).length===1);
const B = K.bankDays({'2026-12-01':{dk:100, fd:50}, '2026-12-02':{dk:120, fd:40}, '2026-12-04':{dk:100, fd:40}, '2026-12-03':{del:true}});
t('bankroll change per day, gap marked', B['2026-12-02'].net===10 && B['2026-12-02'].days===1 && B['2026-12-04'].net===-20 && B['2026-12-04'].days===2 && !B['2026-12-01'], B);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
