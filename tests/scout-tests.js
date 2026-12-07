// Scout checks.   node tests/scout-tests.js
const B = require('../js/backtest-core.js'), C = require('../js/dupe-core.js'), S = require('../js/scout-core.js'), PC = require('../js/picker-core.js');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const csv = rows => C.toCSV(rows);
// players P1..P8; captain IDs = id + 100. Pool ranked by Top 1%: lineup i has top1 = 10 - i*0.01
const H=['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','Proj','Actual','Own','Top 1% (displayed)','Top 0.1%','Uniqueness'];
const combos = []; for(let c=1;c<=8;c++){ const rest=[1,2,3,4,5,6,7,8].filter(x=>x!==c); for(let skip=0;skip<rest.length;skip++){ for(let skip2=skip+1;skip2<rest.length;skip2++){ combos.push([c, rest.filter((_,j)=>j!==skip && j!==skip2)]); } } }
const poolRows = combos.map(([c,f],i)=>[String(c+100),...f.map(String),'80','','150%',(10-i*0.01).toFixed(2)+'%','0.1%','50']);
const poolText = csv([H, ...poolRows]);
const EH=['Entry ID','Contest Name','Contest ID','Entry Fee','CPT','FLEX','FLEX','FLEX','FLEX','FLEX','','Instructions'];
const plist = []; for(let i=1;i<=8;i++){ plist.push(['','','','','','','','','','','','CPT','P'+i+' ('+(i+100)+')','P'+i,String(i+100),'CPT']); plist.push(['','','','','','','','','','','','FLEX','P'+i+' ('+i+')','P'+i,String(i),'FLEX']); }
const entText = csv([EH, ['11','Big','900','$5','','','','','','','',''], ...plist]);
const slate = B.prepareSlate({poolText, poolName:'nfl-dk-x.csv', entText, projText:'', sport:'NFL'});
t('slate prepared', !slate.skip, slate.skip);
const lu = (c, f) => 'CPT P'+c+' '+f.map(x=>'FLEX P'+x).join(' ');
const SH = ['Rank','EntryId','EntryName','TimeRemaining','Points','Lineup'];
const rows = [SH]; let id = 1000;
// "ss": 10 entries = pool ranks 1..10 ; "other": 10 entries from the bottom of the pool ; "chalk": 30 entries of one deep lineup
for(let i=0;i<10;i++) rows.push(['', String(id++), 'ss ('+(i+1)+'/10)', '0', String(100-i), lu(...combos[i])]);
for(let i=0;i<10;i++) rows.push(['', String(id++), 'other ('+(i+1)+'/10)', '0', String(50-i), lu(...combos[combos.length-1-i])]);
for(let i=0;i<30;i++) rows.push(['', String(id++), 'u'+i, '0', '10', lu(...combos[combos.length-20])]);
rows.forEach((r,i)=>{ if(i) r[0] = String(i); });
const Cn = B.prepareContest(csv(rows), 'contest-standings-900.csv', {id:'900', name:'Big', fee:'$5', entries:[]});
const P = S.prepare(Cn, slate);
t('pool index covers every pool lineup', P.idx.size===combos.length, P.idx.size);
t('field top-300 share: only ss', Math.abs(P.field.top300 - 10/50) < 1e-9, P.field.top300);
const a = S.analyzeUser(P, 'SS', []);
t('ss: 10 entries, all in top 300, verdict likely', a && a.n===10 && a.prof.top300===1 && a.verdict.code==='likely', a && [a.n, a.prof.top300, a.verdict.code]);
t('ss: pool rank median 5 or 6', a.prof.q.med>=5 && a.prof.q.med<=6, a.prof.q);
const o = S.analyzeUser(P, 'other', []);
t('other: in pool but deep, verdict no', o.prof.inPoolPct===1 && o.prof.top300===0 && o.verdict.code==='no', [o.prof.inPoolPct, o.prof.top300, o.verdict.code]);
t('unknown user -> null', S.analyzeUser(P, 'nobody', [])===null);
t('few entries -> few', S.analyzeUser(P, 'u1', []).verdict.code==='few');
t('captain exposure adds up', Math.abs(a.captains.reduce((s,c)=>s+c.pct,0)-1) < 1e-9);
t('chalk copies counted', S.analyzeUser(P, 'u1', []).dup.medCopies===30);
// sets: a set file holding pool lineups 0..4 (ids) and a "spread" set 100..104
const setFile = idx => csv([EH, ...idx.map((k,i)=>[String(2000+i),'Big','900','$5', String(combos[k][0]+100), ...combos[k][1].map(String), '', '']), ...plist]);
const mk = (label, idx) => ({kind: label, label, prof: S.setProfile(S.setKeys(PC.parseEntries(setFile(idx)), slate, Cn.std), P.idx, P.top)});
const sets = [mk('conc', [0,1,2,3,4]), mk('spread', [100,120,140,150,160])];
t('set keys match the pool', sets[0].prof.inPool===5 && sets[0].prof.top100===1, sets[0].prof);
{ const z = S.analyzeUser(P, 'ss', sets); t('ss closest to the concentrated set', z.style && z.style.label==='conc'); }
const L = S.likelyUsers(P, 5);
t('likely list: ss first, other last', L[0].user==='ss' && L[L.length-1].top300===0, L.map(x=>x.user));
t('user list by entries', S.userList(P)[0].n===10);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
