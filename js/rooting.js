/* Rooting tab: who to root for, from the final upload files the pickers hand you.

   Every upload file downloaded from a picker (or dropped on rooting.html) is saved as one small record per slate:
     {v, key, at, site, sport, sd (showdown), label, date, games: [{g:'LV@CLE', ms}], own (1 = field ownership known),
      pl: [{n name, t team, p position, g game, u, o field own %, oc field captain own %}],
      cs: [{id, name, fee}], lus: [[index in pl, captain first in showdown]], en: [[entry id, index in cs, index in lus]]}
   pl holds the players you use plus everyone the field is projected to have at 5% or more (the ones to root against).
   u: 2 = nobody else on his team has his last name in that file, 1 = nobody else has the same last name and first letter.

   A file for the same slate (same site, any shared entry ID) updates that slate: its entries replace the ones with the
   same entry ID, and entries it leaves out keep the lineup they had, which is what the sites do too.

   Records stay in this browser (IndexedDB "dfsRooting") and, with History sync set up, in the private repo as
   settings/rooting.json (SettingsSync, gzipped). Both sides are merged on every sync, so two devices can add slates.
   Slates drop out 36 hours after their last game.

   The same player on DraftKings and FanDuel (person's ask, Dec 27): the sites spell names differently, see people().
*/
(function(root){
'use strict';
const isNode = typeof module!=='undefined' && module.exports;
const DC = isNode ? require('./dupe-core.js') : root.DupeCore;
const PC = isNode ? require('./picker-core.js') : root.PickerCore;
const SOC = isNode ? require('./soccer.js') : root.Soccer;
const TZ = 'America/New_York', H = 3600e3, NAME = 'rooting';

// ---------- names and teams ----------
const ALIAS = {WSH:'WAS',ANH:'ANA',UTAH:'UTA',UTH:'UTA',PHX:'PHO',GSW:'GS',NYK:'NY',NOP:'NO',NOR:'NO',SAS:'SA',BRK:'BKN',CHW:'CWS',KCR:'KC',SDP:'SD',SFG:'SF',
  TBR:'TB',TBL:'TB',WSN:'WAS',LAK:'LA',NJD:'NJ',SJS:'SJ',MTL:'MON',VGK:'VEG',VGS:'VEG',CLB:'CBJ',JAC:'JAX',ARZ:'ARI',AZ:'ARI'}; // as on Slate Locks
const team = t => { t = String(t||'').toUpperCase().replace(/[^A-Z0-9]/g,''); return ALIAS[t] || t; };
const gameKey = g => String(g||'').split('@').map(team).join('@');
/* "Ronald Holland II" -> {k:'ronaldholland', last:'holland', f:'r'}: no accents, punctuation, case or Jr / Sr / II-V */
function nameKey(n){
  const w = SOC.plain(n).toLowerCase().replace(/[.'’`]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
  while(w.length > 2 && /^(jr|sr|ii|iii|iv|v)$/.test(w[w.length-1])) w.pop();
  return {k: w.join(''), last: w[w.length-1] || '', f: (w[0]||'')[0] || ''};
}
const isDef = (sport, p) => /^(NFL|CFB|NCAAF|UFL|CFL)$/.test(sport) && /^(D|DST|DEF|D\/ST)$/i.test(String(p||'').trim());
/* Players of several records -> groups that are one real person: [{sport, team, name, names: Map site -> name, pos, at: [{r, i}]}].
   Within a sport and team: 1) same name without accents, dots and Jr / III; 2) a team defense is its team ("Browns" =
   "Cleveland Browns"); 3) across sites only, same last name when neither file has a second player it could be: same first
   letter (Alex / Alexandre Sarr, EJ / Elijah Harkless), or the only one with that last name and a shared position
   (nicknames that start with another letter). Two players on one site never become one. */
function people(recs){
  const by = new Map();
  recs.forEach((r, ri)=>r.pl.forEach((p, i)=>{
    const t = team(p.t), nk = nameKey(p.n), def = isDef(r.sport, p.p), id = r.sport+'|'+t+'|'+(def ? '#def' : nk.k);
    let x = by.get(id); if(!x) by.set(id, x = {sport: r.sport, team: t, def, name: def ? (t||p.n)+' defense' : p.n, names: new Map(), pos: '', at: [], nk, u: 9});
    if(!x.names.has(r.site)) x.names.set(r.site, p.n); if(!x.pos) x.pos = p.p||'';
    x.u = Math.min(x.u, p.u||0); x.at.push({r: ri, i});
  }));
  const out = [...by.values()], groups = new Map();
  // a DraftKings name with letters its file can't write ("Kad?o?lu") is the one FanDuel player on that team it fits
  for(const x of out) if(x.team && [...x.names.values()].some(SOC.broken)){
    const y = out.filter(o=>o!==x && !o.gone && o.sport===x.sport && o.team===x.team && ![...o.names.keys()].some(s=>x.names.has(s))), hit = SOC.mend(x.name, y.map(o=>o.name));
    const z = hit!==x.name && y.find(o=>o.name===hit); if(!z) continue;
    for(const [s, n] of x.names) z.names.set(s, SOC.broken(n) ? hit : n); z.at.push(...x.at); x.gone = true; }
  for(const x of out) if(x.team && !x.def && !x.gone && x.nk.last){ const k = x.sport+'|'+x.team+'|'+x.nk.last; (groups.get(k) || groups.set(k, []).get(k)).push(x); }
  const pos = x => String(x.pos).toUpperCase().split('/').map(p=>x.sport===SOC.SPORT ? ({FWD:'F', MID:'M', DEF:'D'})[p.trim()] || p.trim() : p).filter(Boolean);
  for(const g of groups.values()) for(let a=0; a<g.length; a++) for(let b=a+1; b<g.length; b++){
    const x = g[a], y = g[b]; if(!x || !y || [...x.names.keys()].some(s=>y.names.has(s))) continue;
    const u = Math.min(x.u, y.u); if(!(u >= 1 && x.nk.f===y.nk.f) && !(u >= 2 && pos(x).some(p=>pos(y).includes(p)))) continue;
    for(const [s, n] of y.names) x.names.set(s, n); x.at.push(...y.at); x.u = u; g[b] = null; y.gone = true;
  }
  for(const x of out) if(!x.def && x.names.has('DK')) x.name = x.names.get('DK');
  return out.filter(x=>!x.gone);
}

// ---------- times ----------
const partsF = new Intl.DateTimeFormat('en-US', {timeZone:TZ, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
const parts = ms => { const p = Object.fromEntries(partsF.formatToParts(new Date(ms)).map(x=>[x.type, +x.value])); return p; };
const etDay = ms => { const p = parts(ms); return `${p.year}-${String(p.month).padStart(2,'0')}-${String(p.day).padStart(2,'0')}`; };
function etMs(y, m, d, h, mi){ const want = Date.UTC(y, m-1, d, h, mi); let g = want + 5*H; for(let i=0;i<3;i++){ const p = parts(g), diff = want - Date.UTC(p.year, p.month-1, p.day, p.hour, p.minute); if(!diff) break; g += diff; } return g; }
const dayMs = date => { const [y, m, d] = date.split('-').map(Number); return etMs(y, m, d, 0, 0); };

// ---------- reading files ----------
/* Player list of an entries file: Map id -> {n, t, p, g, ms}. Started DraftKings games say only "Final" / "In Progress". */
function playerList(text){
  const out = new Map(); let c = null;
  for(const r of DC.parseCSV(text)){
    if(!c){ const w = r.map(x=>String(x).trim());
      if(w.includes('TeamAbbrev') && w.includes('ID')) c = {id: w.indexOf('ID'), n: w.indexOf('Name'), t: w.indexOf('TeamAbbrev'), p: w.indexOf('Position'), g: w.indexOf('Game Info')};
      else if(w.includes('Nickname') && w.includes('Id')) c = {id: w.indexOf('Id'), n: w.indexOf('Nickname'), t: w.indexOf('Team'), p: w.indexOf('Position'), g: w.indexOf('Game')};
      continue; }
    const v = j => j < 0 || r[j]==null ? '' : String(r[j]).trim(), id = v(c.id), n = v(c.n); if(!id || !n) continue;
    const gi = SOC.atGames(v(c.g)), g = /\b([A-Za-z0-9]{2,6}@[A-Za-z0-9]{2,6})\b/.exec(gi), m = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(gi);
    out.set(id, {n, t: v(c.t), p: v(c.p), g: g ? g[1].toUpperCase() : '', ms: m ? etMs(+m[3], +m[1], +m[2], +m[4]%12 + (/pm/i.test(m[6]) ? 12 : 0), +m[5]) : 0});
  }
  return out;
}
const cellId = c => { c = String(c==null ? '' : c).trim(); const f = /^(\d+-\d+):/.exec(c), d = /\((\d+)\)(?:\s*\([^()]*\))*\s*$/.exec(c); return f ? f[1] : d ? d[1] : c; };
const isCap = s => /^(CPT|CAPTAIN|MVP|STAR|PRO)\b/i.test(String(s||'').trim());
/* The filled lineups of an upload or entries file: {site, slots, rows: [{entry, ids}]} */
function readLineups(csv){
  const e = PC.parseEntries(csv), H0 = e.head.length;
  const rows = e.entries.map(x=>({entry: x, ids: e.slots.map((_, j)=>cellId(x.cells[H0+j]))})).filter(x=>x.ids.length && x.ids.every(Boolean));
  return {site: e.site, slots: e.slots, ent: e, rows};
}
/* o: {csv: the upload file, entText / entName: the slate's entries file (player list), sport, at,
       own(id, captain?) -> field ownership % or NaN (optional), names: Map id -> name (optional, for files without a list),
       locks: Slate Locks' slates (optional, for FanDuel start times and games that had started)}. Throws with a plain message. */
function build(o){
  const L = readLineups(o.csv); if(!L.rows.length) throw new Error('No filled lineups in this file.');
  let list = playerList(o.entText || o.csv); const used = [...new Set(L.rows.flatMap(r=>r.ids))];
  if(used.some(id=>!list.has(id)) && o.names) for(const id of used) if(!list.has(id) && o.names.has(id)) list.set(id, {n: o.names.get(id), t:'', p:'', g:'', ms:0});
  if(!used.some(id=>list.has(id))) throw new Error('No player names for this file: add the slate\'s entries file on Slate Locks first.');
  const site = L.site, sd = isCap(L.slots[0]), at = o.at || Date.now(), sport = o.sport || PC.detectSport(o.entName||'', {slots: L.slots}, L.ent) || (/FanDuel-([A-Za-z0-9]+)-/.exec(o.entName||'')||[])[1] || '';
  // games and times: the file's own, then Slate Locks'
  const games = new Map(), tg = new Map();
  const add = (g, ms) => { if(!g) return; if(!games.has(g) || (ms && !games.get(g))) games.set(g, ms||0); for(const t of g.split('@')) if(!tg.has(team(t))) tg.set(team(t), g); };
  for(const p of list.values()) add(p.g, p.ms);
  const teams = new Set([...list.values()].map(p=>team(p.t)).filter(Boolean)), cids = new Set(L.rows.map(r=>String(r.entry.contestId)));
  const locks = Object.values(o.locks||{}).filter(s=>s && (s.contests||[]).some(c=>cids.has(String(c.id))));
  for(const s of locks) for(const g of s.games||[]){ const l = String(g.label||'').toUpperCase(); if(l.includes('@') && l.split('@').every(t=>teams.has(team(t)))) add(l, g.ms); }
  // one row per player: DraftKings showdown lists him twice (captain and flex)
  const all = new Map(), rowOf = new Map();
  for(const [id, p] of list){ const k = p.n+'|'+team(p.t); let x = all.get(k); if(!x) all.set(k, x = {n: p.n, t: p.t, p: p.p, g: p.g || tg.get(team(p.t)) || '', o: 0, oc: 0, nk: nameKey(p.n)}); rowOf.set(id, x);
    if(o.own){ const f = Number(o.own(id, false)), c = sd ? Number(o.own(id, true)) : NaN; if(f > x.o) x.o = f; if(c > x.oc) x.oc = c; } }
  for(const id of used) if(!rowOf.has(id)){ const x = {n: 'Player '+id, t:'', p:'', g:'', o:0, oc:0, nk: nameKey(id)}; rowOf.set(id, x); }
  const cnt = new Map(), inc = k => cnt.set(k, (cnt.get(k)||0)+1);
  for(const x of all.values()){ const t = team(x.t)+'|'+x.nk.last; inc(t); inc(t+'|'+x.nk.f); }
  const pl = [], ix = new Map(), r1 = v => Math.round(Math.min(100, Math.max(0, v))*10)/10;
  const put = x => { if(!ix.has(x)){ ix.set(x, pl.length); const t = team(x.t)+'|'+x.nk.last;
    pl.push({n: x.n, t: x.t, p: x.p, g: x.g, u: cnt.get(t)===1 ? 2 : cnt.get(t+'|'+x.nk.f)===1 ? 1 : 0, ...(o.own ? {o: r1(x.o+x.oc), ...(sd ? {oc: r1(x.oc)} : {})} : {})}); } return ix.get(x); };
  const cs = [], ci = new Map(), lus = [], li = new Map(), en = [];
  for(const {entry: e, ids} of L.rows){
    const cid = String(e.contestId||e.contest); if(!ci.has(cid)){ ci.set(cid, cs.length); cs.push({id: cid, name: e.contest||'', fee: Number(String(e.fee||'').replace(/[^\d.]/g,''))||0}); }
    const lu = ids.map(id=>put(rowOf.get(id))), k = lu.join(); if(!li.has(k)){ li.set(k, lus.length); lus.push(lu); }
    en.push([e.id, ci.get(cid), li.get(k)]);
  }
  if(o.own) for(const x of all.values()) if(x.o+x.oc >= 5) put(x);
  const times = [...games.values()].filter(Boolean), dm = /(\d{4}-\d{2}-\d{2})/.exec(o.entName||'');
  return {v: 1, key: site+'|'+en[0][0], at, site, sport, sd: sd ? 1 : 0, date: times.length ? etDay(Math.min(...times)) : dm ? dm[1] : (locks[0] && locks[0].date) || etDay(at),
    games: [...games].map(([g, ms])=>({g, ms})), own: o.own ? 1 : 0, pl, cs, lus, en};
}
/* Slates downloaded in another browser, or before this tab existed: the contest ledger has their Savant pool and entries file,
   and the Savant Score Picker's rules always give the same lineups from the same files, so they're worked out again (on
   ARI@NO FanDuel, Dec 27, all 7 matched the downloaded file). Marked est, with at 1: a real download always wins.
   saved: this browser's Savant Score Picker settings (localStorage ssScoreOpts), read the way that page's loadOpt() does;
   a cap or game count typed for one slate only isn't known here. */
const CAPF = ['mult','tol','noPlayerCap','cptCap','cptTol','sizeSplit','sNoPl','sCptCap','sCptTol','sMult','sTol','sUniq','sRepick','sUniqDrop','clShare','clTol','clHard','clPer','clMult','clStop','bigMult'];
function savantOpt(SS, saved, sport, classic){
  const v = {...(saved||{})}, sets = v.sets||{}, k = classic ? 'cl:'+SS.clSet(sport) : SS.sdSet(sport); delete v.sets; delete v.dv; delete v.classicCap;
  const o = {...SS.DEFAULTS, ...v}; if(!k) return o;
  const d = classic ? SS.clDefaults(sport) : SS.sdDefaults(sport), sp = (classic ? SS.CL_SETS[SS.clSet(sport)] : SS.SD_SETS[k]) || {};
  for(const f of [...CAPF, 'uniques', 'repick']) if(f!=='uniques' || f in sp) o[f] = d[f];
  return Object.assign(o, sets[k]||{}); }
/* o: {poolText, poolName, entText, entName, sport, games (how many), saved, locks, SS} -> record */
function rebuild(o){
  const SS = o.SS || root.SsScoreCore, pool = SS.parsePool(o.poolText), ent = PC.parseEntries(o.entText), sport = o.sport || PC.detectSport(o.poolName, pool, ent);
  if(pool.slots.length!==ent.slots.length) throw new Error('The pool and the entries file have different roster slots.');
  const opt = {...savantOpt(SS, o.saved, sport, pool.capIdx!==0), n: ent.entries.length, games: o.games||0}, by = SS.pickBySize(pool, ent, opt);
  const up = by ? PC.uploadCSV(pool, ent, null, {groups: by.groups.map(g=>({only: g.only, picks: g.res ? g.res.picks : []}))}) : PC.uploadCSV(pool, ent, SS.pick(pool, ent, opt).picks);
  const key = PC.identity(pool, ent).key, own = SS.poolOwn(pool, key);
  return {...build({csv: up.csv, entText: o.entText, entName: o.entName, sport, locks: o.locks, own: own && ((id, c)=>own(key(id), c))}), at: 1, est: 1};
}
const label = r => r.games.length===1 ? r.games[0].g : r.games.length ? r.games.length+' games' : (r.cs[0] ? r.cs[0].name : 'slate');

// ---------- merging ----------
const same = (a, b) => { if(a.site!==b.site) return false; const s = new Set(a.en.map(e=>e[0])); return b.en.some(e=>s.has(e[0])); };
/* Two records of one slate: the newer one's lineups win entry by entry */
function mergeRec(a, b){
  if((b.at||0) < (a.at||0)) [a, b] = [b, a];
  const pk = p => p.n+'|'+team(p.t), pl = [], pi = new Map(), cs = [], ci = new Map(), lus = [], li = new Map(), en = [], have = new Set(b.en.map(e=>e[0]));
  const put = p => { const k = pk(p); if(!pi.has(k)){ pi.set(k, pl.length); pl.push({...p}); } else { const x = pl[pi.get(k)]; if(!x.g && p.g) x.g = p.g; if(!b.own && p.o!=null && x.o==null){ x.o = p.o; if(p.oc!=null) x.oc = p.oc; } } return pi.get(k); };
  const take = (r, e) => { const c = r.cs[e[1]]; if(!ci.has(c.id)){ ci.set(c.id, cs.length); cs.push(c); } const lu = r.lus[e[2]].map(i=>put(r.pl[i])), k = lu.join(); if(!li.has(k)){ li.set(k, lus.length); lus.push(lu); } en.push([e[0], ci.get(c.id), li.get(k)]); };
  for(const e of b.en) take(b, e); for(const e of a.en) if(!have.has(e[0])) take(a, e);
  b.pl.forEach(put); if(a.own && !b.own) a.pl.forEach(put); else for(const p of a.pl) if(pi.has(pk(p))) put(p);
  const g = new Map(); for(const x of [...b.games, ...a.games]) if(!g.get(x.g)) g.set(x.g, x.ms||0);
  return {...b, key: a.key < b.key ? a.key : b.key, date: a.date < b.date ? a.date : b.date, games: [...g].map(([k, ms])=>({g: k, ms})), own: a.own || b.own ? 1 : 0, pl, cs, lus, en};
}
const lastMs = r => Math.max(0, ...r.games.map(g=>g.ms||0)) || dayMs(r.date) + 24*H;
/* {recs, gone: {key: time removed}} + another -> one list. A slate removed after it was saved stays removed. */
function mergeStores(a, b, now){
  const gone = {...(a.gone||{})}; for(const [k, t] of Object.entries(b.gone||{})) if(!(gone[k] > t)) gone[k] = t;
  for(const k of Object.keys(gone)) if(gone[k] < now - 7*24*H) delete gone[k];
  const live = [...(a.recs||[]), ...(b.recs||[])].filter(r=>!(gone[r.key] >= r.at) && lastMs(r) > now - 36*H).sort((x, y)=>x.at-y.at || (x.key < y.key ? -1 : 1));
  const recs = []; for(let r of live){ for(let i=recs.length-1; i>=0; i--) if(same(recs[i], r)){ const o = recs[i]; recs.splice(i, 1); r = o.at===r.at && JSON.stringify(o)===JSON.stringify(r) ? r : mergeRec(o, r); } recs.push(r); }
  return {recs: recs.sort((x, y)=>lastMs(x)-lastMs(y) || (x.key < y.key ? -1 : 1)), gone};
}

// ---------- the board ----------
/* Which real game each record's games are, across sites: FanDuel files have no times, so the nearest known game with the same
   teams from the slate's day on (up to 6 days for football, else 1) stands in. extra: [{sport, g, ms}] from ESPN. */
function gameIndex(recs, extra){
  const known = new Map(), k0 = (s, g) => s+'|'+gameKey(g), add = (s, g, ms) => { if(!ms) return; const k = k0(s, g); (known.get(k) || known.set(k, new Set()).get(k)).add(ms); };
  for(const r of recs) for(const g of r.games) add(r.sport, g.g, g.ms);
  for(const x of extra||[]) add(x.sport, x.g, x.ms);
  return (r, g) => { const x = r.games.find(y=>y.g===g), k = k0(r.sport, g); let ms = x && x.ms || 0;
    if(!ms){ const from = dayMs(r.date), to = from + (/NFL|CFB|NCAAF/.test(r.sport) ? 7 : 2)*24*H; ms = [...(known.get(k)||[])].filter(t=>t >= from && t < to).sort((a, b)=>a-b)[0] || 0; }
    return {id: k+'|'+(ms ? etDay(ms) : r.date), g: gameKey(g), sport: r.sport, ms, day: ms ? etDay(ms) : r.date}; };
}
/* -> {money, entries, games: [{id, g, sport, ms, day, money, players, teams: {team: money}}], players, noOwn}
   A player: {name, names, team, pos, game, money (entry fees riding on him), n (entries), cpt (entries with him at captain),
     share (% of the money on slates with his game), field (projected % of the field there, null = unknown),
     net (money above what the field's share would be; null = unknown), by: [{rec, share, n, of, cpt, field, name}]} */
function board(recs, extra){
  const find = gameIndex(recs, extra), games = new Map(), R = recs.map(r=>{
    const lm = r.lus.map(()=>({w:0, n:0})); let W = 0; for(const [, c, l] of r.en){ const f = r.cs[c].fee; W += f; lm[l].w += f; lm[l].n++; }
    const pw = r.pl.map(()=>({w:0, n:0, c:0})); r.lus.forEach((lu, l)=>new Set(lu).forEach(i=>{ pw[i].w += lm[l].w; pw[i].n += lm[l].n; if(r.sd && lu[0]===i) pw[i].c += lm[l].n; }));
    const gs = new Map(); for(const g of r.games){ const x = find(r, g.g); gs.set(g.g, x.id); if(!games.has(x.id)) games.set(x.id, {...x, money:0, players:[], teams:{}}); const y = games.get(x.id); y.money += W; if(!y.ms) y.ms = x.ms; }
    return {W, N: r.en.length, pw, gs, ids: new Set(gs.values())}; });
  const players = people(recs).map(x=>{
    let id = ''; for(const a of x.at){ const g = R[a.r].gs.get(recs[a.r].pl[a.i].g); if(g){ id = g; break; } }
    const here = new Map(); for(const a of x.at) here.set(a.r, a.i);
    const p = {name: x.name, names: x.names, sport: x.sport, team: x.team, pos: x.def ? 'DST' : x.pos, game: id, money:0, n:0, cpt:0, by:[]};
    let base = 0, baseN = 0, oB = 0, oW = 0, oM = 0;
    recs.forEach((r, ri)=>{ const i = here.get(ri); if(i==null && !(id && R[ri].ids.has(id))) return;
      const q = i==null ? {w:0, n:0, c:0} : R[ri].pw[i], f = r.own ? (i==null ? 0 : r.pl[i].o||0) : null, W = R[ri].W, N = R[ri].N;
      p.money += q.w; p.n += q.n; p.cpt += q.c; base += W; baseN += N;
      if(f!=null){ oB += W || N; oW += (W || N)*f/100; oM += W ? q.w - W*f/100 : 0; }
      p.by.push({rec: r, share: W ? q.w/W*100 : q.n/N*100, n: q.n, of: N, cpt: q.c, field: f, name: i==null ? '' : r.pl[i].n}); });
    p.share = base ? p.money/base*100 : baseN ? p.n/baseN*100 : 0; p.of = baseN; p.field = oB ? oW/oB*100 : null; p.net = oB ? oM : null;
    return p; });
  for(const p of players){ const g = games.get(p.game); if(!g) continue; g.players.push(p); if(p.team) g.teams[p.team] = (g.teams[p.team]||0) + p.money; }
  return {money: R.reduce((a, r)=>a+r.W, 0), entries: R.reduce((a, r)=>a+r.N, 0), players, noOwn: recs.filter(r=>!r.own),
    games: [...games.values()].sort((a, b)=>(a.ms||9e15)-(b.ms||9e15) || (a.id < b.id ? -1 : 1))};
}
/* Lists: root for = most money above the field ('net') or most money ('money'); root against = popular with the field,
   and you have at least 8 points less. */
const rootFor = (players, by) => players.filter(p=>p.n > 0 && (by==='money' || p.net==null || p.net > 0)).sort((a, b)=>by==='money' ? b.money-a.money || b.n-a.n : (b.net==null ? -1e9 : b.net)-(a.net==null ? -1e9 : a.net) || b.money-a.money);
const rootAgainst = players => players.filter(p=>p.field!=null && p.field - p.share >= 8 && p.net < 0).sort((a, b)=>a.net-b.net);

// ---------- storage ----------
let dbp = null;
const db = () => dbp ||= new Promise((ok, bad)=>{ const q = indexedDB.open('dfsRooting', 1); q.onupgradeneeded = ()=>q.result.createObjectStore('s'); q.onsuccess = ()=>ok(q.result); q.onerror = ()=>bad(q.error); });
async function tx(mode, fn){ const d = await db(); return new Promise((ok, bad)=>{ const t = d.transaction('s', mode), out = fn(t.objectStore('s')); t.oncomplete = ()=>ok(out && out.v); t.onerror = t.onabort = ()=>bad(t.error); }); }
const load = async () => { try{ return mergeStores(await tx('readonly', st=>{ const o = {}, q = st.get('store'); q.onsuccess = ()=>{ o.v = q.result; }; return o; }) || {}, {}, Date.now()); }catch(e){ return {recs: [], gone: {}}; } };
/* Read, merge and write in one transaction, so two open tabs can't lose each other's slates */
const mergeIn = add => tx('readwrite', st=>{ const o = {}, q = st.get('store'); q.onsuccess = ()=>{ o.v = mergeStores(q.result||{}, add, Date.now()); st.put(o.v, 'store'); }; return o; });
const zip = async t => { const b = new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); let s = ''; for(let i=0;i<b.length;i+=0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i+0x8000)); return btoa(s); };
const unzip = async s => new Response(new Blob([Uint8Array.from(atob(s), c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const sig = s => JSON.stringify([s.recs, Object.entries(s.gone||{}).sort()]);
/* Bring both sides together. -> 'off' (no History sync here), 'ok' or an error message. */
let chain = Promise.resolve();
function sync(){ return chain = chain.then(async ()=>{
  const S = root.SettingsSync; if(!S || !S.configured()) return 'off';
  try{
    for(let i=0;i<3;i++){
      const r = await S.pull(NAME), remote = r && r.value && r.value.gz ? JSON.parse(await unzip(r.value.gz)) : {recs: [], gone: {}};
      const all = await mergeIn(remote); if(r ? sig(all)===sig(remote) : !all.recs.length) return 'ok';
      if(await S.push(NAME, {gz: await zip(JSON.stringify(all))}, Math.max(Date.now(), (r ? r.at : 0)+1))) return 'ok';
    }
    return 'Couldn\'t save to your History repo.';
  }catch(e){ return e.message; } }); }
/* Save one file's lineups here, then send them on. Resolves once it's saved in this browser. */
async function save(o){ let locks = o.locks; if(!locks) try{ locks = JSON.parse(localStorage.getItem('slates')||'{}'); }catch(e){}
  const rec = build({...o, locks}); await mergeIn({recs: [rec]}); sync(); return rec; }
const addRec = async rec => { await mergeIn({recs: [rec]}); return rec; };
async function remove(key){ await mergeIn({gone: {[key]: Date.now()}}); return sync(); }
/* For the pickers: field ownership by player ID, worked out from the pool's summed Own column (null when it can't be) */
function poolOwn(pool, ent){ const SS = root.SsScoreCore; if(!SS || !pool) return null; try{ const key = PC.identity(pool, ent).key, own = SS.poolOwn(pool, key); return own && ((id, c)=>own(key(id), c)); }catch(e){ return null; } }

const api = {team, gameKey, nameKey, people, playerList, readLineups, build, savantOpt, rebuild, gameIndex, addRec, label, mergeRec, mergeStores, lastMs, etDay, board, rootFor, rootAgainst, load, save, remove, sync, poolOwn};
if(isNode) module.exports = api;
else { root.Rooting = api; setTimeout(()=>load().then(s=>{ if(s.recs.length || document.body.dataset.rooting) sync().then(m=>root.dispatchEvent(new CustomEvent('rooting-synced', {detail: m}))); }), 1500); }
})(typeof window!=='undefined' ? window : globalThis);
