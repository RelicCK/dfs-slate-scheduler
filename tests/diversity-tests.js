// Balanced vs Maximum diversity checks.   node tests/diversity-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
global.DupeCore = require('../js/dupe-core.js');
const L = require('../js/ledger.js'), D = require('../js/diversity.js');
const at = d => Date.parse(d+'T20:00:00Z'), R = (date, site, g, saved, o={}) => ({date, site, sport:'NBA', label:g, games:[g], files:{entries:{hash:'e'}, sv_pool:{hash:'p', at: at(saved)}}, contests:{1:{result:{hash:'r'}}}, ...o});
const S = {a: R('2026-12-01','DK','SAS@GSW','2026-12-14'), b: R('2026-12-01','FD','SA@GS','2026-12-17'), c: R('2026-12-02','DK','DEN@PHX','2026-12-14'), d: R('2026-12-02','FD','DEN@PHO','2026-12-14'), e: R('2026-12-03','DK','MIN@LAC','2026-12-17'),
  f: R('2026-12-20','DK','IND@LAC','2026-12-20'), new: R('2026-12-29','DK','CHI@ATL','2026-12-29'), nfl: R('2026-12-01','DK','LV@CLE','2026-12-14',{sport:'NFL'}), cl: R('2026-12-01','DK','x','2026-12-14',{games:['A@B','C@D']}), nores: R('2026-12-01','DK','A@B','2026-12-14',{contests:{1:{}}})};
const Q = D.queue(S), g = n => Q.filter(x=>x.group===n).map(x=>x.key).join();
t('only past NBA showdowns with a pool, entries and standings', Q.map(x=>x.key).sort().join()==='a,b,c,d,e,f', Q.map(x=>x.key));
t('one site per game first, sites in turn, newest first', g(1)==='e,d,a' && g(2)==='c,b' && g(3)==='f', [g(1), g(2), g(3)]);
t('done and skipped are marked', D.queue({a:{...S.a, files:{...S.a.files, sv_bal:{hash:'b'}}, balSkip:1}}).every(x=>x.done && x.skip));
const pool = (n, f=0) => 'CPT,UTIL,UTIL,Proj,Own\n'+Array.from({length:n}, (_, i)=>`${i},${i+1},${i+2},${(50+i+f).toFixed(1)},1`).join('\n');
const A = L.poolLineups(pool(100)), B = L.poolLineups(pool(100).split('\n').map((l, i)=>{ const c = l.split(','); return i ? [c[0], c[2], c[1], ...c.slice(3)].join() : l; }).join('\n'));
t('same lineups in another order, same projections', D.sameProj(A, B).same===true && D.sameProj(A, B).shared===100);
t('moved projections are caught', D.sameProj(A, L.poolLineups(pool(100, 1.5))).same===false);
t('too few shared lineups = unknown', D.sameProj(A, L.poolLineups(pool(10))).same===null);
const o = (roi, curRoi, beat, worse, trimDiff, usd) => ({roi, curRoi, beat, worse, trimDiff, diff: trimDiff, luck:{usd}}), RR = (x, y, n=40) => ({fair:n, all:n, rows:[{current:true, fair:{e:x, m:x}, rev:{e:y, m:y}}]});
const good = o(.2, 0, 25, 15, 50, .9), bad = o(0, .2, 15, 25, -50, .1);
t('verdict: Balanced, Maximum, too early, neither', D.verdict(RR(good, bad)).k==='bal' && D.verdict(RR(bad, good)).k==='max' && D.verdict(RR(good, bad, 12)).k==='early' && D.verdict(RR({...good, trimDiff:-1}, bad)).k==='tie' && D.verdict(RR({...good, luck:{usd:.6}}, bad)).k==='tie');
(async()=>{ // a past slate's own pool is never replaced by one used on the Savant Score page later
  global.PickerCore = require('../js/picker-core.js'); global.SsScoreCore = require('../js/ss-score-core.js');
  store.ledger = JSON.stringify({slates:{a:S.a}, files:{}, deleted:{}});
  const F = new File([pool(50).replace('Own','IterScore')], 'nba-dk-x.csv'), r = await L.placeSavant('a', F, {latest:true});
  t('past slate keeps its first pool', r.kept===true && JSON.parse(store.ledger).slates.a.files.sv_pool.hash==='p', r);
  store.ledger = JSON.stringify({slates:{new:S.new}, files:{}, deleted:{}});
  let err = ''; try{ await L.placeBalanced('new', F); }catch(e){ err = e.message; } t('no Balanced pool on a slate already built with it', /isn't one of/.test(err), err);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
