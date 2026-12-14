// Start-from-Sim-Savant checks: node tests/ss-start-tests.js
const S = require('../js/ss-start.js');
let pass = 0, fail = 0;
const t = (name, cond, extra) => { if(cond){ pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra!==undefined ? JSON.stringify(extra) : ''); } };
(async ()=>{
  const ids = Array.from({length:12}, (_,i)=>45240040+i);
  const pool = 'CPT,FLEX,FLEX,FLEX,FLEX,FLEX,Proj,Actual,Own,IterScore,P90,P50,P10,Salary,ROI,NormROI,Top 1% (displayed),Top 0.1%,Uniqueness,Stack\n' +
    [0,1,2].map(k=>[ids[k+6], ...ids.slice(k, k+5)].join(',')+',80,,150%,90,140,80,20,49000,100%,40,2%,0.5%,50,4/2').join('\n');
  const proj = 'Name,DFS ID,FLEX Proj,CPT Proj,FLEX Own,CPT Own,FLEX Salary,CPT Salary\n' + ids.slice(0,8).map((id,i)=>'P'+i+','+id+',10,15,20,5,9000,13500').join('\n');
  const fdProj = 'Name,DFS ID,UTIL Proj,MVP Proj,UTIL Own,MVP Own,UTIL Salary,MVP Salary\n' + [57439,137967,6654,33076,154000,12538].map(x=>'P,137384-'+x+',1,1,1,1,1,1').join('\n');
  t('sniff pool / proj / entries / backtest grid', S.sniff(pool)==='pool' && S.sniff(proj)==='proj' && S.sniff('Entry ID,Contest Name\n1,2')===null && S.sniff('Rank,cap,player,Top 1%,Contests\n1,2,3,4,5')===null);
  const ip = S.readIds(pool);
  t('pool: DK showdown, roster IDs only', ip.site==='DK' && ip.showdown && ip.ids.length===9 && !ip.ids.includes(80), ip);
  const iq = S.readIds(proj);
  t('projections: DFS ID column', iq.site==='DK' && iq.showdown && iq.ids.length===8);
  const ifd = S.readIds(fdProj);
  t('FanDuel: slate ID from player IDs', ifd.site==='FD' && ifd.fdSlate==='137384' && ifd.showdown);
  t('sport from file name', S.sportHint('nba-dk-mia-ind-pool.csv')==='NBA' && S.sportHint('Sim-Savant-Projections-09-17-2026-DraftKings-DET-BUF.csv')==='' && S.sportHint('NFL_showdown.csv')==='NFL');
  const now = Date.parse('2026-12-07T15:00:00Z');
  const groups = [
    {draftGroupId:1, contestType:{sport:'NBA'}, minStartTime:'2026-12-08T00:00:00Z', games:[1,2,3,4], startTimeSuffix:null},
    {draftGroupId:2, contestType:{sport:'NBA'}, minStartTime:'2026-12-08T00:00:00Z', games:[1], startTimeSuffix:' (MIA @ IND)'},
    {draftGroupId:3, contestType:{sport:'NBA'}, minStartTime:'2026-12-01T00:00:00Z', games:[1], startTimeSuffix:' (old)'}];
  const dr = {1:[1,2,3], 2:ids, 3:ids};
  let calls = [];
  const api = {groups: async ()=>groups, draftables: async dg=>{ calls.push(dg); return dr[dg]; }};
  const g = await S.findGroup(ip, 'NBA', api, now);
  t('finds the draft group holding the IDs, skips started-days-ago groups', g && g.draftGroupId===2 && !calls.includes(3), {g, calls});
  t('no match -> null', (await S.findGroup({ids:[9,8,7,6,5], showdown:false}, '', api, now))===null);
  const ent = 'Entry ID,Contest Name,Contest ID,Entry Fee,CPT,FLEX,FLEX,FLEX,FLEX,FLEX,,Instructions\n5365867139,NBA Showdown,198491496,$12,'+ids.slice(0,6).join(',')+',,\n' +
    ',,,,,,,,,,,Position,Name + ID,Name,ID\n' + ids.map(x=>',,,,,,,,,,,FLEX,P ('+x+'),P,'+x).join('\n');
  const st = {site:'DK', sample: ip.ids.slice(0,60)};
  t('entries file of the slate matches', S.entriesMatch(st, 'DKEntries.csv', ent));
  t('entries file of another slate does not', !S.entriesMatch(st, 'DKEntries.csv', ent.replace(/4524004\d|4524005\d/g, '45111111')));
  t('FD entries matched by slate ID in file name', S.entriesMatch({site:'FD', fdSlate:'137384'}, 'FanDuel-NFL-2026-12-07-137384-entries-upload-template.csv', '') && !S.entriesMatch({site:'FD', fdSlate:'137384'}, 'FanDuel-NFL-2026-12-07-137385-entries-upload-template.csv', ''));
  { const api2 = Object.assign({}, api, {names: async dg=>new Map(dr[dg].map(x=>[String(x), 'P'+x]))});
    const nm = await S.dkNames(ids.map(String), true, 'NBA', api2, now);
    t('dkNames: names for the pool IDs from the draft group', nm.get(String(ids[0]))==='P'+ids[0] && nm.size===ids.length, [...nm].slice(0,2));
    t('dkNames: FD-style IDs -> empty', (await S.dkNames(['137384-57439'], true, '', api2, now)).size===0); }
  t('DK entries link', S.DK_ENTRIES(157913)==='https://www.draftkings.com/bulkentryedit/getentriescsv?draftGroupId=157913');
  { // Download entries button on Slate Locks: find a slate's DK draft group
    const ei = S.entriesIds(ent);
    t('entriesIds: player IDs from a DK entries file, showdown', ei && ei.showdown && ei.ids.length===12 && ei.ids[0]===ids[0], ei);
    t('entriesIds: none in a pool file', S.entriesIds(pool)===null);
    const g1 = await S.slateGroup({sport:'NBA', type:'Showdown', games:[]}, ent, api, now);
    t('slateGroup by entries-file IDs', g1 && g1.draftGroupId===2, g1);
    const gm = {1:[{away:'PHI',home:'ORL'},{away:'WAS',home:'BOS'}], 2:[{away:'MIA',home:'IND'}], 4:[{away:'MIA',home:'IND'}]};
    const groups2 = [...groups, {draftGroupId:4, contestType:{sport:'NBA'}, minStartTime:'2026-12-08T00:00:00Z', games:[1], startTimeSuffix:' (Turbo)'}];
    const api3 = {groups: async ()=>groups2, draftables: async dg=>[], games: dg=>gm[dg]||[]};
    const ms = Date.parse('2026-12-08T00:00:00Z');
    const g2 = await S.slateGroup({sport:'NBA', type:'Showdown', games:[{label:'MIA@IND', ms}]}, null, api3, now);
    t('slateGroup by games: showdown, plain slate before a suffixed one', g2 && g2.draftGroupId===2, g2);
    const g3 = await S.slateGroup({sport:'NBA', type:'Classic', games:[{label:'PHI@ORL', ms},{label:'WAS@BOS', ms}]}, null, api3, now);
    t('slateGroup by games: classic', g3 && g3.draftGroupId===1, g3);
    t('slateGroup by games: different games -> null', (await S.slateGroup({sport:'NBA', type:'Classic', games:[{label:'PHI@ORL', ms},{label:'NYK@HOU', ms}]}, null, api3, now))===null);
    t('slateGroup by games: other start time -> null', (await S.slateGroup({sport:'NBA', type:'Showdown', games:[{label:'MIA@IND', ms: ms+3600e3}]}, null, api3, now))===null);
  }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
