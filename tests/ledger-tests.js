// Contest ledger slate naming checks.   node tests/ledger-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
const L = require('../js/ledger.js');
const fd = games => ['entry_id,contest_id,contest_name,entry_fee,MVP - 1.5X Points,AnyFLEX,"","Instructions"',
  '"3776014644","137235-281776589","$1.5K Sun NFL Squib (Single Entry)","1","","","","1) Edit"',
  '"3776014683","137235-281776595","$60K Sun NFL Rush","3","","","","Player ID + Player Name","Id","Position","Salary","Game","Team"',
  ...games.map((g,i)=>`"","","","","","","","${i}","137235-${i}","QB","9000","${g}","${g.split('@')[0]}"`)].join('\n');
const name = 'FanDuel-NFL-2026-11-29-137235-entries-upload-template.csv';
let m = L.slateMeta({site:'FD', sport:'NFL', entText: fd(['LV@CLE','LV@CLE']), entName: name});
t('FD single game named by its game', m.label==='LV@CLE' && m.games.join()==='LV@CLE' && m.date==='2026-11-29', m);
m = L.slateMeta({site:'FD', sport:'NFL', entText: fd(['LV@CLE','NYJ@MIA','KC@DEN','SF@SEA']), entName: name});
t('FD classic lists games without times', m.label==='4 games: LV@CLE, NYJ@MIA, KC@DEN +1' && m.games.length===4, m);
store.slates = JSON.stringify({'FD|137235':{games:[{label:'NYJ@MIA', ms:Date.parse('2026-11-29T18:00:00Z')}, {label:'LV@CLE', ms:Date.parse('2026-11-29T21:25:00Z')}]}});
m = L.slateMeta({site:'FD', sport:'NFL', entText: fd(['LV@CLE','NYJ@MIA']), entName: name});
t('FD start time from Slate Locks', m.label==='2 games from 1:00 PM' && m.date==='2026-11-29', m);
m = L.slateMeta({site:'FD', sport:'NFL', entText: fd([]), entName: name});
t('FD with no player list keeps the slate id', m.label==='FD slate 137235', m);
{ const c = o=>({id:'1', entries:['1'], ...o}), mt = {'BAL@CIN':'2026-12-31'};
  const S = {slates:{dk:{date:'2026-12-28', site:'DK', sport:'NFL', games:['NYG@DET','BAL@CIN'], later:mt, contests:{1:c()}}, fd:{date:'2026-12-28', site:'FD', sport:'NFL', games:['NYG@DET','BAL@CIN'], contests:{1:c()}},
    done:{date:'2026-12-28', site:'DK', sport:'NBA', games:['A@B'], later:{}, contests:{1:c()}}}, deleted:{}, files:{}};
  const ks = a => a.map(x=>x.key).sort().join(), un = L.unfinished(S, '2026-12-29');
  t('Mon + Thu slates are listed as unfinished, not due', ks(un)==='dk,fd' && un.every(x=>x.end==='2026-12-31') && ks(L.dueList(S, '2026-12-29').filter(x=>x.open.length))==='done', un);
  t('and are due the day after the last game', !L.unfinished(S, '2027-01-01').length && ks(L.dueList(S, '2027-01-01').filter(x=>x.open.length))==='dk,done,fd'); }
t('one game is showdown even if saved as classic', L.formatOf({format:'classic', games:['DEN@PHI']})==='showdown' && L.askSets({format:'classic', games:['DEN@PHI']}).join()==='ss_cov,ss_w1c,ss_w1m,ss_w1s');
t('several games are classic', L.formatOf({games:['A@B','C@D']})==='classic' && L.formatOf({format:'showdown', games:['A@B','C@D']})==='classic');
t('no games: saved format, else showdown', L.formatOf({format:'classic'})==='classic' && L.formatOf({})==='showdown');
t('Weighted Top 1% sets asked on every slate', L.askSets({games:['A@B'], date:'2026-12-04'}).join()==='ss_cov,ss_w1c,ss_w1m,ss_w1s' && L.askSets({games:['A@B','C@D'], date:'2026-12-05'}).includes('ss_w1m') && L.askSets({games:['A@B'], date:'2026-11-20'}).includes('ss_w1s'));
t('Coverage + rec dupes no longer asked on showdown, still a known set', !L.askSets({games:['A@B']}).includes('ss_rec') && L.SETS.some(([k])=>k==='ss_rec') && L.CORE_SETS.includes('ss_rec'));
const wk = {'top_1_weighted_-_moderate.csv':'ss_w1m', 'Top 1% Weighted Concentrated.csv':'ss_w1c', 'top_1_weighted_spread.csv':'ss_w1s',
  'top_0.1_weighted_-_concentrated.csv':null, 'Top 0.1% Weighted Moderate.csv':null,
  'regular_top_1_coverage.csv':'ss_cov', 'top_1_diversified_-_low_penalty.csv':'ss_low', 'top_1_weighted.csv':null};
t('Weighted file names', Object.entries(wk).every(([n,k])=>L.setKind(n)===k), Object.fromEntries(Object.keys(wk).map(n=>[n, L.setKind(n)])));
const fdSet = ['entry_id,contest_id,contest_name,entry_fee,MVP - 1.5X Points,AnyFLEX', '3776014644,137235-281776589,$1.5K Squib,1,137235-54879,137235-174486', '3776014645,137235-281776589,$1.5K Squib,1,,'].join('\n');
t('FanDuel set file: filled entry IDs only', [...(L.setEntryIds(fdSet)||[])].join()==='3776014644');
const dkSet = ['Entry ID,Contest Name,Contest ID,Entry Fee,CPT,FLEX', '111,NBA,198130094,$5,12345678,22345678', '112,NBA,198130094,$5,,'].join('\n');
t('DraftKings set file: filled entry IDs only', [...(L.setEntryIds(dkSet)||[])].join()==='111');
t('set file contest IDs', L.setContestIds(dkSet).get('112')==='198130094' && L.setContestIds(fdSet).get('3776014644')==='137235-281776589');

const fv = o => ({sport:'', site:'', fmt:'', ...o}), nba = {sport:'NBA', site:'FD', games:['A@B','C@D']};
t('sport filter combines with site and type', L.passes(nba, fv({})) && L.passes(nba, fv({sport:'NBA', site:'FD', fmt:'classic'})) && !L.passes(nba, fv({sport:'NHL'})) && !L.passes(nba, fv({sport:'NBA', site:'DK'})) && !L.passes(nba, fv({sport:'NBA', fmt:'showdown'})) && L.passes({sport:''}, fv({sport:'OTHER'})));
t('sport buttons: main sports first, no sport last, picked one kept', L.sportsIn([{sport:'NHL'},{sport:''},{sport:'F1'},{sport:'NBA'},{sport:'NBA'}], 'NFL').join()==='NFL,NBA,NHL,F1,OTHER' && L.sportsIn([nba]).join()==='NBA');

// Savant pools: one per slate; classic slates with staggered locks want the end-of-slate pool
const dkE = games => ['Entry ID,Contest Name,Contest ID,Entry Fee,PG,SG,,Instructions', ',,,,,,,Position,Name + ID,Name,ID,Roster Position,Salary,Game Info,TeamAbbrev',
  ...games.map((g,i)=>`,,,,,,,PG,P (${i}),P,${i},PG,5000,${g} ET,X`)].join('\n');
t('lock times from DK entries', L.lockTimes(dkE(['AA@BB 12/18/2026 07:00PM','CC@DD 12/18/2026 10:00PM']))===2 && L.lockTimes(dkE(['AA@BB 12/18/2026 07:00PM','CC@DD 12/18/2026 07:00PM']))===1);
t('min salary 0 pool no longer wanted', !L.needsZeroPool({games:['A@B']}) && !L.needsZeroPool({games:['A@B','C@D']}));
const svR = o => Object.assign({date:'2026-12-18', games:['A@B','C@D'], files:{entries:{}}}, o);
t('end-of-slate pool: staggered classic yes, same-lock classic + showdown no', L.svEndWanted(svR({locks:2})) && L.svEndWanted(svR({})) && !L.svEndWanted(svR({locks:1})) && !L.svEndWanted(svR({games:['A@B']})));
t('end-of-slate pool: pre-slate pool still wanted, end pool done, older slates not asked', L.svEndWanted(svR({locks:2, svPre:true, files:{entries:{}, sv_pool:{}}})) && !L.svEndWanted(svR({locks:2, files:{entries:{}, sv_pool:{}}})) && !L.svEndWanted(svR({date:'2026-12-10'})));

// slates over several days (Monday + Thursday NFL) wait for their last game
{ const mt = dkE(['SF@IND 12/21/2026 08:15PM','DAL@WAS 12/24/2026 08:15PM']), G = ['SF@IND','DAL@WAS'];
  const M = L.slateMeta({site:'DK', sport:'NFL', entText: mt, entName:'x.csv'});
  t('later games kept with their day', M.date==='2026-12-21' && JSON.stringify(M.later)==='{"DAL@WAS":"2026-12-24"}', M);
  t('one-day slate has no later games', JSON.stringify(L.slateMeta({site:'DK', sport:'NFL', entText: dkE(['A1@B1 12/21/2026 07:00PM','C1@D1 12/21/2026 10:00PM'])}).later)==='{}');
  t('file exported mid-slate still counts from the slate day', JSON.stringify(L.laterGames(dkE(['DAL@WAS 12/24/2026 08:15PM']), 'x.csv', G, '2026-12-21'))==='{"DAL@WAS":"2026-12-24"}');
  const rec = (site, o) => ({site, sport:'NFL', date:'2026-12-21', games:G, contests:{'10':{id:'10', entries:['e'], result:null, skip:0}}, ...o});
  const slates = {dk: rec('DK', {later:M.later}), fd: rec('FD'), nba: rec('DK', {sport:'NBA', games:['X@Y','Z@W'], later:{}})}, due = d => L.dueList({slates}, d).map(x=>x.key).sort().join();
  t('hidden until the last game day is over, FD takes the days from the DK slate', due('2026-12-22')==='nba' && due('2026-12-24')==='nba', due('2026-12-22'));
  t('asked for the day after the last game', due('2026-12-25')==='dk,fd,nba', due('2026-12-25'));
  const mg = L.mergeRec({...slates.dk, updatedAt:1}, {...slates.dk, later:undefined, updatedAt:2});
  t('merge keeps later games', mg.later && mg.later['DAL@WAS']==='2026-12-24');
  store.slates = JSON.stringify({'FD|138000':{games:[{label:'SF@IND', ms:Date.parse('2026-12-22T01:15:00Z')}, {label:'DAL@WAS', ms:Date.parse('2026-12-25T01:15:00Z')}]}});
  t('FD days from Slate Locks', JSON.stringify(L.laterGames('', 'FanDuel-NFL-2026-12-21-138000-entries-upload-template.csv', G))==='{"DAL@WAS":"2026-12-24"}');
}

// extra contests from the saved DK lobby
const grp = {c:{
  '1':['Milly', 20, 400000, 0, 150, 1e6, 1], '2':['Big GPP', 20, 120000, 0, 150, 2e5, 1], '3':['$5 GPP', 5, 40000, 0, 150, 1e5, 1],
  '4':['$3 small', 3, 1200, 0, 20, 3000, 1], '5':['$5 small', 5, 800, 0, 20, 3000, 1], '6':['$100 small', 100, 300, 0, 3, 2e4, 1],
  '7':['$4 SE', 4, 2000, 0, 1, 6000, 1], '8':['$25 SE', 25, 500, 0, 1, 1e4, 1], '9':['not guaranteed', 5, 900, 0, 20, 3000, 0], '10':['mine', 5, 4000, 0, 20, 1e4, 1]}};
let px = L.pickExtras(grp, ['10'], ['$5','$5','$3']);
t('extras: every guaranteed $3-$100 contest with $5K+ prizes, biggest prize first', px.map(c=>c.id).join()==='1,2,3,6,8,7', px.map(c=>c.id));
t('extras: skip yours, non-guaranteed, over $100 fee... and under $5K prizes', !px.some(c=>['10','9','4','5'].includes(c.id)));
t('extras: no lobby group gives none', L.pickExtras(null, [], []).length===0);
t('extras: n caps the count', L.pickExtras(grp, ['10'], ['$5'], 2).length===2);
t('extras: over $100 entry fee left out', L.pickExtras({c:{'1':['Big', 150, 500, 0, 3, 1e5, 1]}}, [], []).length===0);
// cash-style contests and fees under $3 are never extras (person, 2026-12-08)
{ const g2 = {c:{...grp.c, '11':['NFL Showdown $4K Super Booster [Top 40 Win $100] (DAL @ SEA)', 4, 1189, 0, 20, 4000, 1],
    '12':['NBA $5 Double Up', 5, 900, 0, 20, 4000, 1], '13':['NBA $3 50/50', 3, 900, 0, 1, 2500, 1], '14':['NBA $5 3x Multiplier', 5, 600, 0, 20, 2500, 1],
    '15':['NBA $0.25 Quarter Jukebox', 0.25, 50000, 0, 150, 1e4, 1], '16':['NBA $1 Dime', 1, 900, 0, 20, 800, 1]}};
  const ids = L.pickExtras(g2, ['10'], ['$5'], 20).map(c=>c.id);
  t('extras: no Boosters, double ups, 50/50s, multipliers', !ids.some(id=>['11','12','13','14'].includes(id)), ids);
  t('extras: no entry fee under $3', !ids.some(id=>['15','16'].includes(id)) && ids.includes('7'), ids);
  t('cash names', L.isCash('NFL $4K Super Booster') && L.isCash('$10 Double-Up') && L.isCash('NBA 5x Booster') && !L.isCash('NBA $50K Shot [20 Entry Max]') && !L.isCash('NFL $150K Milly Maker'));
  const recs = {a:{key:'a', site:'DK', date:'2026-12-07', extrasAt: 5, updatedAt: 1, contests:{
      '10':{id:'10', name:'NBA $3 50/50', fee:'$3', entries:['e1']},
      '11':{id:'11', name:'Super Booster', fee:'$4', entries:[], extra:{size:1189}, result:{hash:'h'}},
      '15':{id:'15', name:'Quarter', fee:'$0.25', entries:[], extra:{size:50000}},
      '3':{id:'3', name:'$5 GPP', fee:'$5', entries:[], extra:{size:40000}}}},
    old:{key:'old', site:'DK', date:'2026-11-01', extrasAt: 5, updatedAt: 1, contests:{'15':{id:'15', name:'Quarter', fee:'$0.25', entries:[], extra:{}}}}};
  localStorage.setItem('ledger', JSON.stringify({slates: recs, deleted:{}, files:{}}));
  const n = L.pruneExtras('2026-12-08'), after = L.load().slates;
  t('prune: drops cash-style and cheap extras, keeps yours and good extras', n===3 && Object.keys(after.a.contests).sort().join()==='10,3', after.a.contests);
  t('prune: recent slate picks replacements, old one does not', !after.a.extrasAt && after.old.extrasAt===5, [after.a.extrasAt, after.old.extrasAt]);
}
{ const today = '2026-12-07', rec = {site:'DK', date:'2026-12-06', contests:{
    '10':{id:'10', entries:['e1'], result:{hash:'x'}, skip:0}, '3':{id:'3', name:'$5 GPP', entries:[], result:null, skip:0, extra:{size:40000}}}};
  let d = L.dueList({slates:{k:rec}}, today);
  t('extras keep the slate due while DK has the standings', d.length===1 && d[0].open.length===1 && d[0].open[0].id==='3' && !d[0].noContests, d);
  d = L.dueList({slates:{k:{...rec, date:'2026-11-25'}}}, today);
  t('extras stop being asked for after the DK window', d.length===0 || !d[0].open.some(c=>c.extra), d);
}
{ const today = '2026-12-12', sd = {site:'DK', date:'2026-12-10', games:['MIN@NE'], contests:{'10':{id:'10', entries:['e1'], result:{hash:'x'}, skip:0}}};
  localStorage.removeItem('simSavantPaused');
  t('Sim Savant paused by default', L.ssPaused()===true);
  let d = L.dueList({slates:{k:sd}}, today);
  t('paused: Picker ledger asks for no Sim Savant sets', d.length===0, d);
  d = L.sbDueList({slates:{k:sd}}, today);
  t('SaberSim tab asks for entries + the three SaberSim files', d.length===1 && d[0].missing.join()==='entries,sb_pool,sb_proj,sb_played' && !d[0].open.length, d);
  d = L.sbDueList({slates:{k:{...sd, files:{entries:{}, sb_pool:{}, sb_proj:{}, sb_played:{}}}}}, today);
  t('SaberSim: all five kept = done', d.length===0, d);
  d = L.sbDueList({slates:{k:{...sd, files:{entries:{}, sb_pool:{}, sb_proj:{}, sb_played:{}}, contests:{...sd.contests, '11':{id:'11', entries:['e2'], result:null, skip:0}}}}}, today);
  t('SaberSim: missing standings keep it due', d.length===1 && d[0].open.length===1 && !d[0].missing.length, d);
  d = L.sbDueList({slates:{k:{...sd, sbSkip: 1}}}, today);
  t('SaberSim: skipped files stop the ask', d.length===0, d);
  d = L.sbDueList({slates:{k:{...sd, games:['A@B','C@D']}}}, today);
  t('SaberSim: classic slates not asked', d.length===0, d);
  localStorage.setItem('simSavantPaused', 'false');
  d = L.dueList({slates:{k:sd}}, today);
  t('on: Sim Savant sets asked again', d.length===1 && d[0].setsMissing.length>0, d);
  t('SaberSim lineups kind', L.SB_KINDS.join()==='sb_pool,sb_proj,sb_played');
  const played = 'Entry ID,Contest Name,Contest ID,Entry Fee,CPT,FLEX,FLEX,FLEX,FLEX,FLEX\n4900000001,$5 GPP,187000001,$5,Justin Jefferson (40000001),A (40000002),B (40000003),C (40000004),D (40000005),E (40000006)';
  const initial = 'Entry ID,Contest Name,Contest ID,Entry Fee,CPT,FLEX,FLEX,FLEX,FLEX,FLEX,,Instructions,Position,Name + ID,Name,ID\n4900000001,$5 GPP,187000001,$5,,,,,,,,1. Edit,CPT,Justin Jefferson (40000001),Justin Jefferson,40000001';
  t('filled entries file = played lineups, empty = initial', !!L.setEntryIds(played) && !L.setEntryIds(initial));
  localStorage.removeItem('simSavantPaused');
}
{ const head = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,,Proj Score,Ownership,Salary,Sim Optimals,Geomean,Saber Score\n', row = '1,2,3,4,5,6,,90,100,50000,1,2,3\n';
  t('SaberSim row count (blank lines skipped)', L.sbRowCount(head+row.repeat(33)+'\n,,,\n')===33);
  t('a few hundred lineups = played, 5,000 = pool', L.sbRowCount(head+row.repeat(33)) <= L.SB_PLAYED_MAX && L.sbRowCount(head+row.repeat(5000)) > L.SB_PLAYED_MAX); }

// slates picked under the old 5-per-slate rule get the rest once (keeping what they have)
{ store.ledger = JSON.stringify({slates:{s:{key:'s', site:'DK', date:'2026-12-11', extrasAt: 5, updatedAt: 1, contests:{
    '10':{id:'10', name:'mine', fee:'$5', entries:['e1']}, '3':{id:'3', name:'$5 GPP', fee:'$5', entries:[], extra:{size:40000}, result:{hash:'h'}}}}}, deleted:{}, files:{}});
  global.fetch = async url => ({ok:true, json: async ()=>(/2026-12-11/.test(url) ? {dg:{'1': grp}} : {dg:{}})});
  L.addExtras('2026-12-12').then(n=>{ const r = L.load().slates.s;
    t('re-pick adds the missing ones and keeps the old', n===5 && r.extrasV===2 && r.contests['3'].result && Object.keys(r.contests).sort().join()==='1,10,2,3,6,7,8', Object.keys(r.contests));
    return L.addExtras('2026-12-12'); }).then(n=>{ t('re-pick runs once', n===0, n); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0); });
}
