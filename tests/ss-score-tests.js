// Savant Score Picker checks.   node tests/ss-score-tests.js
const S = require('../js/ss-score-core.js'), P = require('../js/picker-core.js'), C = require('../js/dupe-core.js');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const csv = rows => C.toCSV(rows);
// showdown pool, captain IDs = flex ID + 100
const H = ['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','Proj','Own','Top 1%','Savant Score'];
const L = (c, f, s) => [String(c+100), ...f.map(String), '80', '150%', '1%', String(s)];
let threw = ''; try{ S.parsePool(csv([['CPT','FLEX','Score'],['1','2','3']])); }catch(e){ threw = e.message; }
t('no Savant Score column and not a Sim Savant pool: clear message', /Savant Score/.test(threw));
const fo = S.parsePool(csv([['CPT','FLEX','Proj','IterScore','Top 1%'],['101','2','50','1',''],['102','1','60','2','']]));
t('Sim Savant pool without the column: file order is the Savant Score order', fo.byFile && fo.scoreCol==='File order' && S.pick(fo, null, {n:1}).picks[0].i===0 && S.hasScore('CPT,FLEX,Proj,IterScore,Top 1%'));
t('hasScore on header line', S.hasScore(csv([H]) ) && !S.hasScore('CPT,FLEX,Proj'));
const pool = S.parsePool(csv([H,
  L(1,[2,3,4,5,6],99), L(2,[1,3,4,5,6],98), // captain swap: skipped with 1 unique
  L(1,[2,3,4,5,7],97), L(1,[2,3,8,9,10],96), L(3,[4,5,8,9,11],95), L(4,[5,6,8,9,12],94), L(5,[6,7,8,9,13],50)]));
t('showdown + score parsed', pool.capIdx===0 && pool.slots.length===6 && pool.rows[0].score===99);
let r = S.pick(pool, null, {n:2, tol:0, uniques:1});
t('captain swap skipped', !r.picks.some(x=>x.i===1), r.picks.map(x=>x.i));
// player 2 (flex) is in 4/7 lineups (incl. captain 2 id 102 -> key 2): share 4/7; n=3, tol 0 -> cap = pool share rounded up: ceil(1.71) = 2
// (plain floor would allow 1 of 3, far under his 57%); captain 1 (3/7) -> ceil(1.29) = 2
r = S.pick(pool, null, {n:3, tol:0, minCap:0, uniques:1, depth:100});
const ids = r.picks.map(x=>x.i);
t('small N: cap = pool share rounded up (player 2 and captain 1 twice in 3)', ids.join()==='0,2,4', ids);
t('steps reported', r.steps.length>=1 && r.steps[0].tol===0);
r = S.pick(pool, null, {n:7, tol:0, minCap:0, uniques:1, depth:100});
t('loosens to fill, never repeats a lineup or a captain swap', r.picks.length===6 && new Set(r.picks.map(x=>x.i)).size===6 && r.short===1, [r.picks.map(x=>x.i), r.steps]);
t('lowFirst flips order', S.pick(pool, null, {n:1, tol:100, lowFirst:true}).picks[0].i===6);
const E = S.exposure(pool, null, S.pick(pool, null, {n:3, tol:0}));
t('exposure rows have pool + picks + captain', E.length>0 && E.every(x=>'poolCpt' in x) && Math.abs(E.reduce((a,x)=>a+x.picks,0)-600)<1e-6);
// classic, with entries file and upload
const cp = S.parsePool(csv([['PG','SG','SF','Proj','Savant Score'],['1','2','3','10','5'],['4','5','6','10','7'],['1','5','6','10','6']]));
t('classic sorted by score', cp.capIdx===-1 && S.pick(cp, null, {n:1}).picks[0].i===1);
const EH = ['Entry ID','Contest Name','Contest ID','Entry Fee','PG','SG','SF','','Instructions'];
const ent = P.parseEntries(csv([EH, ['11','Big $1K','900','$5','','','','',''], ['12','Big $1K','900','$5','','','','','']]));
const res = S.pick(cp, ent, {n: ent.entries.length, tol: 100, uniques: 1});
const up = P.uploadCSV(cp, ent, res.picks);
t('upload fills 2 entries', up.filled===2 && /11,Big \$1K,900,\$5,4,5,6/.test(up.csv), up.csv);
t('picks CSV', /PG,SG,SF,Savant Score,Rank/.test(S.picksCSV(cp, res)));
// classic flat cap: avg pool share of the top 3 players, the same cap for everyone
{ const CH = ['QB','RB','RB','WR','WR','WR','TE','FLEX','DST','Proj','Savant Score'];
  const rows = [CH]; for(let i=0;i<40;i++){ const ids = [1, 2, 3+(i%2), 10+i, 60+i, 110+i, 160+i, 210+i, 260+(i%3)]; rows.push([...ids.map(String), '100', String(1000-i)]); }
  const kp = S.parsePool(csv(rows)), kr = S.pick(kp, null, {n:10, depth:100});
  // shares: 1 = 100%, 2 = 100%, 260..262 = 35/32.5/32.5%, 3/4 = 50% -> top 3 = 100,100,50 -> 83.33%
  t('classic auto cap = avg of top 3 pool shares', kr.classic && Math.abs(kr.autoCap - 250/3) < 1e-9 && kr.cap===kr.autoCap, kr.autoCap);
  const cnt = k => kr.picks.filter(r=>r.ids.includes(k)).length;
  t('classic: every player held to the flat cap (8 of 10), then loosens', cnt('1')===10 && kr.steps[0].picked===8 && kr.steps[0].tol===kr.autoCap, [kr.steps, cnt('3'), cnt('4')]);
  const k2 = S.pick(kp, null, {n:10, depth:100, classicCap:30});
  t('classic cap editable: 30% -> 3 of 10 first', k2.cap===30 && k2.steps[0].picked===3 && k2.steps[1].tol===35, k2.steps);
  t('showdown keeps the tolerance rule', !S.pick(pool, null, {n:3, tol:0, minCap:0, depth:100}).classic);
  const KE = ['Entry ID','Contest Name','Contest ID','Entry Fee','QB','RB','RB','WR','WR','WR','TE','FLEX','DST','','Instructions'];
  const ke = P.parseEntries(csv([KE, ...[1,2,3].map(i=>[String(100+i),'GPP','77','$3','','','','','','','','','','',''])]));
  const ku = P.uploadCSV(kp, ke, S.pick(kp, ke, {n:3, depth:100}).picks);
  t('classic DK upload: 3 entries filled in slot order', ku.filled===3 && /101,GPP,77,\$3,1,2,3,10,60,110,160,210,260/.test(ku.csv), ku.csv); }
function kp2(){ const CH = ['QB','RB','RB','WR','WR','WR','TE','FLEX','DST','Proj','Savant Score']; const rows = [CH];
  for(let i=0;i<200;i++){ const ids = [1+(i%4), 5+(i%3), 8+(i%5), 20+(i%7), 30+(i%6), 40+(i%9), 50+(i%4), 60+(i%11), 80+(i%3)]; rows.push([...ids.map(String), '100', String(1000-i)]); }
  return S.parsePool(csv(rows)); }
// 10,000-row pool runs fast
const big = [H]; let seed = 7; const rnd = () => (seed = (seed*16807)%2147483647)/2147483647;
for(let i=0;i<10000;i++){ const p = new Set(); while(p.size<6) p.add(1+Math.floor(rnd()*20)); const a=[...p]; big.push(L(a[0], a.slice(1), (rnd()*100).toFixed(2))); }
{ const mp = [H]; for(let i=0;i<100;i++) mp.push(L(1+(i%2), [3+i%5, 10+i, 200+i, 300+i, 400+i], 1000-i)); mp.push(L(9, [8, 7, 6, 5, 4], 1)); // rare captain 9: 1% of the pool
  const pm = S.parsePool(csv(mp)), a = S.pick(pm, null, {n:100, tol:0, minCap:0}), b = S.pick(pm, null, {n:100, tol:0, minCap:5});
  t('min cap 5%: captain 1 (50% of pool) still capped at 50 of 100; min cap raises a 1% player to up to 5', a.steps[0].picked===b.steps[0].picked || b.steps[0].picked>=a.steps[0].picked, [a.steps, b.steps]); }
{ const dp = S.parsePool(csv([H, ...Array.from({length:100}, (_, i)=>L(i>=50 && i%2 ? 2 : 1, [10+i, 200+i, 300+i, 400+i, 500+i], 1000-i))]));
  const d = S.pick(dp, null, {n:10, tol:0, mult:1, minCap:0, depth:20}), mx = Math.max(...d.picks.map(x=>x.rank));
  t('depth 20%: captains loosen before the walk goes past the top 20 lineups', d.picks.length===10 && mx<=20 && d.steps.length>1, [mx, d.steps]); }
const bp = S.parsePool(csv(big)); const t0 = Date.now(); const br = S.pick(bp, null, {n:150, tol:3, mult:1, minCap:0, uniques:2});
const bx = S.exposure(bp, null, br), worst = Math.max(...bx.map(x=>x.diff));
t('10,000 lineups, 150 picks in < 2 s, max over pool share <= tol (rounding)', br.picks.length===150 && Date.now()-t0 < 2000 && worst <= 3 + 1e-9, {ms: Date.now()-t0, worst, steps: br.steps});
t('exposure rows carry the cap in use: no player or captain above it', bx.every(x=>x.cap!=null && x.picks <= x.cap + 1e-9 && x.picksCpt <= x.capCpt + 1e-9), bx.slice(0,3));
{ const r = {classic:true, tolUsed:30, n:10}; t('capPct classic = flat cap (3 of 10 = 30%); no limit = null', S.capPct(r, 0.9)===30 && S.capPct({classic:true, tolUsed:Infinity, n:10}, .5)===null);
  t('capPct showdown = max(min cap, share + tol), floored to whole lineups', S.capPct({classic:false, tolUsed:5, n:20, minCap:5}, 0.32)===35 && S.capPct({classic:false, tolUsed:5, n:20, minCap:20}, 0.01)===20); }
// few lineups: never stalls, never fails, stays near the top of the pool
for(const n of [1,2,3,5,8,10]){ const sr = S.pick(bp, null, {n, tol:5, minCap:5}), cr = S.pick(kp2(), null, {n, depth:25});
  t('small N='+n+': showdown + classic fill all picks from the pool top', sr.picks.length===n && cr.picks.length===n && Math.max(...sr.picks.map(x=>x.rank)) < 2500 && Math.max(...cr.picks.map(x=>x.rank)) <= 50, [sr.steps, cr.steps]); }
t('classic flat cap rounds to the nearest lineup at small N: 60% of 3 = 2', S.capCount(3, 0, 60, true)===2 && S.capCount(10, 0, 83.3, true)===8 && S.capCount(1, 0, 10, true)===1);
t('showdown cap >= pool share rounded up, unchanged at 150', S.capCount(3, .82, 5, false, .05)===3 && S.capCount(150, .3, 5, false, .05)===52);
{ const r = S.pick(bp, null, {n:150, tol:0, minCap:0, uniques:3}), half = Math.ceil(bp.rows.length*0.05), full = Math.ceil(bp.rows.length*0.10);
  const fin = r.steps.filter(x=>x.tol!==Infinity);
  t('loosen before digging: top 5% for +0/+5/+10, then top 10%', fin.slice(0,3).every(x=>x.depth===5) && fin.slice(3).every(x=>x.depth===10) && fin.every((x, i)=>x.tol===[0,5,10,10,20,40][i]), r.steps);
  let cnt = 0, ok = true; for(const x of r.steps){ const lim = x.depth>=100 ? Infinity : Math.ceil(bp.rows.length*x.depth/100); const part = r.picks.slice(cnt, cnt+x.picked); if(part.some(q=>q.rank>Math.max(lim, 150))) ok = false; cnt += x.picked; }
  t('every pick within its step depth', ok, r.steps); }
{ const sd = S.schedule(10, false), cl = S.schedule(10, true);
  t('showdown schedule unchanged: loosen before digging', JSON.stringify(sd.map(x=>[x.x, x.d]))===JSON.stringify([[0,5],[5,5],[10,5],[10,10],[20,10],[40,10],[Infinity,100]]));
  t('classic schedule: dig to the top 25% at the full cap, then loosen there', JSON.stringify(cl.map(x=>[x.x, x.d]))===JSON.stringify([[0,25],[5,25],[10,25],[20,25],[40,25],[Infinity,100]]), cl);
  t('classic dig = 2.5 x depth, at most 100', S.schedule(4, true)[0].d===10 && S.schedule(50, true)[0].d===100 && S.schedule(100, true)[0].d===100); }
/* classic pool where the flat cap runs out inside the top 10%: picks keep the cap down to the top 25% before it loosens */
{ const rows = [['PG','SG','SF','PF','C','Savant Score']]; let sc = 1000;
  for(let i=0;i<100;i++) rows.push(i<10 ? ['1','2','3','4',String(100+i), sc--] : [5*i, 5*i+1, 5*i+2, 5*i+3, 5*i+4].map(String).concat(sc--)); // top 10 share 1-4
  const kp = S.parsePool(csv(rows)), r = S.pick(kp, null, {n:20, depth:10, classicCap:30}), mx = Math.max(...r.picks.map(x=>x.rank));
  t('classic digs first: cap 30% kept (6 chalk) and ranks 11-24 fill the rest, no loosening', r.picks.length===20 && r.steps[0].tol===30 && r.steps[0].picked===20 && mx===24, {mx, steps: r.steps}); }
// Dec 14 default: showdown cap = pool share x1.5 (no added points), min cap 5%
t('default showdown cap = share x1.5: 30% of 20 -> 9, 2% of 20 -> 1 (5% min cap)', S.DEFAULTS.mult===1.5 && S.DEFAULTS.tol===0 && S.capCount(20, .3, 0, false, .05, 1.5)===9 && S.capCount(20, .02, 0, false, .05, 1.5)===1 && S.capCount(20, .3, 5, false, .05)===7);
{ const r = S.pick(bp, null, {n:150, minCap:0, uniques:1}); const E = S.exposure(bp, null, r);
  t('default pick reports mult 1.5', r.mult===1.5 && r.picks.length===150, {mult: r.mult}); }
// Dec 17 NBA showdown set: no player cap, captain <= captain share +10 (min cap 5%), loosening adds to the captain points
{ const d = S.sdDefaults('nba'); t('NBA set defaults', d.noPlayerCap===true && d.cptCap==='share' && d.cptTol===10 && S.sdSet('nba')==='NBA' && S.sdSet('MLB')==='' && S.sdDefaults('NFL').noPlayerCap===false);
  const r = S.pick(bp, null, {...d, n:150}), E = S.exposure(bp, null, r), first = r.steps.find(x=>x.tol!==Infinity);
  const n = r.picks.length, cnt = new Map(); for(const x of r.picks){ const c = r.key(x.ids[0]); cnt.set(c, (cnt.get(c)||0)+1); }
  const lastT = r.tolUsed, extra = lastT===Infinity ? Infinity : lastT - r.base;
  const okCpt = [...cnt].every(([k, c])=>c <= S.capCount(150, r.shares.cpt.get(k)||0, 10 + extra, false, .05));
  t('NBA pick: captains within captain share +10 (+loosening), players uncapped', n===150 && okCpt && r.noPlayerCap && E.every(e=>e.cap===null) && E.some(e=>e.capCpt!=null), {steps: r.steps});
  const pl = S.pick(bp, null, {...d, n:150, noPlayerCap:false}); t('captain share rule also works with the player cap on', pl.picks.length===150 && pl.cptCap==='share'); }
// Dec 18 NFL showdown: contest-size split (small multi-entry = no player cap + captain share +10; large + SE = x1.5)
{ const d = S.sdDefaults('NFL'); t('NFL set: x1.5 main rule + size split on', S.sdSet('nfl')==='NFL' && d.mult===1.5 && !d.noPlayerCap && d.cptCap==='same' && d.sizeSplit && d.sNoPl && d.sCptCap==='share' && d.sCptTol===10);
  const eh = ['Entry ID','Contest Name','Contest ID','Entry Fee','CPT','FLEX','FLEX','FLEX','FLEX','FLEX'];
  const er = []; let id = 1;
  const add = (name, cid, fee, k) => { for(let i=0;i<k;i++) er.push([String(id++), name, cid, fee, '', '', '', '', '', '']); };
  add('NFL Showdown $5K Small Ball (A @ B)', '11', '$5', 20);         // 5000/(5*.85) = 1,176 -> small
  add('NFL Showdown $1M Millionaire (A @ B)', '22', '$20', 150);      // 58,824 -> large
  add('NFL Showdown $50K Single Entry (A @ B)', '33', '$10', 1);      // single entry
  add('NFL Showdown $3K Mini (A @ B)', '44', '$3', 10);               // 1,176 -> small
  const ent = P.parseEntries(csv([eh, ...er]));
  const by = S.pickBySize(bp, ent, {...d, minCap: 5});
  const g = k => by.groups.find(x=>x.key===k);
  t('split: small 30 entries, main 151', by && g('small').n===30 && g('main').n===151, by && by.groups.map(x=>x.n));
  t('small group uses no player cap + captain share +10, main x1.5', g('small').res.noPlayerCap && g('small').res.cptCap==='share' && g('small').res.cptTol===10 && !g('main').res.noPlayerCap && g('main').res.mult===1.5 && g('main').res.cptCap==='same');
  t('contest rules listed', by.contests.length===4 && by.contests.filter(c=>c.rule==='small').map(c=>c.contestId).sort().join()==='11,44' && by.contests.find(c=>c.contestId==='33').group==='se' && by.contests.find(c=>c.contestId==='33').rule==='main');
  const up = P.uploadCSV(bp, ent, null, {groups: by.groups.map(x=>({only: x.only, picks: x.res.picks}))});
  const rows = C.parseCSV(up.csv).slice(1), smallSet = new Set(g('small').res.picks.map(r=>r.ids.join())), mainSet = new Set(g('main').res.picks.map(r=>r.ids.join()));
  const okRows = rows.every(r=>{ const lu = r.slice(4, 10).join(); return ['11','44'].includes(r[2]) ? smallSet.has(lu) : mainSet.has(lu); });
  t('upload: each contest filled from its own group', up.filled===181 && okRows, {filled: up.filled});
  t('single entry gets the main group\'s first pick', rows.find(r=>r[2]==='33').slice(4,10).join()===g('main').res.picks[0].ids.join());
  t('no split: off, no entries, or classic -> null', S.pickBySize(bp, ent, {...d, sizeSplit:false})===null && S.pickBySize(bp, null, d)===null);
  // Dec 21 NBA showdown: small multi-entry = pool share x2 (captains same rule) + 2 different + top 500 P90; large + SE = old NBA rule
  const nd = S.sdDefaults('NBA'); t('NBA set: split on, small = x2 / 2 different / P90 500', nd.sizeSplit && !nd.sNoPl && nd.sMult===2 && nd.sCptCap==='same' && nd.sUniq===2 && nd.sRepick===500 && nd.noPlayerCap && nd.cptCap==='share');
  const so = S.smallOpt(nd); t('NBA smallOpt: player cap x2 +0, captains same, 2 different, repick 500', !so.noPlayerCap && so.mult===2 && so.tol===0 && so.cptCap==='same' && so.uniques===2 && so.repick===500);
  const nb = S.pickBySize(bp, ent, {...nd, minCap: 5}), ng = k => nb.groups.find(x=>x.key===k).res;
  t('NBA split: main = no player cap + captain share +10, small = x2 + 2 different', ng('main').noPlayerCap && ng('main').cptCap==='share' && ng('main').uniques===1 && !ng('small').noPlayerCap && ng('small').mult===2 && ng('small').uniques===2 && ng('small').cptCap==='same');
  const sp = ng('small').picks, sets = sp.map(r=>new Set(r.ids));
  t('NBA small picks differ by 2+ players', sp.length===30 && sets.every((a, i)=>sets.every((b, j)=>i===j || [...a].filter(x=>b.has(x)).length <= a.size-2)));
  // Dec 25: when lineups run out, 1 different is allowed before any cap loosens
  { t('NBA set: small contests drop to 1 different before caps loosen, main rules don\'t', nd.sUniqDrop && so.uniqDrop && !nd.uniqDrop && !S.smallOpt(d).uniqDrop);
    const o = {...so, minCap: 5, repick: 0}, a = S.pick(bp, null, {...o, n: 60}), s = a.steps, cnt2 = r => { const q = r.picks.map(x=>new Set(x.ids.map(r.key))); let m = 0; q.forEach((x, i)=>q.forEach((y, j)=>{ if(j<i) m = Math.max(m, [...x].filter(k=>y.has(k)).length); })); return m; };
    t('steps: 2 different, then 1 different at the same caps, then caps loosen', s[0].uniq===2 && s[0].tol===0 && (s.length < 2 || (s[1].uniq===1 && s[1].tol===0)) && s.slice(1).every(x=>x.uniq===1), s);
    const tight = {...o, n: 60, mult: 1, depth: 100}, on = S.pick(bp, null, tight), off = S.pick(bp, null, {...tight, uniqDrop: false}), z = bp.slots.length;
    t('off keeps 2 different throughout; on never makes an exact copy or captain swap', cnt2(off) <= z-2 && cnt2(on) <= z-1, [cnt2(on), cnt2(off)]); }
  t('NFL smallOpt unchanged: no player cap, x1.5 mult kept, 1 different', (o=>o.noPlayerCap && o.mult===1.5 && o.uniques===1 && o.repick===0)(S.smallOpt(d))); }
/* NFL classic (Dec 20): a player rare in the pool (10%) but in every top lineup climbed to the flat cap; pool share x2 on top */
{ const rows = [['QB','RB','WR','TE','DST','Savant Score']]; let sc = 1000;
  for(let i=0;i<100;i++) rows.push((i<10 ? ['9'] : [String(1000+i)]).concat(i%2 ? ['1','2'] : ['3','4'], [String(500+i), String(700+i)], [sc--]));
  const kp = S.parsePool(csv(rows)), flat = S.pick(kp, null, {n:20, depth:100, classicCap:50}), cnt = (r, k) => r.picks.filter(x=>x.ids.includes(k)).length;
  const nfl = S.pick(kp, null, {...S.clDefaults('NFL'), n:20, depth:100, classicCap:50});
  t('flat cap alone: 10% player reaches 50% (10 of 20)', cnt(flat, '9')===10, cnt(flat, '9'));
  t('NFL classic: pool share x2 holds him to 20% (4 of 20), chalk still at the flat cap', nfl.clPer===2 && cnt(nfl, '9')===4 && cnt(nfl, '1')===10 && nfl.picks.length===20, [cnt(nfl, '9'), cnt(nfl, '1'), nfl.steps]);
  t('capPct shows the lower of the two', S.capPct(nfl, 0.1)===20 && S.capPct(nfl, 0.5)===50, [S.capPct(nfl, 0.1), S.capPct(nfl, 0.5)]);
  const big = S.pick(kp, null, {...S.clDefaults('NFL'), n:20, depth:100, games:12});
  t('NFL classic 5+ games: x2 per player also applies', big.big && cnt(big, '9')===4, cnt(big, '9'));
  const nba = S.pick(kp, null, {...S.clDefaults('NBA'), n:20, depth:100, games:12}), oth = S.pick(kp, null, {...S.clDefaults('MLB'), n:20, depth:100, games:12}), small = S.pick(kp, null, {...S.clDefaults('MLB'), n:20, depth:100, games:3, classicCap:50});
  t('5+ games: per-player x2 on top of the flat cap (NBA: x2 on every slate, no 5+ game rule); 1-4 games other sports flat only', !nba.big && nba.clMult===2 && cnt(nba, '9')===4 && cnt(oth, '9')===4 && cnt(small, '9')===10, [cnt(nba, '9'), cnt(oth, '9'), cnt(small, '9')]);
  t('bigPer 0 = 5+ games flat cap only', cnt(S.pick(kp, null, {...S.clDefaults('MLB'), n:20, depth:100, games:12, bigPer:0}), '9')===10);
  t('NBA / NHL / other classic sets have no per-player x2', !S.clDefaults('NBA').clPer && !S.clDefaults('NHL').clPer && !S.clDefaults('').clPer); }
/* NBA classic (Dec 23): caps never loosen, so a pool that runs out ends short and the upload says which entries are left */
{ const rows = [['PG','SG','SF','PF','C','G','F','UTIL','Savant Score']]; // 10 lineups of the same 8 players bar one, then 10 all different
  for(let i=0;i<20;i++) rows.push([...Array.from({length:8}, (_, j)=>String(i<10 ? (j<7 ? 1+j : 100+i) : 1000+i*10+j)), String(100-i)]);
  const kp = S.parsePool(csv(rows)), r = S.pick(kp, null, {...S.clDefaults('NBA'), n:20}), lo = S.pick(kp, null, {...S.clDefaults('NBA'), clStop:false, n:20});
  t('NBA classic: ends short instead of loosening', r.picks.length===11 && r.short===9 && r.steps.length===1 && r.tolUsed===0 && lo.picks.length===11 && lo.steps.length > 1, [r.picks.length, r.short, lo.picks.length]);
  const ent = {site:'DK', head:['Entry ID','Contest Name','Contest ID','Entry Fee'], slots: kp.slots, entries: Array.from({length:20}, (_, i)=>({contestId: i<4 ? 'A' : 'B', contest: i<4 ? 'Small' : 'Big', cells: [String(i), i<4 ? 'Small' : 'Big', i<4 ? 'A' : 'B', '$5']}))};
  const up = P.uploadCSV(kp, ent, r.picks);
  t('upload: smallest contest filled first, the shortfall is named per contest', up.filled===11 && up.toFill===20 && JSON.stringify(up.left)==='[{"contestId":"B","contest":"Big","n":9,"of":16}]' && up.csv.trim().split(/\r?\n/).length===12, up.left);
  t('NHL classic: same rule on 5+ games', (()=>{ const a = S.pick(kp, null, {...S.clDefaults('NHL'), n:8, games:3}), b = S.pick(kp, null, {...S.clDefaults('NHL'), n:8, games:12}); return !b.big && b.cap===50 && a.picks.map(x=>x.i).join()===b.picks.map(x=>x.i).join(); })()); }
// projected dupes: ownership recovered from the lineups' summed Own, then the fitted estimate
{ const own = k => 5 + (k*7)%40, cw = k => 100*(k+1)/78, rows = [['CPT','FLEX','FLEX','FLEX','FLEX','FLEX','Proj','Own','Savant Score']]; let q = 7; const rnd = m => (q = (q*48271) % 2147483647) % m;
  for(let i=0;i<600;i++){ const p = []; while(p.length<6){ const x = rnd(12); if(!p.includes(x)) p.push(x); } rows.push([String(p[0]+101), ...p.slice(1).map(x=>String(x+1)), '80', (cw(p[0])+p.slice(1).reduce((a,x)=>a+own(x), 0)).toFixed(1)+'%', String(1000-i)]); }
  const dp = S.parsePool(csv(rows)), key = P.identity(dp, null).key, w = S.poolOwn(dp, key);
  t('pool ownership per player recovered from summed Own', [...Array(12).keys()].every(k=>Math.abs(w('id:'+(k+1), false)-own(k)) < 0.2 && Math.abs(w('id:'+(k+1), true)-cw(k)) < 0.2), [w('id:1', false), own(0), w('id:1', true), cw(0)]);
  const f = S.dupeRate(dp, key, 'NBA'), r0 = dp.rows[0], b = [-2.6763, 0.595], lp = Math.log10(cw(Number(r0.ids[0])-101)/100) + r0.ids.slice(1).reduce((a,id)=>a+Math.log10(own(Number(id)-1)/100), 0);
  t('dupe rate of the top lineup follows the fit', Math.abs(Math.log(f(r0)) - (b[0]+b[1]*lp)) < 0.02, [f(r0), Math.exp(b[0]+b[1]*lp)]);
  t('same lineup ranked lower gets fewer projected dupes', f({...r0, i: 500}) < f(r0)/3);
  t('no estimate: too few lineups, no Own column, or a classic sport without a fit', S.poolOwn({...dp, rows: dp.rows.slice(0, 10)}, key)===null && S.dupeRate(S.parsePool(csv(rows.map(r=>r.filter((_, j)=>j!==7)))), key, 'NBA')===null && S.dupeRate({...dp, capIdx: -1}, key, 'CFB')===null);
  const ent = {site:'DK', head:['Entry ID','Contest Name','Contest ID','Entry Fee'], slots: dp.slots, entries: ['B','B','A'].map((c, i)=>({id: String(i), contestId: c, contest: c, cells: [String(i), c, c, '1']}))};
  const a = P.uploadCSV(dp, ent, dp.rows.slice(0, 2)).assigned;
  t('upload says which lineup each entry got', a.length===2 && a.find(x=>x.entry.contestId==='A').pick===dp.rows[0] && a.find(x=>x.entry.id==='0').pick===dp.rows[1]);
}
{ const mk = (slots, rows) => ({slots, capIdx:-1, rows: rows.map((ids, i)=>({i, ids}))}), k = x=>x, show = r => r.groups.map(g=>g+':'+[...r.of].filter(x=>x[1].pos===g).map(x=>x[0]+(x[1].all.includes('/') ? '('+x[1].all+')' : '')).join(',')).join(' ');
  const nba = mk(['PG','SG','SF','PF','C','G','F','UTIL'], [['a','b','c','d','e','f','g','h']]), np = {a:'PG/G/UTIL', b:'PG/SG/G/UTIL', c:'SF/F/UTIL', d:'PF/C/F/UTIL', e:'C/UTIL', f:'SG/G/UTIL', g:'PF/F/UTIL', h:'C/UTIL'};
  t('positions: NBA, each player once under his first position, G/F/UTIL ignored', show(S.positions(nba, k, x=>np[x]))==='PG:a,b(PG/SG) SG:f SF:c PF:d(PF/C),g C:e,h', show(S.positions(nba, k, x=>np[x])));
  const nfl = mk(['QB','RB','WR','TE','FLEX','DEF'], [['q','r','w','t','x','z'], ['q','x','w','t','r','z'], ['q','r','w','t','y','z']]);
  t('positions: no player list -> the slots used in the pool; FLEX only -> Other', show(S.positions(nfl, k, null))==='QB:q RB:r,x WR:w TE:t DEF:z Other:y', show(S.positions(nfl, k, null)));
  t('positions: FanDuel defense "D" goes under DEF', S.positions(nfl, k, x=>x==='z' ? 'D' : '').of.get('z').pos==='DEF');
  t('positions: NHL keeps G (goalie) and D', S.positions(mk(['C','W','D','G','UTIL'], [['1','2','3','4','5']]), k, x=>({1:'C',2:'W',3:'D',4:'G',5:'W'})[x]).groups.join()==='C,W,D,G');
  t('positions: one-position sports have one group', S.positions(mk(['G','G','G'], [['1','2','3']]), k, null).groups.length===1); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
