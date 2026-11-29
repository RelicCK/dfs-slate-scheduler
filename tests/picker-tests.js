// Lineup Picker checks.   node tests/picker-tests.js [pool.csv entries.csv expected-ids.txt]
// With the optional real files it checks the picks match a reference build exactly (files kept private).
const P = require('../js/picker-core.js'), C = require('../js/dupe-core.js'), fs = require('fs');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const csv = rows => C.toCSV(rows);
t('round half to even', P.roundHalfEven(52.5)===52 && P.roundHalfEven(53.5)===54 && P.roundHalfEven(17.85)===18);
// showdown pool: captain IDs = flex ID + 100
const H=['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','Proj','Actual','Own','Top 1% (displayed)','Top 0.1%','Uniqueness'];
const L=(c,f,top,u=50)=>[String(c+100),...f.map(String),'80','','150%',top+'%','0.1%',String(u)];
const pool = P.parsePool(csv([H,
  L(1,[2,3,4,5,6],3.0), L(2,[1,3,4,5,6],2.9),  // captain swap of the same 6 players: 0 different, must be skipped
  L(1,[2,3,4,5,7],2.8),                          // 1 player different: skipped with 2 uniques
  L(1,[2,3,4,7,8],2.7),                          // 2 different: allowed
  L(1,[2,3,10,11,12],2.6),                       // fine, but captain 1 is capped at 2 of 4
  L(10,[1,2,11,12,14],2.5,10)]));
t('showdown detected', pool.capIdx===0 && pool.slots.length===6);
t('captain offset detected', P.identity(pool,null).how==='captain ID offset 100');
let r = P.pick(pool, null, {n:4, capPct:50, playerPct:100});
t('captain swap and 1-player twin skipped, cap 2 of 4 captains', r.picks.map(x=>x.i).join()==='0,3,5', r.picks.map(x=>x.i));
r = P.pick(pool, null, {n:4, capPct:50, playerPct:100, uFloor:20});
t('uniqueness floor drops low-uniqueness lineups', !r.picks.some(x=>x.i===5));
r = P.pick(pool, null, {n:4, capPct:100, playerPct:100, uniques:1});
t('uniques 1 allows a 1-player twin but not a captain swap', r.picks.map(x=>x.i).join()==='0,2,3,4', r.picks.map(x=>x.i));
// ties: Top 0.1% then file order
const tp = P.parsePool(csv([['PG','SG','SF','Proj','Top 1%','Top 0.1%'],['1','2','3','1','2%','0.1%'],['4','5','6','1','2%','0.3%'],['7','8','9','1','2%','0.1%']]));
t('classic pool, ties by Top 0.1% then file order', tp.capIdx===-1 && P.pick(tp,null,{n:3}).picks.map(x=>x.i).join()==='1,0,2');
// entries + upload
const EH=['Entry ID','Contest Name','Contest ID','Entry Fee','CPT','FLEX','FLEX','FLEX','FLEX','FLEX','','Instructions'];
const ent = P.parseEntries(csv([EH, ['11','Big','900','$5','101','2','3','4','5','6','','x'], ['12','Big','900','$5','101','2','3','4','5','6','','Position,Name + ID'], ['13','Single','901','$5','101','2','3','4','5','6','',''],
  ['','','','','','','','','','','','QB','A (101)','A','101','CPT']]));
t('entries parsed', ent.entries.length===3 && ent.slots.length===6 && ent.idName.get('101')==='A');
r = P.pick(pool, null, {n:3, capPct:100, playerPct:100});
const up = C.parseCSV(P.uploadCSV(pool, ent, r.picks).csv.trim());
t('upload header and entry IDs', up[0].join()==='Entry ID,Contest Name,Contest ID,Entry Fee,CPT,FLEX,FLEX,FLEX,FLEX,FLEX' && up.slice(1).map(x=>x[0]).join()==='11,12,13');
t('single-entry contest gets lineup #1, the rest in order', up[3].slice(4).join()==='101,2,3,4,5,6' && up[1].slice(4).join()==='101,2,3,4,7,8' && up[2].slice(4).join()==='101,2,3,10,11,12', up);
const pool2 = P.parsePool(csv([H, L(1,[2,3,4,5,6],3.0)]));
const entTxt = csv([EH, ['11','Big','900','$5','101','2','3','4','5','6','','x'], ...[['101','CPT'],['1','FLEX'],['2','FLEX'],['3','FLEX'],['4','FLEX'],['5','FLEX'],['6','FLEX']].map(([id,pos])=>['','','','','','','','','','','','QB','P'+id+' ('+id+')','P'+id,id,pos])]);
const other = csv([EH, ['21','X','905','$5','901','902','903','904','905','906','',''], ['','','','','','','','','','','','QB','Z (901)','Z','901','CPT']]);
const m = P.matchSavedEntries(pool2, [{name:'other.csv', text:other, at:2}, {name:'sea.csv', text:entTxt, at:1}]);
t('saved entries file matched to the pool by player IDs', m && m.file.name==='sea.csv' && m.ent.entries.length===1);
t('no saved file for another slate', P.matchSavedEntries(pool2, [{name:'other.csv', text:other, at:2}])===null);
{ const rr = P.pick(pool, null, {n:4, capPct:50, playerPct:100}); const sm = P.summarize(pool, null, rr); const e1 = sm.exposure.find(e=>e.key==='id:1');
  t('exposure split: CPT + FLEX = Total', e1 && e1.cpt===2 && e1.flex===1 && e1.total===3 && sm.exposure.every(e=>e.cpt+e.flex===e.total), e1);
  const own = P.parseProjections(csv([['Name','DFS ID','FLEX Proj','CPT Proj','FLEX Own','CPT Own'],['A','1','10','15','40.5','12']]), rr.key);
  t('projections ownership by DFS ID', own('id:1').flex===40.5 && own('id:1').cpt===12 && own('id:99')===null); }
if(process.argv[4]){
  const [pf, ef, xf] = process.argv.slice(2);
  const p = P.parsePool(fs.readFileSync(pf,'utf8')), e = P.parseEntries(fs.readFileSync(ef,'utf8'));
  const got = P.pick(p, e, {n:e.entries.length}).picks.map(x=>x.ids[0]+'|'+x.ids.slice(1).sort((a,b)=>a-b).join(','));
  const exp = fs.readFileSync(xf,'utf8').trim().split(/\r?\n/);
  t('real slate reproduces the reference build exactly', JSON.stringify(got)===JSON.stringify(exp), got.filter(x=>exp.includes(x)).length);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
