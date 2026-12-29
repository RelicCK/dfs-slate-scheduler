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
let r = P.pick(pool, null, {n:4, quality:0, capPct:50, playerPct:100});
t('captain swap and 1-player twin skipped, cap 2 of 4 captains', r.picks.map(x=>x.i).join()==='0,3,5', r.picks.map(x=>x.i));
r = P.pick(pool, null, {n:3, quality:0, capPct:100, playerPct:100});
const r1c = P.pick(pool, null, {n:3, quality:0, capPct:100, capN:2, playerPct:100}), r1d = P.pick(pool, null, {n:3, quality:0, capPct:100, capN:1, playerPct:100});
t('SE max per captain (capN): off = same captain x3, 2 = two of captain 1, 1 = one per captain', r.picks.map(x=>x.i).join()==='0,3,4' && r1c.picks.map(x=>x.i).join()==='0,3,5' && r1c.CC===2 && r1d.picks.map(x=>x.i).join()==='0,5', [r.picks.map(x=>x.i), r1c.picks.map(x=>x.i), r1d.picks.map(x=>x.i)]);
const r1q = P.pick(pool, null, {n:3, capPct:100, capN:1, playerPct:100});
t('capN is a rule cap: loosened before a lineup under the quality floor', r1q.picks.length===3 && r1q.overCap===1, [r1q.picks.map(x=>x.i), r1q.overCap]);
r = P.pick(pool, null, {n:4, capPct:50, playerPct:100, uFloor:20});
t('uniqueness floor drops low-uniqueness lineups', !r.picks.some(x=>x.i===5));
r = P.pick(pool, null, {n:4, capPct:100, playerPct:100, uniques:1});
t('uniques 1 allows a 1-player twin but not a captain swap', r.picks.map(x=>x.i).join()==='0,2,3,4', r.picks.map(x=>x.i));
r = P.pick(pool, null, {n:6, capPct:100, playerPct:100, uniques:0, quality:0});
t('uniques 0 (Top 1% only): straight down the pool, captain swap allowed', r.picks.map(x=>x.i).join()==='0,1,2,3,4,5', r.picks.map(x=>x.i));
{ const dp = P.parsePool(csv([H, L(1,[2,3,4,5,6],3.0), L(1,[6,5,4,3,2],2.9), L(1,[2,3,4,5,7],2.8)]));
  const rd = P.pick(dp, null, {n:3, capPct:100, playerPct:100, uniques:0, quality:0});
  t('uniques 0 still skips an exact copy (same captain, same flex in another order)', rd.picks.map(x=>x.i).join()==='0,2', rd.picks.map(x=>x.i)); }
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
{ const rr = P.pick(pool, null, {n:4, quality:0, capPct:50, playerPct:100}); const sm = P.summarize(pool, null, rr); const e1 = sm.exposure.find(e=>e.key==='id:1');
  t('exposure split: CPT + FLEX = Total', e1 && e1.cpt===2 && e1.flex===1 && e1.total===3 && sm.exposure.every(e=>e.cpt+e.flex===e.total), e1);
  const own = P.parseProjections(csv([['Name','DFS ID','FLEX Proj','CPT Proj','FLEX Own','CPT Own'],['A','1','10','15','40.5','12']]), rr.key);
  const ownFD = P.parseProjections(csv([['Name','DFS ID','UTIL Proj','MVP Proj','UTIL Own','MVP Own'],['A','1','10','15','30','8']]), rr.key);
  t('FanDuel projections (UTIL/MVP Own)', ownFD('id:1').flex===30 && ownFD('id:1').cpt===8);
  { const sp = P.parsePool(csv([['CPT','FLEX','Proj','Salary','Top 1%'],['1','2','5','49800','2%'],['3','4','5','47200','1%']])); const ss = P.summarize(sp,null,P.pick(sp,null,{n:2,capPct:100,playerPct:100,uniques:0}));
    t('salary stats', ss.avgSal===48500 && ss.minSal===47200, [ss.avgSal, ss.minSal]); }
  t('projections ownership by DFS ID', own('id:1').flex===40.5 && own('id:1').cpt===12 && own('id:99')===null); }
{ // FanDuel: entries upload template, shared MVP/FLEX IDs, "id:Name" player list
  const FH=['entry_id','contest_id','contest_name','entry_fee','MVP - 1.5X Points','AnyFLEX','AnyFLEX','AnyFLEX','AnyFLEX','AnyFLEX','','Instructions'];
  const pl = ['Player ID + Player Name','Id','Position'];
  const fe = P.parseEntries(csv([FH, ['3001','9-1','Single (Single Entry)','1','','','','','','','','x'], ['3002','9-2','Big','3','','','','','','','',...pl],
    ...'1234567'.split('').map(i=>['','','','','','','','','','','','9-'+i+':Player '+i,'9-'+i,'WR'])]));
  t('FanDuel entries parsed', fe.site==='FD' && fe.entries.length===2 && fe.idName.get('9-3')==='Player 3' && fe.slots.length===6, [fe.site, fe.entries.length, fe.idName.size]);
  const fp = P.parsePool(csv([['MVP','UTIL','UTIL','UTIL','UTIL','UTIL','Proj','Top 1% (displayed)','Top 0.1%'], ['9-1','9-2','9-3','9-4','9-5','9-6','80','3%','1%'], ['9-2','9-1','9-3','9-4','9-5','9-6','80','2.9%','1%'], ['9-7','9-1','9-2','9-3','9-4','9-5','80','2.8%','1%']]));
  const fr = P.pick(fp, fe, {n:2, quality:0, capPct:100, playerPct:100});
  t('FanDuel: MVP swap counts as 0 different, names identity', fr.identity==='names' && fr.picks.map(x=>x.i).join()==='0' , [fr.identity, fr.picks.map(x=>x.i)]);
  const fu = C.parseCSV(P.uploadCSV(fp, fe, P.pick(fp, fe, {n:2, capPct:100, playerPct:100, uniques:1}).picks).csv.trim());
  t('FanDuel upload keeps FanDuel header, single entry gets lineup #1', fu[0].slice(0,5).join()==='entry_id,contest_id,contest_name,entry_fee,MVP - 1.5X Points' && fu[1][0]==='3001' && fu[1][4]==='9-1', fu); }
{ // per-player limits and the field rule
  const lp = P.parsePool(csv([H, L(1,[2,3,4,5,6],3.0), L(1,[2,3,7,8,9],2.9), L(10,[2,11,12,13,14],2.8), L(15,[16,17,18,19,20],2.7)]));
  const key = P.identity(lp,null).key;
  let r = P.pick(lp, null, {n:4, capPct:100, playerPct:100});
  t('no limits: player 2 in 3 of 4', r.picks.filter(x=>x.ids.includes('2')).length===3, r.picks.map(x=>x.i));
  r = P.pick(lp, null, {n:4, capPct:100, playerPct:100, limits:{[key('2')]:{total:50}}});
  t('max 50% on player 2 -> 2 of 4', r.picks.filter(x=>x.ids.includes('2')).length===2, r.picks.map(x=>x.i));
  r = P.pick(lp, null, {n:4, capPct:100, playerPct:100, limits:{[key('101')]:{cpt:25}}});
  t('captain max 25% on player 1 -> 1 of 4 as captain', r.picks.filter(x=>x.ids[0]==='101').length===1, r.picks.map(x=>x.i));
  const own = k => k===key('2') ? {cpt:0, flex:10} : null;
  r = P.pick(lp, null, {n:4, quality:0, capPct:100, playerPct:100, fieldPlus:15, own});
  t('field +15 on a 10% player caps him at 25% (1 of 4)', r.picks.filter(x=>x.ids.includes('2')).length===1 && r.fieldPlus===15, r.picks.map(x=>x.i));
  r = P.pick(lp, null, {n:4, quality:0, capPct:100, playerPct:100, fieldMult:2, fieldFloor:0, own});
  t('2x field on a 10% player: 20% of 4 rounds to 0, but the field rule never goes below 1 lineup', r.picks.filter(x=>x.ids.includes('2')).length===1, r.picks.map(x=>x.i));
  r = P.pick(lp, null, {n:4, quality:0, capPct:100, playerPct:100, fieldMult:2, fieldPlus:15, fieldFloor:25, own});
  t('floor 25% keeps him at 1 of 4', r.picks.filter(x=>x.ids.includes('2')).length===1, r.picks.map(x=>x.i));
  { const own1 = k => k===key('101') ? {cpt:50, flex:10} : null, c1 = x => x.picks.filter(y=>y.ids[0]==='101').length;
    t('captain cap 25%: player 1 captains 1 of 4', c1(P.pick(lp, null, {n:4, quality:0, capPct:25, playerPct:100, own:own1}))===1);
    r = P.pick(lp, null, {n:4, capPct:25, playerPct:100, cptField:1, own:own1});
    t('captain at least field: 50%-owned captain goes to 2 of 4 despite the 25% cap', c1(r)===2 && r.cptField===1, r.picks.map(x=>x.i));
    t('captain at least field: other captains keep the 25% cap', r.capFor(key('110'))===1);
    t('captain at least field: your own Max % still wins', c1(P.pick(lp, null, {n:4, capPct:25, playerPct:100, cptField:1, own:own1, limits:{[key('101')]:{cpt:25}}}))===1);
    t('captain at least field: off without projections', P.pick(lp, null, {n:4, capPct:25, playerPct:100, cptField:1}).cptField===null); }
  r = P.pick(lp, null, {n:4, capPct:100, playerPct:100, fieldPlus:15});
  t('field rule is off without projections', r.fieldPlus===null && r.picks.filter(x=>x.ids.includes('2')).length===3); }
// quality floor: caps must not force a junk lineup (DEN-PHI FD, pick 15 at pool rank 4,779)
{ const qp = P.parsePool(csv([H, L(1,[2,3,4,5,6],3.0), L(1,[2,3,7,8,9],2.9), L(1,[2,10,11,12,13],2.8), L(20,[21,22,23,24,25],0.1)]));
  const st = x => x.picks.map(y=>y.i).join();
  let r = P.pick(qp, null, {n:3, capPct:100, playerPct:67, quality:0});
  t('quality off: player cap 67% of 3 forces the 0.1% lineup in', st(r)==='0,1,3', st(r));
  r = P.pick(qp, null, {n:3, capPct:100, playerPct:67, qualityRank:1});
  t('quality floor 25%: the cap is loosened by 1 instead of taking a lineup under 25% of the best', st(r)==='0,1,2' && r.overCap===1 && r.relaxed===1 && r.weak===0 && r.belowQuality===1, [st(r), r.overCap, r.relaxed]);
  r = P.pick(qp, null, {n:3, capPct:100, playerPct:67, qualityRank:1, limits:{[P.identity(qp,null).key('2')]:{total:67}}});
  t('your own Max % is never loosened: the weak lineup is the last resort', st(r)==='0,1,3' && r.weak===1, st(r));
  t('quality 5%: 0.1% is under 0.15% (5% of 3%) and is skipped; at 3% it passes (0.09%) and is taken', st(P.pick(qp, null, {n:3, capPct:100, playerPct:67, qualityRank:1, quality:5}))==='0,1,2' && st(P.pick(qp, null, {n:3, capPct:100, playerPct:67, qualityRank:1, quality:3}))==='0,1,3');
  t('enough good lineups: nothing loosened', (r = P.pick(qp, null, {n:2, capPct:100, playerPct:100, qualityRank:1}), st(r)==='0,1' && r.overCap===0 && r.weak===0)); }
// uniques run out before the quality floor (small player pool, MIN@LAC DK): good lineups 1 player apart beat weak ones
{ const tp2 = P.parsePool(csv([H, L(1,[2,3,4,5,6],3.0), L(2,[1,3,4,5,6],2.95), L(1,[2,3,4,5,7],2.8), L(2,[11,12,13,14,15],0.5)]));
  const st = x => x.picks.map(y=>y.i).join();
  let r = P.pick(tp2, null, {n:3, capPct:100, playerPct:100, quality:0});
  t('quality off: uniques 2 hold, the weak lineup fills', st(r)==='0,3', st(r));
  r = P.pick(tp2, null, {n:3, capPct:100, playerPct:100, qualityRank:1});
  t('quality on: a good lineup 1 player apart before a weak one; never the captain swap (0 apart)', st(r)==='0,2,3' && r.twins===1 && r.weak===1, [st(r), r.twins, r.weak]);
  t('default quality floor is 60%', P.QUALITY===60 && r.quality===60); }
// outliers at the top: the floor is a % of the 10th-best Top 1%, not of the single best
{ const op3 = P.parsePool(csv([H, L(1,[2,3,4,5,6],9.0), L(2,[3,4,5,6,7],8.0), ...Array.from({length:10}, (_,k)=>L(20+k,[40+k,50+k,60+k,70+k,80+k],2.0-k*0.05)), L(90,[91,92,93,94,95],0.7)]));
  const r = P.pick(op3, null, {n:13, capPct:100, playerPct:100});
  t('two outliers (9%, 8%) don\'t set the floor: 60% of the 10th best (1.65%) = 0.99%, so the 0.7% lineup is the only one under it', P.QUALITY_RANK===10 && Math.abs(r.qualityRef-1.65)<1e-9 && r.belowQuality===1 && r.picks.length===13 && r.weak===1, [r.qualityRef, r.belowQuality, r.weak]);
  const r1 = P.pick(op3, null, {n:13, capPct:100, playerPct:100, qualityRank:1});
  t('with the single best as reference (old way) 60% of 9% = 5.4% leaves only the two outliers', r1.belowQuality===11); }
// sports: detection, NHL classic, FanDuel single-game projections, classic projections
{ t('sport from Sim Savant file name', P.detectSport('nba-dk-min-sac-2026-11-29.csv')==='NBA' && P.detectSport('nhl-fd-bos-nyr.csv')==='NHL' && P.detectSport('nfl-dk-car-tb-2026-11-30 (3).csv')==='NFL');
  const hp = P.parsePool(csv([['C','C','W','W','W','D','D','G','UTIL','Proj','Top 1%','Top 0.1%'],
    ['1','2','3','4','5','6','7','8','9','30','2%','0.2%'], ['1','2','3','4','5','6','7','8','10','30','1.9%','0.2%'], ['1','2','3','4','5','6','7','11','12','30','1.8%','0.2%']]));
  { const fb = {slots:['QB','RB','RB','WR','WR','WR','FLEX','S-FLEX']}; // Sim Savant's college files say ncaaf / ncaab
    t('college pools are CFB / CBB, not NFL / NBA', P.detectSport('ncaaf-dk-main-2026-12-23 (2).csv', fb)==='CFB' && P.detectSport('ncaaf-fd-ind-byu.csv', fb, {entries:[{contest:'Free Play'}]})==='CFB' && P.detectSport('pool.csv', fb, {entries:[{contest:'NCAAF $5K'}]})==='CFB'
      && P.detectSport('ncaab-dk-main.csv', {slots:['G','F','C']})==='CBB' && P.detectSport('nfl-dk-main.csv', fb)==='NFL'); }
  t('sport from contest names, then roster slots', P.detectSport('pool.csv', hp, {entries:[{contest:'NHL $5K Slapshot'}]})==='NHL' && P.detectSport('pool.csv', hp, null)==='NHL'
    && P.detectSport('', {slots:['PG','SG','SF','PF','C','G','F','UTIL']}, null)==='NBA' && P.detectSport('', {slots:['CPT','FLEX']}, null)==='');
  const r = P.pick(hp, null, {n:3, quality:0});
  t('NHL classic: no captain cap, 2 uniques (lineup 2 is 1 player apart)', hp.capIdx===-1 && r.picks.map(x=>x.i).join()==='0,2', r.picks.map(x=>x.i));
  const he = P.parseEntries(csv([['Entry ID','Contest Name','Contest ID','Entry Fee','C','C','W','W','W','D','D','G','UTIL','','Instructions'],
    ['31','NHL Slapshot','700','$3','','','','','','','','','','',''], ['32','NHL Slapshot','700','$3','','','','','','','','','','','']]));
  const hu = C.parseCSV(P.uploadCSV(hp, he, r.picks).csv.trim());
  t('NHL classic upload', hu.length===3 && hu[0].slice(4).join()==='C,C,W,W,W,D,D,G,UTIL' && hu[1].slice(4).join()==='1,2,3,4,5,6,7,8,9', hu);
  const fdo = P.parseProjections(csv([['Name','DFS ID','UTIL Own','MVP Own','STAR Own','PRO Own'],['A','5-1','40','10','8','6']]), k=>k);
  t('FanDuel single game: STAR and PRO count toward the total', fdo('5-1').cpt===10 && fdo('5-1').flex===54);
  const clo = P.parseProjections(csv([['Name','DFS ID','Salary','Proj','Own'],['B','77','5000','20','12.5%']]), k=>k);
  t('classic projections: one Own column', clo('77').flex===12.5 && isNaN(clo('77').cpt)); }
// entries files synced between devices: index keeps newest first, no duplicates, 7 days, 150 files
{ const ES = require('../js/entry-sync.js'), now = 1e12, day = 86400e3;
  let f = ES.addToIndex([{name:'a',hash:'h1',at:now-day},{name:'old',hash:'h0',at:now-8*day}], {name:'b',hash:'h2',at:now}, now);
  t('entries index: newest first, old files dropped', f.map(x=>x.hash).join()==='h2,h1', f);
  f = ES.addToIndex(f, {name:'a2',hash:'h1',at:now+1}, now+1);
  t('entries index: same file again moves to the top once', f.map(x=>x.hash).join()==='h1,h2' && f[0].name==='a2', f);
  let big = []; for(let i=0;i<160;i++) big = ES.addToIndex(big, {name:'f'+i, hash:'x'+i, at:now+i}, now+i);
  t('entries index: newest 150 kept', big.length===150 && big[0].hash==='x159');
  // a file dropped for another slate makes way; a late-swap file missing some players, or one without a player list, stays
  const pool = {rows:[{ids:['1','2','3']},{ids:['1','4','5']}]}, ent = ids => ({idName: new Map(ids.map(x=>[x,'P'+x]))});
  t('entries for another slate: seen by its player list', ES.otherSlate(pool, ent(['7','8','9'])) && !ES.otherSlate(pool, ent(['1','2','3'])) && !ES.otherSlate(pool, ent([])));
  t('no sync set up: the status says so and links to it', /not set up in this browser/.test(ES.statusHtml('off')) && /analytics\.html#history/.test(ES.statusHtml('off')));
  t('status text is escaped', !/<img/.test(ES.statusHtml('error', {error:{message:'<img src=x>'}}))); }
if(process.argv[4]){
  const [pf, ef, xf] = process.argv.slice(2);
  const p = P.parsePool(fs.readFileSync(pf,'utf8')), e = P.parseEntries(fs.readFileSync(ef,'utf8'));
  const got = P.pick(p, e, {n:e.entries.length}).picks.map(x=>x.ids[0]+'|'+x.ids.slice(1).sort((a,b)=>a-b).join(','));
  const exp = fs.readFileSync(xf,'utf8').trim().split(/\r?\n/);
  t('real slate reproduces the reference build exactly', JSON.stringify(got)===JSON.stringify(exp), got.filter(x=>exp.includes(x)).length);
}
// min salary: lineups below the floor are skipped (no salary column -> kept)
{ const sp = P.parsePool(csv([['PG','SG','SF','Proj','Top 1%','Salary'],['1','2','3','1','3%','48000'],['4','5','6','1','2%','49500'],['7','8','9','1','1%','50000']]));
  t('min salary floor', P.pick(sp,null,{n:3, minSal:49000}).picks.map(x=>x.i).join()==='1,2' && P.pick(sp,null,{n:3}).picks.length===3); }
// sort by: Top 0.1% or ROI instead of Top 1%
{ const sp = P.parsePool(csv([['PG','SG','SF','Proj','Top 1%','Top 0.1%','ROI'],['1','2','3','1','3%','0.1%','5'],['4','5','6','1','2%','0.3%','9'],['7','8','9','1','1%','0.2%','7']]));
  const o = s => P.pick(sp,null,{n:1, sortBy:s}).picks[0].i;
  t('sort by Top 1% / Top 0.1% / ROI', o()===0 && o('top01')===1 && o('roi')===1 && P.pick(sp,null,{n:3, sortBy:'roi', quality:0}).picks.map(x=>x.i).join()==='1,2,0'); }
// single entry only: SE rows get picks, filled multi-entry rows copied untouched, blank ones left out
{ const se = P.parseEntries(csv([EH, ['11','Big GPP','900','$5','901','902','903','904','905','906','',''], ['12','Big GPP','900','$5','','','','','','','',''],
    ['13','Huddle [Single Entry]','901','$5','','','','','','','',''], ['14','Dribbler (Single Entry)','902','$5','','','','','','','','']]));
  t('single entry detected by contest name', se.entries.map(P.isSingleEntry).join()==='false,false,true,true');
  const rr = P.pick(pool, null, {n:2, capPct:100, playerPct:100});
  const u = P.uploadCSV(pool, se, rr.picks, {only: P.isSingleEntry}), uu = C.parseCSV(u.csv.trim());
  t('single entry only: GPP lineup kept exactly, blank GPP row left out, SE rows filled', uu.slice(1).map(x=>x[0]).join()==='11,13,14' && uu[1].slice(4).join()==='901,902,903,904,905,906'
    && uu[2].slice(4).join()===rr.picks[0].ids.join() && uu[3].slice(4).join()===rr.picks[1].ids.join() && u.filled===2 && u.kept===1 && u.blank===1 && u.toFill===2, u); }
{ // one upload, two rule sets: single-entry contests from their own picks, the rest from the regular picks
  const E2 = P.parseEntries(csv([EH, ['21','Big','900','$5','','','','','','','',''], ['22','Big','900','$5','','','','','','','',''], ['23','NBA Single Entry','901','$5','','','','','','','','']]));
  const A = pool.rows.slice(0,2), Bp = [pool.rows[5]];
  const u = C.parseCSV(P.uploadCSV(pool, E2, null, {groups:[{only:P.isSingleEntry, picks:Bp}, {picks:A}]}).csv.trim());
  t('groups: single entry gets its own pick, multi-entry gets the regular picks in order', u[1][0]==='21' && u[1].slice(4).join()===A[0].ids.join() && u[2].slice(4).join()===A[1].ids.join() && u[3][0]==='23' && u[3].slice(4).join()===Bp[0].ids.join(), u); }
{ // contest size from the prize pool in the name and the fee; small multi-entry contests kept, no dupes against them
  const sz = (c,f) => P.contestSize({contest:c, fee:f});
  t('contest size: prize pool / (fee x 0.85), bracket amounts ignored', sz('NFL Showdown $50K Flea Flicker [$10K to 1st] (KC @ BUF)','$5')===11765 && sz('NFL $1.5M Millionaire','$20')===88235 && sz('NBA Showdown $500 High Five [Single Entry]','$5')===118 && sz('Freeroll','$0')===null && sz('Mystery','$5')===null);
  const g = (c,f,id,o) => P.contestGroup({contest:c, fee:f, contestId:id}, o);
  t('contest groups: se / small / large, unknown counts as large, your flip wins', g('NFL $20K Flea Flicker','$5','1')==='small' && g('NFL $300K Flea Flicker','$5','2')==='large'
    && g('NFL $5K Huddle [Single Entry]','$5','3')==='se' && g('Mystery','$5','4')==='large' && g('NFL $20K Flea Flicker','$5','1',{1:'large'})==='large' && g('Mystery','$5','4',{4:'small'})==='small');
  const E3 = P.parseEntries(csv([EH, ['31','NFL $20K Small','900','$5','A (101)','2','3','4','5','6','',''], ['32','NFL $300K Big','901','$5','101','2','3','4','5','6','',''], ['33','NFL $300K Big','901','$5','','','','','','','','']]));
  const keep = e => P.contestGroup(e)==='small';
  const kl = P.entryLineups(E3, keep);
  t('kept lineups read from the entries file (Name (id) cells too)', kl.length===1 && kl[0].join()==='101,2,3,4,5,6', kl);
  const r1 = P.pick(pool, null, {n:2, capPct:100, playerPct:100, avoid:kl});
  t('picks avoid a kept lineup and its captain swap', !r1.picks.some(x=>x.i===0 || x.i===1) && r1.avoided>=2, r1.picks.map(x=>x.i));
  const u = P.uploadCSV(pool, E3, r1.picks, {only: e=>!keep(e)}), uu = C.parseCSV(u.csv.trim());
  t('small contest row copied as is, large rows filled', uu[1][0]==='31' && uu[1][4]==='A (101)' && uu[2].slice(4).join()===r1.picks[0].ids.join() && u.kept===1 && u.filled===2, uu); }
{ const le = P.parseEntries(csv([EH, ['31','Big','900','$5','101','2','3','4','5','6','',''], ['','','','','','','','','','','','RB','Bucky Irving (101) (LOCKED)','Bucky Irving','101','CPT'], ['','','','','','','','','','','','RB','Bucky Irving (1) (LOCKED)','Bucky Irving','1','FLEX']]));
  t('entries exported after lock: "Name (id) (LOCKED)" still gives player names', le.idName.get('101')==='Bucky Irving' && le.idName.get('1')==='Bucky Irving', [...le.idName]);
  t('kept lineup cells with (LOCKED) give IDs', P.entryLineups(P.parseEntries(csv([EH, ['31','Big','900','$5','A (101) (LOCKED)','B (2)','3','4','5','6','','']])))[0].join()==='101,2,3,4,5,6'); }
{ const r1 = P.pick(pool, null, {n:2, capPct:100, playerPct:100, uniques:2, avoid:[pool.rows[0].ids]});
  const r2 = P.pick(pool, null, {n:2, capPct:100, playerPct:100, uniques:2, avoid:[pool.rows[0].ids], avoidUniques:1});
  t('avoidUniques 1: only exact copies (and captain swaps) of avoided lineups are skipped', !r1.picks.some(x=>x.i===2) && r2.picks.some(x=>x.i===2) && !r2.picks.some(x=>x.i===0||x.i===1), [r1.picks.map(x=>x.i), r2.picks.map(x=>x.i)]); }
{ // ownership caps (pool percentiles): classic pool, Own column summed, product from projections
  const OH = ['PG','SG','C','Proj','Own','Top 1%'];
  const op = P.parsePool(csv([OH, ['1','2','3','1','150%','5%'], ['4','5','6','1','60%','4%'], ['7','8','9','1','90%','3%'], ['1','5','9','1','100%','2%']]));
  let rr = P.pick(op, null, {n:4, quality:0, playerPct:100, uniques:0, ownSum:50});
  t('sum own 50: only the less-owned half of the pool (Own column)', rr.picks.map(x=>x.i).sort().join()==='1,2' && rr.ownSumCut===90, [rr.picks.map(x=>x.i), rr.ownSumCut]);
  rr = P.pick(op, null, {n:4, quality:0, playerPct:100, uniques:0, ownProd:50});
  t('product own without projections: off, nothing dropped', rr.picks.length===4 && rr.ownProdOff);
  // lineup 0: 50*50*50 = big product; lineup 3: 50*1*1; others: 10% each
  const own = P.parseProjections(csv([['Name','DFS ID','Own'],['a','1','50'],['b','2','50'],['c','3','50'],['d','4','10'],['e','5','1'],['f','6','10'],['g','7','10'],['h','8','10'],['i','9','1']]), id=>'id:'+id);
  const op2 = P.parsePool(csv([['PG','SG','C','Proj','Top 1%'], ['1','2','3','1','5%'], ['4','5','6','1','4%'], ['7','8','9','1','3%'], ['1','5','9','1','2%']]));
  rr = P.pick(op2, null, {n:4, quality:0, playerPct:100, uniques:0, ownProd:50, own});
  t('product own 50: drops the highest product (ties at the cut kept)', rr.picks.map(x=>x.i).sort().join()==='1,2,3', rr.picks.map(x=>x.i));
  rr = P.pick(op2, null, {n:4, quality:0, playerPct:100, uniques:0, ownSum:50, own});
  t('sum own from projections when the pool has no Own column', rr.picks.map(x=>x.i).sort().join()==='1,2' && rr.ownSumCut===21, [rr.picks.map(x=>x.i), rr.ownSumCut]);
  rr = P.pick(op2, null, {n:4, quality:0, playerPct:100, uniques:0, ownSum:100, ownProd:'', own});
  t('100 or blank = off', rr.picks.length===4 && rr.ownSum==null && rr.ownProd==null);
  // showdown: captain uses CPT own
  const sp = P.parsePool(csv([['CPT','FLEX','FLEX','Proj','Top 1%'], ['1','2','3','1','5%'], ['2','1','3','1','4%']]));
  const so = P.parseProjections(csv([['Name','DFS ID','FLEX Own','CPT Own'],['a','1','80','40'],['b','2','20','2'],['c','3','10','5']]), id=>id);
  const st = P.ownStats(sp, id=>id, so);
  t('showdown product uses CPT own for the captain', Math.abs(st.prod[0]-Math.log(.4*.2*.1))<1e-9 && Math.abs(st.prod[1]-Math.log(.02*.8*.1))<1e-9); }
// max projected copies (dupe cap): field x product of ownerships
{ const sp = P.parsePool(csv([['CPT','FLEX','FLEX','Proj','Top 1%'], ['1','2','3','1','5%'], ['2','1','3','1','4%'], ['3','1','2','1','3%']]));
  const so = P.parseProjections(csv([['Name','DFS ID','FLEX Own','CPT Own'],['a','1','80','40'],['b','2','20','2'],['c','3','10','5']]), P.identity(sp, null).key);
  const pc = P.projCopies(sp, null, so, 10000); // .4*.2*.1*1e4 = 80, .02*.8*.1*1e4 = 16, .05*.8*.2*1e4 = 80
  t('projected copies = field x product own', Math.abs(pc[0]-80)<1e-6 && Math.abs(pc[1]-16)<1e-6 && Math.abs(pc[2]-80)<1e-6, [...pc]);
  let rd = P.pick(sp, null, {n:3, quality:0, capPct:100, playerPct:100, uniques:0, own:so, maxDupes:20, dupeField:10000});
  t('dupe cap keeps only lineups projected at or under the cap', rd.picks.map(x=>x.i).join()==='1' && rd.dupeOut===2 && rd.maxDupes===20, [rd.picks.map(x=>x.i), rd.dupeOut]);
  rd = P.pick(sp, null, {n:3, quality:0, capPct:100, playerPct:100, uniques:0, own:so, maxDupes:20, dupeField:1000});
  t('smaller field, same cap: all 3 fit', rd.picks.length===3 && rd.dupeOut===0);
  rd = P.pick(sp, null, {n:3, quality:0, capPct:100, playerPct:100, uniques:0, maxDupes:20, dupeField:10000});
  t('no projections: dupe cap off and flagged', rd.picks.length===3 && rd.dupeOff===true && rd.maxDupes==null); }
// min salary is typed on the DK scale and scaled to the site's salary cap
const fdPool = {rows:[{sal:59800},{sal:53100}]}, bigPool = {rows:[{sal:61500}]};
t('min salary: DK as typed, FD x1.2 ($45,000 -> $54,000), FD NHL x1.1, off stays off, cap follows a pool above the table',
  P.siteMinSal(45000,'DK','NFL',null)===45000 && P.siteMinSal(45000,'FD','NFL',fdPool)===54000 && P.siteMinSal(49500,'FD','NBA',null)===59400
  && P.siteMinSal(45000,'FD','NHL',null)===49500 && P.siteMinSal(0,'FD','NFL',null)===0 && P.siteMinSal('', 'FD','NFL',null)===0
  && P.salaryCap('FD','NHL',bigPool)===65000);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
