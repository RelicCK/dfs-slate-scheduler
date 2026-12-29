/* node tests/soccer-tests.js */
'use strict';
const assert = require('assert'), S = require('../js/soccer.js'), PC = require('../js/picker-core.js'), RT = require('../js/rooting.js'), SC = require('../js/slate-copies.js'), ST = require('../js/ss-start.js');
const SS = require('../js/ss-score-core.js'), SV = require('../js/ss-backtest-core.js'), BC = require('../js/backtest-core.js');
// competitions are one sport; other sports stay theirs
for(const c of ['EPL','UCL','SOCCER','soc','Ser-A','MLS']) assert.strictEqual(S.norm(c), 'SOC', c);
for(const c of ['NFL','NBA','CFB','CS','']) assert.strictEqual(S.norm(c), c);
for(const c of ['EPL $20K Chip Pass [$5K to 1st]','SER-A Showdown $3K Counter Attack [$1K to 1st] (VEN vs SAS)','FA CUP Showdown $300 Corner Kick (GUI vs NOT)','Interleague $1K Toe Poke','INTL Showdown $500 Shootout (USA vs JAM)','ELF Cup Showdown $100 Step Over (LIV vs BOU)','$5K Tue EPL Wonder Strike ($1K to 1st)']) assert.ok(S.isContest(c), c);
for(const c of ['NBA $25K Shootaround','NFL $5K Red Zone','CFB $51K Flea Flicker']) assert.ok(!S.isContest(c), c);
const ent = c => ({entries: [{contest: c}], slots: []});
assert.strictEqual(PC.detectSport('', null, ent('UCL Showdown $4K Counter Attack (BAR vs MCI)')), 'SOC');
assert.strictEqual(PC.detectSport('', null, ent('MLB $1K Interleague Special')), 'MLB');
assert.strictEqual(PC.detectSport('soccer-dk-main.csv'), 'SOC'); assert.strictEqual(PC.detectSport('nba-dk-main.csv'), 'NBA');
assert.strictEqual(PC.detectSport('FanDuel-EPL-2026-12-29-138588-entries-upload-template.csv'), 'SOC');
assert.strictEqual(PC.detectSport('', {slots: ['F','F','M','M','D','D','GK','UTIL']}), 'SOC'); assert.strictEqual(PC.detectSport('', {slots: ['C','C','W','W','W','D','D','G','UTIL']}), 'NHL');
assert.strictEqual(ST.sportHint('epl-fd-classic.csv'), 'SOC'); assert.strictEqual(ST.sportHint('nfl-dk.csv'), 'NFL');
for(const h of ['FWD / MID,FWD / MID,DEF,GK','F,F,M,M,D,D,GK,UTIL','CPT,FLEX']) assert.strictEqual(ST.sniff(h+',Proj,Salary,Top 1%\n'), 'pool', h);
// "TOT vs BHA" = BHA@TOT; contest names stay
assert.strictEqual(S.atGames('EPL (TOT vs BHA),TOT vs BHA 12/29/2026 02:30PM ET'), 'EPL (TOT vs BHA),BHA@TOT 12/29/2026 02:30PM ET');
const old = {key:'k', site:'DK', sport:'EPL', contests:[{id:'1', name:'EPL $6K Corner Kick'}], games:[{label:'TOT vs BHA', away:'TOT vs BHA', home:'', ms: 9e12}], done:{9e12: 5}};
const [fx] = SC.join([old]); assert.deepStrictEqual([fx.key, fx.sport, fx.games[0].label, fx.games[0].away, fx.games[0].home, fx.done], ['k','SOC','BHA@TOT','BHA','TOT', old.done]);
assert.strictEqual(S.lineupsAt(fx), 9e12 - 75*60e3); assert.strictEqual(S.lineupsAt({...fx, contests:[{name:'UCL $6K'}]}), 9e12 - 60*60e3); assert.strictEqual(S.lineupsAt({...old, sport:'NFL'}), 0);
// ESPN games: its own codes, a code it doesn't use, and never on one team alone
const T = (id, abbreviation, displayName) => ({id, abbreviation, displayName}), G = (awayT, homeT, ms) => ({awayT, homeT, ms});
const mu = T('360','MAN','Manchester United'), sun = T('366','SUN','Sunderland'), bay = T('132','MUN','Bayern Munich'), x = T('1','SUN','Sun City'), y = T('2','ZZZ','Zed');
const pool = [G(sun, mu, 1), G(x, y, 2), G(y, bay, 3)];
assert.strictEqual(S.matchGame({away:'SUN', home:'MU'}, pool).ms, 1); assert.strictEqual(S.matchGame({away:'SUN', home:'MUN'}, pool).ms, 1); assert.strictEqual(S.matchGame({away:'MAN', home:'SUN'}, pool).ms, 1);
assert.strictEqual(S.matchGame({away:'SUN', home:'QQQ'}, pool), null);
// Windows-1252 files and names DraftKings can't write
assert.strictEqual(S.decode(Buffer.from('Pascal Gro\xDF', 'latin1')), 'Pascal Groß'); assert.strictEqual(S.decode(Buffer.from('Pascal Groß', 'utf8')), 'Pascal Groß');
assert.strictEqual(S.mend('Ferdi Kad?o?lu', ['Ferdi Kadıoğlu','A B']), 'Ferdi Kadıoğlu'); assert.strictEqual(S.mend('A?', ['Ab','Ac']), 'A?'); assert.strictEqual(S.mend('Ok', ['Ab']), 'Ok');
const C = {id:'1', std:{signature:'FLEXx1', players:[{name:'Ferdi Kadıoğlu'}]}, A:{groups:new Map(), results:new Map([[require('../js/dupe-core.js').normName('Ferdi Kadıoğlu')+'|FLEX', {fpts: 7}]])}};
assert.deepStrictEqual(BC.lineupPoints({ids:['9']}, {pool:{capIdx:-1}, ent:{idName:new Map([['9','Ferdi Kad?o?lu']])}}, C), {points: 7, missing: 0, copies: 0});
// one player on both sites
const rec = (site, n, p) => ({site, sport:'SOC', pl:[{n, t:'BHA', p, u:2}]});
for(const [a, b] of [['Pascal Groß','Pascal Gross'],['Ferdi Kad?o?lu','Ferdi Kadioglu'],['Rasmus Højlund','Rasmus Hojlund']]) assert.strictEqual(RT.people([rec('DK', a, 'M'), rec('FD', b, 'MID')]).length, 1, a);
assert.strictEqual(RT.people([rec('DK','Joao Silva','M/F'), rec('FD','Pedro Silva','MID')]).length, 1); // nickname, shared position
// upload: a FanDuel pool listing its slots in another order and spelling lands in the right columns
const E = PC.parseEntries('entry_id,contest_id,contest_name,entry_fee,FWD / MID,FWD / MID,DEF,GK,"","Instructions"\n5,1-1,$5K EPL,9,,,,,,\n');
const up = PC.uploadCSV({slots:['GK','DEF','FWD/MID','FWD/MID']}, E, [{ids:['g','d','a','b']}]); assert.ok(/9,a,b,d,g/.test(up.csv), up.csv);
// FanDuel's 100-point budget
assert.strictEqual(PC.siteMinSal(45000, 'FD', 'SOC', {rows:[{sal:99}]}), 90); assert.strictEqual(PC.siteMinSal(45000, 'FD', 'NBA', {rows:[]}), 54000);
// Picker rules: the general ones, until there are results
assert.strictEqual(SS.sdSet('SOC'), ''); assert.strictEqual(SS.clSet('SOC'), '');
SV.setSport('SOC', 'classic'); SV.setSport('SOC', 'showdown');
console.log('soccer: all checks passed');
