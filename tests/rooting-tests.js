// Rooting tab checks.   node tests/rooting-tests.js [DK entries.csv FD entries.csv]   (same games; compares real name lists)
const R = require('../js/rooting.js'), fs = require('fs');
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const near = (a, b) => Math.abs(a-b) < 1e-6;
const dkFile = (entries, players, slots=['CPT','FLEX','FLEX']) => { const head = ['Entry ID','Contest Name','Contest ID','Entry Fee',...slots,'','Instructions'].join(','), pad = ','.repeat(3+slots.length+1);
  return [head, ...entries.map(e=>e.join(',')+',,'), pad+',Position,Name + ID,Name,ID,Roster Position,Salary,Game Info,TeamAbbrev,AvgPointsPerGame', ...players.map(([p,n,id,rp,g,tm])=>`${pad},${p},${n} (${id}),${n},${id},${rp},5000,${g},${tm},10`)].join('\n'); };
const fdFile = (entries, players, slots=['MVP - 1.5X Points','AnyFLEX','AnyFLEX']) => { const pad = ','.repeat(3+slots.length+1);
  return [['entry_id','contest_id','contest_name','entry_fee',...slots,'""','Instructions'].join(','), ...entries.map(e=>e.join(',')+',,'), pad+',Player ID + Player Name,Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent', ...players.map(([p,n,id,g,tm])=>`${pad},${id}:${n},${id},${p},x,${n},y,1,1,5000,${g},${tm},ZZ`)].join('\n'); };
const G = 'LV@CLE 12/27/2026 08:20PM ET', now = Date.parse('2026-12-27T20:00:00Z');
const dkP = [['QB','Alexandre Sarr','11','CPT',G,'LV'],['QB','Alexandre Sarr','21','FLEX',G,'LV'],['WR','Ron Harper Jr.','12','CPT',G,'CLE'],['WR','Ron Harper Jr.','22','FLEX',G,'CLE'],['DST','Browns','13','CPT',G,'CLE'],['DST','Browns','23','FLEX',G,'CLE'],['RB','Jo Chalk','14','CPT',G,'LV'],['RB','Jo Chalk','24','FLEX',G,'LV']];
const dk = dkFile([['1','NFL A','900','$5','11','22','23'],['2','NFL A','900','$5','12','21','23'],['3','NFL B','901','$20','11','22','23']], dkP);
const field = {11:10,21:20,12:5,22:5,13:0,23:10,14:20,24:50};
const own = (id, c) => (c ? +id < 20 : +id >= 20) ? field[id] : NaN;
const a = R.build({csv: dk, entText: dk, entName: 'DKEntries.csv', sport: 'NFL', own, at: now});
const fdP = [['QB','Alex Sarr','5-1','LV@CLE','LV'],['WR','Ron Harper','5-2','LV@CLE','CLE'],['D','Cleveland Browns','5-3','LV@CLE','CLE'],['RB','Jo Chalk','5-4','LV@CLE','LV']];
const fd = fdFile([['71','5-1','FD C','10','5-4','5-1','5-2']], fdP);
const b = R.build({csv: fd, entText: fd, entName: 'FanDuel-NFL-2026-12-27-5-entries-upload-template.csv', at: now+1});

console.log('names');
t('suffix, dots, accents', R.nameKey('Ronald Holland II').k===R.nameKey('Ronald Holland').k && R.nameKey('P.J. Washington').k===R.nameKey('PJ Washington').k && R.nameKey('Nikola Jokić').k==='nikolajokic');
const P = R.people([a, b]), who = n => P.find(p=>p.name===n);
t('Alexandre = Alex Sarr', who('Alexandre Sarr') && who('Alexandre Sarr').names.get('FD')==='Alex Sarr');
t('Jr. dropped on FanDuel', who('Ron Harper Jr.').at.length===2);
t('defense = its team', P.filter(p=>p.def).length===1 && who('CLE defense'));
const one = (site, n, u, p='G', tm='OKC') => ({site, sport:'NBA', pl:[{n, t:tm, p, u}]});
t('brothers are not joined', R.people([one('DK','Jalen Williams',0), one('FD','Jaylin Williams',0)]).length===2);
t('nickname with another first letter, only one there', R.people([one('DK','Bub Carrington',2,'PG'), one('FD','Carlton Carrington',2,'PG/SG')]).length===1);
t('same last name, other team', R.people([one('DK','Alex Sarr',2,'C','WAS'), one('FD','Al Sarr',2,'C','DAL')]).length===2);
t('two on one site stay two', R.people([one('DK','Alex Sarr',2), one('DK','Al Sarr',2)]).length===2);
t('an NHL "D" is a player, not a team defense', R.people([{site:'FD',sport:'NHL',pl:[{n:'Cale Makar',t:'COL',p:'D',u:2},{n:'Devon Toews',t:'COL',p:'D',u:2}]}]).length===2);
t('team spellings', R.team('SAS')===R.team('SA') && R.gameKey('PHX@NYK')===R.gameKey('PHO@NY'));

console.log('one file');
t('entries, fees, sport, time', a.en.length===3 && a.cs[1].fee===20 && a.sd===1 && a.date==='2026-12-27' && a.games[0].ms===Date.parse('2026-12-28T01:20:00Z'), a);
t('FanDuel sport and date from the file name', b.sport==='NFL' && b.date==='2026-12-27' && b.sd===1, b);
t('popular player you left out is kept', a.pl.some(p=>p.n==='Jo Chalk' && p.o===70 && p.oc===20));
t('blank entries skipped, empty file refused', (()=>{ try{ R.build({csv: dkFile([['1','x','2','$1','','','']], dkP)}); return false; }catch(e){ return /No filled/.test(e.message); } })());
t('"Name (id) (LOCKED)" cells', R.readLineups(dkFile([['1','x','2','$1','Alexandre Sarr (11) (LOCKED)','Ron Harper Jr. (22)','Browns (23)']], dkP)).rows[0].ids.join()==='11,22,23');

console.log('board');
const B = R.board([a, b]), pl = n => B.players.find(p=>p.name===n);
t('money and entries', B.money===40 && B.entries===4 && B.games.length===1, [B.money, B.games.length]);
t('one Sarr, money on both sites', pl('Alexandre Sarr').money===40 && pl('Alexandre Sarr').n===4 && pl('Alexandre Sarr').cpt===2 && near(pl('Alexandre Sarr').share, 100));
t('above the field only where ownership is known', near(pl('Alexandre Sarr').net, 30-9) && near(pl('Alexandre Sarr').field, 30));
t('root against the chalk you skipped', R.rootAgainst(B.players)[0].name==='Jo Chalk' && near(pl('Jo Chalk').net, -21));
t('root for, both orders', R.rootFor(B.players,'net')[0].name==='Ron Harper Jr.' && R.rootFor(B.players,'money')[0].money===40);
const c = R.build({csv: dkFile([['9','NBA','77','$1','11','22','23']], dkP), entText: dk, sport:'NFL', at: now});
t('no ownership: field unknown, not 0', R.board([c]).players.every(p=>p.field===null && p.net===null));

console.log('updates');
const later = R.build({csv: dkFile([['1','NFL A','900','$5','14','22','23']], dkP), entText: dk, sport:'NFL', own, at: now+5000});
let m = R.mergeStores({recs:[a, b]}, {recs:[later]}, now);
t('late swap replaces that entry only', m.recs.length===2 && (()=>{ const r = m.recs.find(x=>x.site==='DK'), lu = id => r.lus[r.en.find(e=>e[0]===id)[2]].map(i=>r.pl[i].n)[0]; return r.en.length===3 && lu('1')==='Jo Chalk' && lu('3')==='Alexandre Sarr'; })());
t('order of arrival does not matter', JSON.stringify(R.board(R.mergeStores({recs:[later]}, {recs:[b, a]}, now).recs).players.map(p=>[p.name,p.money]).sort())===JSON.stringify(R.board(m.recs).players.map(p=>[p.name,p.money]).sort()));
t('merging again changes nothing', JSON.stringify(R.mergeStores(m, m, now))===JSON.stringify(m));
t('older copy of a merged slate changes nothing', JSON.stringify(R.board(R.mergeStores(m, {recs:[a]}, now).recs).players.map(p=>p.money))===JSON.stringify(R.board(m.recs).players.map(p=>p.money)));
t('removed stays removed, a newer file brings it back', R.mergeStores({recs:[a]}, {gone:{[a.key]: now+1}}, now).recs.length===0 && R.mergeStores({recs:[later]}, {gone:{[a.key]: now+1}}, now).recs.length===1);
t('gone 36 hours after the last game', R.mergeStores({recs:[a]}, {}, a.games[0].ms+37*3600e3).recs.length===0 && R.mergeStores({recs:[a]}, {}, a.games[0].ms+35*3600e3).recs.length===1);
const fin = R.build({csv: dk.replace(/LV@CLE 12\/27\/2026 08:20PM ET/g,'In Progress'), entText: dk.replace(/LV@CLE 12\/27\/2026 08:20PM ET/g,'In Progress'), sport:'NFL', at: now+9000, locks:{x:{contests:[{id:'900'}], games:[{label:'LV@CLE', ms:a.games[0].ms}]}}});
t('file from after the start gets its game from Slate Locks', fin.games.length===1 && fin.pl.every(p=>p.g==='LV@CLE') && fin.date==='2026-12-27');

console.log('rebuilt from the ledger');
const SS = require('../js/ss-score-core.js'), po = savantO => R.savantOpt(SS, savantO, 'NFL', false);
t('default rules = the sport\'s own', JSON.stringify(po({dv:6, sets:{}}))===JSON.stringify(SS.sdDefaults('NFL')) && ['NBA','NFL','NHL'].every(s=>JSON.stringify(R.savantOpt(SS, {}, s, true))===JSON.stringify(SS.clDefaults(s))));
t('your saved settings count', po({dv:6, depth:20, sets:{NFL:{mult:3}}}).mult===3 && po({depth:20}).depth===20);
const pool = ['CPT,FLEX,FLEX,Proj,Own,Savant Score', '11,22,24,50,100,9', '12,21,24,49,90,8', '14,21,22,48,80,7', '11,23,24,47,70,6'].join('\n');
const est = R.rebuild({SS, poolText: pool, poolName: 'nfl-dk.csv', entText: dkFile([['1','NFL A','900','$5','','',''],['2','NFL A','900','$5','','','']], dkP), sport: 'NFL'});
t('rebuilt lineups, marked as such', est.est===1 && est.at===1 && est.en.length===2 && est.pl[est.lus[0][0]].n==='Alexandre Sarr', est);
const mx = R.mergeStores({recs:[est]}, {recs:[a]}, now).recs; t('a real download replaces it', mx.length===1 && !mx[0].est && mx[0].at===now && mx[0].en.length===3);
t('and is never replaced by it', JSON.stringify(R.mergeStores({recs:[a]}, {recs:[est]}, now).recs[0].lus)===JSON.stringify(mx[0].lus) && !R.mergeStores({recs:[a]}, {recs:[est]}, now).recs[0].est);

if(process.argv[3]){ console.log('real files');
  const [x, y] = process.argv.slice(2, 4).map(f=>R.playerList(fs.readFileSync(f, 'utf8')));
  const rec = (l, site) => { const s = new Map([...l.values()].map(p=>[p.n+p.t, p])), v = [...s.values()], c = f => v.filter(f).length;
    return {site, sport: process.argv[4]||'NBA', pl: v.map(p=>{ const k = R.nameKey(p.n), on = q=>R.team(q.t)===R.team(p.t) && R.nameKey(q.n).last===k.last; return {...p, u: c(on)===1 ? 2 : c(q=>on(q) && R.nameKey(q.n).f===k.f)===1 ? 1 : 0}; })}; };
  const A = rec(x,'DK'), C = rec(y,'FD'), Q = R.people([A, C]), both = Q.filter(p=>p.names.size===2);
  console.log(`  DK ${A.pl.length}, FD ${C.pl.length}: ${both.length} matched, ${both.filter(p=>p.names.get('DK')!==p.names.get('FD')).length} of them spelled differently`);
  console.log('  spelled differently:', both.filter(p=>p.names.get('DK')!==p.names.get('FD')).map(p=>[...p.names.values()].join(' = ')).join('; '));
  console.log('  left alone:', Q.filter(p=>p.names.size<2).map(p=>[...p.names].join(': ')+' '+p.team).join('; ') || 'nobody'); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
