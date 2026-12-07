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
const T = K.addUp(R);
t('totals: 1 contest read, back = est', T.read===1 && T.paidIn===10 && Math.abs(T.back - s.est) < 1e-9 && T.pending===1, T);
const D = K.byDay(R);
t('by day', D['2026-12-01'].contests===1 && D['2026-12-02'].sports[0]==='NFL');
t('filter by site + text', K.filterRows(R, {site:'DK'}).length===1 && K.filterRows(R, {q:'big'}).length===1 && K.filterRows(R, {from:'2026-12-02'}).length===1);
const B = K.bankDays({'2026-12-01':{dk:100, fd:50}, '2026-12-02':{dk:120, fd:40}, '2026-12-04':{dk:100, fd:40}, '2026-12-03':{del:true}});
t('bankroll change per day, gap marked', B['2026-12-02'].net===10 && B['2026-12-02'].days===1 && B['2026-12-04'].net===-20 && B['2026-12-04'].days===2 && !B['2026-12-01'], B);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
