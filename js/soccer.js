/* Soccer (DraftKings sport code SOC). What's different from the other sports, in one place:

   - Contest and file names say the competition, never "soccer": "EPL $20K Chip Pass", "UCL Showdown ...", "SER-A ...",
     FanDuel-EPL-2026-12-29-138588-entries-upload-template.csv. They are all one sport here: SOC.
   - DraftKings files write games as "TOT vs BHA" (home first); every other sport, and FanDuel, writes "BHA@TOT".
     atGames() / atLabel() turn them into BHA@TOT.
   - ESPN has one scoreboard per competition; soccer/all has every one of them, and spells some teams its own way (ESPN_DK).
   - FanDuel classic has a 100-point budget (players cost 5 to 25), and slots called "FWD / MID".
   Checked on the DraftKings, FanDuel and ESPN data of Dec 7-30, 2026. */
(function(root){
'use strict';
const SPORT = 'SOC';
// sport or competition codes, as a whole value (FanDuel file names, saved slates, Sim Savant file names)
const CODES = new Set(['SOC','SOCCER','EPL','MLS','UCL','UEL','UECL','EFL','SERA','SERIEA','LALIGA','LIGUE1','BUNDESLIGA','LIGAMX','FACUP','WC','WORLDCUP','EURO','EUROS','COPA','NWSL','INTL']);
const norm = s => { const u = String(s||'').trim().toUpperCase(); return CODES.has(u.replace(/[^A-Z0-9]/g,'')) ? SPORT : u; };
// competition names inside a contest name. Only asked once no other sport's name is in it ("MLB Interleague" is baseball)
const CONTEST = /\b(SOCCER|SOC|EPL|MLS|NWSL|UCL|UEL|UECL|SER-?A|SERIE A|LA ?LIGA|LIGUE 1|BUNDESLIGA|LIGA MX|(FA|EFL|ELF|LEAGUE|CARABAO|WORLD|GOLD|CLUB WORLD) CUP|EFL|COPA|EUROS?|INTERLEAGUE|INTL|(CHAMPIONS|EUROPA|CONFERENCE|NATIONS|PREMIER) LEAGUE)\b/i;
const isContest = name => CONTEST.test(String(name||''));
// roster slots: only soccer has a GK slot
const isSlots = slots => (slots||[]).some(s=>/^(GK|FWD|MID)\b/i.test(String(s).trim()));

// "TOT vs BHA 12/29/2026 02:30PM ET" -> "BHA@TOT 12/29/2026 ..." anywhere in a file. Contest names, "(TOT vs BHA)", stay.
const atGames = text => String(text||'').replace(/\b([A-Z0-9]{2,6}) vs\.? ([A-Z0-9]{2,6})(?=\s+\d{2}\/\d{2}\/\d{4}\s)/g, '$2@$1');
const atLabel = g => { const m = /^([A-Z0-9]{2,6}) vs\.? ([A-Z0-9]{2,6})$/.exec(String(g||'').trim()); return m ? m[2]+'@'+m[1] : g; };
/* A Slate Locks slate saved before soccer was known (sport "EPL", games "TOT vs BHA"): same slate, same key, so marks,
   notes and synced copies keep pointing at it. */
function fixSlate(s){
  if(!s || norm(s.sport)!==SPORT) return s;
  if(s.sport===SPORT && !(s.games||[]).some(g=>atLabel(g.label)!==g.label)) return s;
  return {...s, sport: SPORT, games: (s.games||[]).map(g=>{ const l = atLabel(g.label); if(l===g.label) return g; const [away, home] = l.split('@'); return {...g, label: l, away, home}; })};
}

/* ESPN team ID -> DraftKings code, where they differ (every team on DraftKings Dec 7-30, 2026) */
const ESPN = 'soccer/all';
const ESPN_DK = {104:'ROM',124:'BVB',131:'LEV',132:'BAY',166:'LIL',167:'OL',175:'LEN',176:'MAR',340:'NOT',352:'WRE',360:'MU',382:'MCI',433:'ACS',437:'POR',494:'SLA',510:'VIK',521:'SLO',570:'CLU',597:'DIN',617:'OMO',622:'FTC',1068:'ATL',1895:'BSK',2572:'COM',2790:'RBS',2980:'BOD',2990:'LPO',3362:'CEL',3746:'STU',4057:'FAR',4411:'ASK',5807:'STG',13083:'HBS',20024:'ARM'};
const espnTeam = t => (t && ESPN_DK[t.id]) || (t && t.abbreviation) || '';
const plain = s => String(s||'').replace(/ß/g,'ss').replace(/[øØ]/g,'o').replace(/[æÆ]/g,'ae').replace(/[œŒ]/g,'oe').replace(/[łŁ]/g,'l').replace(/[đĐðÐ]/g,'d').replace(/ı/g,'i').replace(/[þÞ]/g,'th').normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
// could this code stand for this team name? First letters match and the rest come in order (MUN: Manchester United)
function fits(code, name){
  const n = plain(name).toUpperCase().replace(/[^A-Z0-9]/g,''), c = String(code||'').toUpperCase(); if(!c || n[0]!==c[0]) return false;
  let i = 0; for(const ch of n) if(ch===c[i]) i++; return i===c.length;
}
/* Which ESPN game is g {away, home}? pool: [{away, home, awayT, homeT (ESPN teams), ms}]. A soccer day has 50+ games around
   the world and codes repeat, so one matching team is never enough: both must match, one of them exactly. null = not sure. */
function matchGame(g, pool){
  const exact = (c, t) => !!c && !!t && (c===espnTeam(t) || c===t.abbreviation), ok = (c, t) => exact(c, t) || fits(c, t.displayName||'') || fits(c, t.shortDisplayName||'');
  const test = (a, h) => pool.filter(x=>x.awayT && x.homeT && ok(a, x.awayT) && ok(h, x.homeT) && (exact(a, x.awayT) || exact(h, x.homeT)));
  let m = test(g.away, g.home); if(!m.length) m = test(g.home, g.away); // neutral sites can be listed the other way round
  if(m.length > 1){ const both = m.filter(x=>[g.away, g.home].every(c=>exact(c, x.awayT) || exact(c, x.homeT))); if(both.length) m = both; }
  return m.length===1 ? m[0] : null;
}

/* DraftKings writes files with accented names in Windows-1252, and "?" for letters that has no code for ("Kad?o?lu").
   Read as UTF-8 those bytes turn into the � sign, so: UTF-8 when the bytes are valid, else Windows-1252. */
function decode(buf){
  try{ return new TextDecoder('utf-8', {fatal: true}).decode(buf); }catch(e){ return new TextDecoder('windows-1252').decode(buf); }
}
const readText = async file => decode(await file.arrayBuffer());
const broken = n => /[?\uFFFD]/.test(String(n||''));
/* The one name in list that a broken name can be ("Kad?o?lu" -> "Kadıoğlu"), else the name as it was */
function mend(name, list){
  if(!broken(name)) return name;
  const esc = s => s.replace(/[.*+^${}()|[\]\\]/g, '\\$&'), bare = s => String(s).normalize('NFC');
  const re = new RegExp('^'+bare(name).split(/[?\uFFFD]/).map(esc).join('.')+'$', 'i');
  const hit = [...new Set(list)].filter(x=>!broken(x) && (re.test(bare(x)) || re.test(plain(x)))); return hit.length===1 ? hit[0] : name;
}

/* Starting lineups come out about 75 minutes before kickoff in the Premier League and about an hour before elsewhere. */
const XI_MIN = {EPL: 75, other: 60};
const lineupsAt = s => { const ms = (s.games||[]).map(g=>g.ms).filter(Boolean); if(norm(s.sport)!==SPORT || !ms.length) return 0;
  const epl = (s.contests||[]).length && s.contests.every(c=>/\bEPL\b/i.test(c.name||'')); return Math.min(...ms) - (epl ? XI_MIN.EPL : XI_MIN.other)*60e3; };

const api = {SPORT, norm, isContest, isSlots, atGames, atLabel, fixSlate, ESPN, ESPN_DK, espnTeam, matchGame, fits, plain, decode, readText, broken, mend, lineupsAt};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.Soccer = api;
})(typeof window!=='undefined' ? window : globalThis);
