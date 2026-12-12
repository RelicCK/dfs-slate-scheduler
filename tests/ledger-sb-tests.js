// A SaberSim file with no saved slate starts one you didn't play.   node tests/ledger-sb-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
global.DupeCore = require('../js/dupe-core.js'); global.SaberSimCore = require('../js/sabersim-core.js'); global.PickerCore = require('../js/picker-core.js');
const L = require('../js/ledger.js');
let n = L.nameSlate('lineups_dk_nfl_showdown_12-6-2026_100pm.csv');
t('pool file name: site, sport, one-digit day, 1:00 PM', n.site==='DK' && n.sport==='NFL' && n.date==='2026-12-06' && n.time==='13:00' && !n.label, n);
n = L.nameSlate('NFL_2026-12-10-815pm_DK_SHOWDOWN_MIN--NE.csv');
t('projections name: game away@home, 8:15 PM', n.label==='MIN@NE' && n.time==='20:15' && n.date==='2026-12-10' && n.site==='DK', n);
n = L.nameSlate('NBA_2026-12-11-800pm_DK_SHOWDOWN_SAS-vs-BOS (1).csv');
t('projections name with -vs-', n.label==='SAS@BOS' && n.sport==='NBA', n);
n = L.nameSlate('lineups_fd_nfl_single_game_12-10-2026_815pm.csv');
t('FanDuel pool name', n.site==='FD' && n.date==='2026-12-10', n);
t('nameDate one-digit month/day', L.nameDate('x_1-5-2027_7pm.csv')==='2027-01-05');
(async ()=>{
  store.ledger = JSON.stringify({slates:{}, deleted:{}, files:{}});
  const ids = new Set(Array.from({length: 30}, (_, i)=>String(4511000+i)));
  const lobby = {dg:{'140001': {sport:'NFL', type:'Showdown Captain Mode', start: Date.parse('2026-12-06T18:00:00Z'), c:{'900':['NFL Showdown $20K', 5, 4000, 0, 150, 20000, 1], '901':['NFL Showdown Double Up', 5, 100, 0, 1, 450, 1]}},
    '140002': {sport:'NFL', type:'Showdown Captain Mode', start: Date.parse('2026-12-06T21:25:00Z'), c:{}}}};
  global.fetch = async url => /contest-data\/dk\/2026-12-06/.test(url) ? {ok:true, json: async ()=>lobby}
    : /draftgroups\/140001\/draftables/.test(url) ? {ok:true, json: async ()=>({draftables:[...ids].map(draftableId=>({draftableId: +draftableId})), competitions:[{awayTeam:{abbreviation:'TB'}, homeTeam:{abbreviation:'NO'}}]})}
    : /draftgroups\/140002/.test(url) ? {ok:true, json: async ()=>({draftables:[{draftableId: 1}], competitions:[]})} : {ok:false, status:404, json: async ()=>({})};
  const key = await L.startSbSlate({name:'lineups_dk_nfl_showdown_12-6-2026_100pm.csv'}, 'CPT,FLEX\n', ids, false);
  const r = L.load().slates[key];
  t('pool starts a not-played DK slate named from DK draftables, linked to its draft group', key==='2026-12-06|DK|NFL|TB@NO' && r.sbOnly && r.dg==='140001' && r.format==='showdown', [key, r]);
  const added = await L.addExtras('2026-12-12'); const r2 = L.load().slates[key];
  t('its DK lobby contests are listed (GPPs only)', added===1 && r2.contests['900'] && r2.contests['900'].extra && !r2.contests['901'], Object.keys(r2.contests));
  const due = L.sbDueList(L.load(), '2026-12-12').find(x=>x.key===key);
  t('due: waiting for standings and projections', due && due.open.length===1 && due.missing.join()==='sb_proj,sb_pool', due && {open: due.open.length, missing: due.missing});
  // DK API down: placeholder name from the sport and time
  global.fetch = async () => ({ok:false, status:500, json: async ()=>({})});
  const k2 = await L.startSbSlate({name:'lineups_dk_nba_showdown_12-9-2026_730pm.csv'}, 'CPT,FLEX\n', new Set(['1','2','3','4','5','6']), false);
  t('without DK: named by sport and start time, relabeled later from projections', k2==='2026-12-09|DK|NBA|NBA 7:30 PM' && L.load().slates[k2].sbAutoLabel, k2);
  const k3 = await L.startSbSlate({name:'lineups_dk_nba_showdown_12-9-2026_730pm.csv'}, 'CPT,FLEX\n', new Set(['7','8','9','10','11','12']), false);
  t('a second unnamed slate at the same time gets its own slate', k3==='2026-12-09|DK|NBA|NBA 7:30 PM #2', k3);
  t('no date in the name: nothing started', await L.startSbSlate({name:'pool.csv'}, '', ids, false)===null);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
