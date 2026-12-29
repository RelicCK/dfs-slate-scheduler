/* What DraftKings and FanDuel call a slate: "Night" on DraftKings, "After Hours" on FanDuel.

   DraftKings writes the name at the end of its contest names, so it comes straight from the entries file:
   "NBA $30K Zone [$10K to 1st] (Night)" is Night, no name at the end is the Main slate.
   FanDuel leaves the name out of its files. It comes from:
   1. the Sim Savant pool file added for the slate, which carries FanDuel's name (nba-fd-after-hours-2026-12-29.csv)
   2. until there is one, FanDuel's pattern: which of that day's games the slate has (guessFD). Checked against the 61
      FanDuel slates of Dec 1-28, 2026 with a pool file (tests/slate-names-tests.js). When the pattern doesn't settle it: no name.
   Showdown, single game and tiers slates have no name; their matchup already says it.
*/
(function(root){
'use strict';
const TZ = 'America/New_York';
const TEAM = new Set(['NFL','NBA','WNBA','NHL','MLB','CFB','CBB','SOC','EPL','CFL']);
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const list = c => Array.isArray(c) ? c : Object.values(c||{});
const single = s => /showdown|single|tier|captain/i.test(s.type||s.format||'') || (s.games||[]).length===1;

const CUT = 60; // synced copies cut contest names to this length, which can take the name off the end
/* "NBA $30K Zone [$10K to 1st] (Night)" -> "Night"; '' = no name on it, null = can't tell */
function suffix(name){
  const n = String(name||'').trim(); if(!n) return null;
  const all = [...n.matchAll(/\(([^()]*)\)/g)].map(m=>m[1].trim());
  const good = all.filter(x=>x && x.length <= 24 && /^[\w .&'\/+-]+$/.test(x) && !/\bwins?\b|winner|\bmax\b|entry|entries|\bvs\.?\b|\b1st\b/i.test(x));
  return good.length ? good[good.length-1] : n.length >= CUT ? null : '';
}
function dkName(s){
  const n = new Map();
  for(const c of list(s.contests)){ const x = suffix(c && c.name); if(x!=null) n.set(x, (n.get(x)||0)+1); }
  if(!n.size) return '';
  const top = [...n].sort((a,b)=>b[1]-a[1])[0][0];
  return top || (TEAM.has(s.sport) ? 'Main' : '');
}

const ROMAN = /^(i|ii|iii|iv)$/i, DAY = /^(sun|mon|tue|wed|thu|fri|sat|snf|mnf|tnf)$/i;
/* "nba-fd-after-hours-2026-12-29 (1).csv" -> "After Hours" */
function poolLabel(file){
  const m = /^[a-z0-9]+-fd-(.+?)-\d{4}-\d{2}-\d{2}/i.exec(String(file||'')); if(!m || /(^|-)(at|vs)(-|$)/i.test(m[1])) return '';
  const w = m[1].split('-'); let out = '';
  w.forEach((x, i)=>{
    const t = ROMAN.test(x) || /^(snf|mnf|tnf)$/i.test(x) ? x.toUpperCase() : /^superflex$/i.test(x) ? 'SuperFlex' : /^\d/.test(x) ? x.toLowerCase() : x[0] ? x[0].toUpperCase()+x.slice(1).toLowerCase() : '';
    out += (i ? (DAY.test(x) && DAY.test(w[i-1]) ? '-' : ' ') : '')+t;
  });
  return out.length <= 24 ? out : '';
}

const at = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:TZ, weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date(ms)).map(x=>[x.type, x.value]));
  return {d: p.weekday, h: +p.hour + (+p.minute)/60}; };
/* FanDuel's name from the pattern of its slates. s.games need start times; day = start times (ms) of every game of that
   sport on the slate's day. '' when it isn't clear. */
function guessFD(s, day){
  const gs = (s.games||[]).map(g=>g.ms);
  if(gs.length < 2 || gs.some(x=>!x) || !day || !day.length) return '';
  const t = gs.slice().sort((a,b)=>a-b).map(at), D = day.slice().sort((a,b)=>a-b).map(at);
  const d0 = t[0].d, d1 = t[t.length-1].d, h0 = t[0].h, h1 = t[t.length-1].h, first = h0 <= D[0].h;
  if(s.sport==='NFL'){
    if(d0!==d1){
      if(t.length===2 && d0==='Mon' && d1==='Thu') return 'MNF-TNF';
      if(d0==='Sun' && d1==='Mon') return h0 >= 19 ? 'SNF-MNF' : h0 >= 15 ? 'Late Sun-Mon' : 'Sun-Mon';
      return first ? d0+'-'+d1 : '';
    }
    if(d0!=='Sun') return first ? d0+' Main' : 'Late '+d0;
    if(h1 >= 19) return '';
    if(h0 >= 15) return '4pm Only';
    return h1 >= 15 || !D.some(x=>x.h >= 15 && x.h < 19) ? 'Main' : '1pm Only';
  }
  if(d0!==d1) return '';
  if(s.sport==='CFB') return first ? d0+' Main' : '';
  if(!['NBA','NHL'].includes(s.sport)) return '';
  const eve = D.filter(x=>x.h >= 17), last = D[D.length-1].h;
  if(h0 < 17) return h1 < 18 && last > h1 && D[0].h < h0+3 ? 'Early Only' : '';
  if(!eve.length) return '';
  if(h0 <= eve[0].h || t.length >= 0.75*eve.length) return 'Main';
  if(h1 >= last && (h0 >= 21 || h1 > h0)) return 'After Hours';
  if(h0 <= 19) return 'Main';
  // a second Express when 7:30 games already make a first one
  return h0 >= 20 && eve[0].h < 19.5 && D.filter(x=>x.h===19.5).length > 1 ? 'Express II' : 'Express';
}

/* The slate's name, '' when there is none. s: a Slate Locks slate or a contest ledger slate.
   o.pools: Sim Savant pool file names added for it, o.day: start times of that day's games */
function nameOf(s, o){
  if(!s || single(s)) return '';
  if(s.site==='DK') return dkName(s);
  if(s.site!=='FD') return '';
  for(const f of (o && o.pools) || []){ const n = poolLabel(f); if(n) return n; }
  return guessFD(s, (o && o.day) || s.day);
}
/* Pool file names of a contest ledger slate */
const poolsOf = r => ['sv_pool','sv_pool0','pool'].map(k=>r && r.files && r.files[k] && r.files[k].name).filter(Boolean);
/* FanDuel slate ID -> pool file names, from the contest ledger's slates */
function fdPools(slates){
  const out = {};
  for(const r of Object.values(slates||{})) if(r && r.site==='FD'){
    const id = Object.keys(r.contests||{}).map(x=>(/^(\d+)-\d+$/.exec(x)||[])[1]).find(Boolean), p = poolsOf(r);
    if(id && p.length) out[id] = (out[id]||[]).concat(p);
  }
  return out;
}
const local = k => { try{ return JSON.parse(root.localStorage.getItem(k)||'{}') || {}; }catch(e){ return {}; } };
/* The name of a contest ledger slate. locks: Slate Locks' slates, which know the start times FanDuel files lack */
function ofLedger(r, locks){
  if(!r || r.site!=='FD') return nameOf(r);
  const n = nameOf(r, {pools: poolsOf(r)}); if(n || single(r)) return n;
  const id = Object.keys(r.contests||{}).map(x=>(/^(\d+)-\d+$/.exec(x)||[])[1]).find(Boolean), s = id && (locks || local('slates'))['FD|'+id];
  return s ? nameOf(s) : '';
}
const withName = (name, text) => name ? name+' · '+text : text;

const api = {suffix, dkName, poolLabel, guessFD, nameOf, poolsOf, fdPools, ofLedger, withName};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.SlateNames = api;
})(typeof window!=='undefined' ? window : globalThis);
