// Slate Locks, one card per DK slate: node tests/slate-copies-tests.js
const C = require('../js/slate-copies.js');
let pass = 0, fail = 0;
const t = (name, cond, extra) => { if(cond){ pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra!==undefined ? JSON.stringify(extra) : ''); } };
const MON = Date.parse('2026-12-22T01:15:00Z'), THU = Date.parse('2026-12-25T01:15:00Z'), H = 3600e3;
const game = (label, ms) => ({label, away:label.split('@')[0], home:label.split('@')[1], ms, src:'DK file'});
const con = (id, entries=40) => ({id, name:'NFL $5 '+id, fee:'$5', entries});
const mk = (key, games, contests, addedAt, more) => ({key, site:'DK', sport:'NFL', type:'Classic', date:'2026-12-21', games, contests, addedAt, ...more});
const first = () => mk('full', [game('NE@KC', MON), game('HOU@PHI', THU)], [con('1')], MON-6*H, {done:{[MON]:(MON-H)*10+2}});
const final = (teams=['KC','NE']) => ({label:'Final', ms:null, started:true, teams});
const later = (more) => mk('later', [final(), game('HOU@PHI', THU)], [con('1', 45)], MON+18*H, {date:'2026-12-22', done:{[THU]:(MON+19*H)*10+1}, ...more});
const labels = s => s.games.map(g=>g.label+(g.teams ? ':'+g.teams : '')).join();

for(const [n, list] of [['in order', [first(), later()]], ['any order', [later(), first()]]]){
  const j = C.join(list);
  t('downloaded again after the first game: one slate, '+n, j.length===1 && j[0].key==='full' && labels(j[0])==='NE@KC,HOU@PHI' && j[0].date==='2026-12-21', j);
  t('newer entry counts, both locks\' marks kept, '+n, j[0].contests.length===1 && j[0].contests[0].entries===45 && Object.keys(j[0].done).length===2, j[0]);
}
{ const j = C.join([first(), later()]); t('joining again changes nothing', JSON.stringify(C.join(j))===JSON.stringify(j));
  const k = C.join([...j, later({addedAt: MON+30*H, contests:[con('1', 50), con('2')]})]);
  t('a third download joins too', k.length===1 && k[0].key==='full' && k[0].contests.map(c=>c.entries).join()==='50,40', k); }
t('newest mark and note win', (()=>{ const j = C.join([{...first(), done:{[THU]:(MON+20*H)*10+2}, notes:{[THU]:{text:'old', at:1}}}, later({notes:{[THU]:{text:'new', at:2}}})])[0];
  return j.done[THU]%10===2 && j.notes[THU].text==='new'; })());
t('different slates sharing a game stay apart', C.join([first(), later({contests:[con('9')]})]).length===2);
t('showdown and classic of one game stay apart', C.join([first(), {...mk('sd', [game('HOU@PHI', THU)], [con('3')], MON), type:'Showdown'}]).length===2);
t('slates without contest IDs stay apart', C.join([{...first(), contests:[{name:'a', fee:'$1'}]}, later({contests:[{name:'a', fee:'$1'}]})]).length===2);
t('started game no file names is kept', labels(C.join([first(), later({games:[final(['KC','NE','DAL','WAS']), game('HOU@PHI', THU)]})])[0])==='Final:DAL,WAS,NE@KC,HOU@PHI');
t('moved kickoff: the newer time wins', (()=>{ const j = C.join([first(), mk('moved', [game('NE@KC', MON), game('HOU@PHI', THU+H)], [con('1')], MON-5*H)]); return j.length===1 && j[0].games.length===2 && j[0].games[1].ms===THU+H; })());
t('game taken off the slate before it started is dropped', labels(C.join([first(), mk('less', [game('HOU@PHI', THU)], [con('1')], MON-5*H)])[0])==='HOU@PHI');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
