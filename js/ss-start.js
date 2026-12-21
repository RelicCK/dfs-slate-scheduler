/* Start a slate from a Sim Savant file (Slate Locks page).
   Drop a Sim Savant lineup pool or projections export. The player IDs in a DraftKings export are DraftKings
   "draftable" IDs, which are unique to one draft group (slate), so the page asks DraftKings' public API
   (api.draftkings.com answers browser pages directly) which upcoming draft group holds them. The card then links
   straight to that slate's entries download, waits for the downloaded file, and hands both files to the Picker.
   FanDuel IDs carry the FD slate ID (137384-57439), but FD's API needs a login, so FD cards only link to FD.
   Starts live in localStorage "ssStarts" (this device); the Sim Savant files wait in IndexedDB "dfsStart". */
(function(root){
'use strict';
const API = 'https://api.draftkings.com/draftgroups/v1/';
const DK_ENTRIES = dg => 'https://www.draftkings.com/bulkentryedit/getentriescsv?draftGroupId=' + encodeURIComponent(dg);
const DK_EDIT = 'https://www.draftkings.com/lineup/upload';
const FD_UPCOMING = 'https://www.fanduel.com/upcoming';
const SPORTS = ['WNBA','NBA','NFL','NHL','MLB','CFB','CBB','PGA','GOLF','NASCAR','MMA','SOC','SOCCER','LOL','CS','TEN','F1'];

function splitLine(line){ // enough CSV for header/ID columns (Sim Savant quotes nothing we need)
  const out = []; let f = '', q = false;
  for(let i=0;i<line.length;i++){ const c = line[i];
    if(q){ if(c==='"'){ if(line[i+1]==='"'){ f+='"'; i++; } else q = false; } else f += c; }
    else if(c==='"') q = true; else if(c===','){ out.push(f); f=''; } else f += c; }
  out.push(f); return out.map(x=>x.trim());
}

/* 'pool' (lineup pool with Top 1%), 'proj' (projections with DFS ID) or null */
function sniff(text){
  const h = String(text||'').replace(/^﻿/,'').split(/\r?\n/,1)[0] || '';
  if(/Entry ID|entry_id/i.test(h)) return null;
  if(/(^|,)\s*"?Top 1%/i.test(h) && /(^|,)\s*"?Proj"?\s*,/i.test(h) && /^\s*"?[A-Z]{1,7}\d?"?\s*,/i.test(h)) return 'pool';
  if(/(^|,)\s*"?DFS ID"?\s*(,|$)/i.test(h)) return 'proj';
  return null;
}

/* Player IDs of a Sim Savant file: {site, ids, fdSlate, showdown} */
function readIds(text){
  const kind = sniff(text); if(!kind) return null;
  const lines = String(text).replace(/^﻿/,'').split(/\r?\n/);
  const h = splitLine(lines[0]);
  let cols;
  if(kind==='pool'){ let iProj = h.findIndex(x=>/^proj/i.test(x)); if(iProj<0) iProj = h.findIndex(x=>/^top\s*1/i.test(x)); cols = [...Array(Math.max(iProj,0)).keys()]; }
  else cols = [h.findIndex(x=>/^dfs id$/i.test(x))];
  const showdown = kind==='pool' ? /^(CPT|MVP|CAPTAIN)$/i.test(h[0]||'') : h.some(x=>/^(CPT|MVP) (Proj|Own|Salary)$/i.test(x));
  const ids = new Set();
  for(let r=1; r<lines.length && r<5000; r++){
    if(!lines[r]) continue; const x = splitLine(lines[r]);
    for(const j of cols){ const v = (x[j]||'').trim(); if(v) ids.add(v); }
  }
  const list = [...ids].filter(v=>/^\d{5,}$|^\d+-\d+$/.test(v));
  if(list.length < 5) return null;
  const fd = list.filter(v=>/^\d+-\d+$/.test(v));
  if(fd.length > list.length/2){
    const cnt = {}; for(const v of fd){ const s = v.split('-')[0]; cnt[s] = (cnt[s]||0)+1; }
    const fdSlate = Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0][0];
    return {kind, site:'FD', ids: fd, fdSlate, showdown};
  }
  return {kind, site:'DK', ids: list.filter(v=>/^\d+$/.test(v)).map(Number), showdown};
}

function sportHint(name){
  const up = String(name||'').toUpperCase();
  for(const s of SPORTS) if(new RegExp('(^|[^A-Z])'+s+'([^A-Z]|$)').test(up)) return s==='SOCCER' ? 'SOC' : s==='GOLF' ? 'PGA' : s;
  return '';
}

/* Which draft group holds these IDs. api = {groups: ()=>[draftGroup], draftables: dg=>[draftableId]} */
async function findGroup(info, hint, api, now){
  now = now || Date.now();
  const all = await api.groups();
  const sample = info.ids.slice(0, 60);
  const want = Math.max(1, Math.ceil(sample.length * 0.8));
  const cands = all.filter(g=>{ const t = Date.parse(g.minStartTime); return t > now - 18*3600e3 && t < now + 5*86400e3; });
  const sportOf = g => (g.contestType && g.contestType.sport) || '';
  const nGames = g => (g.games || []).length;
  const score = g => (hint && sportOf(g)===hint ? 0 : 4) + (info.showdown === (nGames(g)===1) ? 0 : 2) + (/madden|sit & go|tourn/i.test(g.startTimeSuffix||'') ? 1 : 0);
  cands.sort((a,b)=>score(a)-score(b) || Date.parse(a.minStartTime)-Date.parse(b.minStartTime));
  for(let i=0; i<cands.length; i+=6){
    const batch = cands.slice(i, i+6);
    const res = await Promise.all(batch.map(async g=>{ try{ const ids = new Set(await api.draftables(g.draftGroupId)); return sample.filter(x=>ids.has(x)).length; }catch(e){ return 0; } }));
    const j = res.findIndex(n=>n >= want);
    if(j >= 0) return batch[j];
  }
  return null;
}

const liveApi = (()=>{ let groups = null; const dr = {};
  const me = {
    groups: async ()=> groups ||= (async ()=>{ const r = await fetch(API); if(!r.ok) throw new Error('DraftKings answered '+r.status); return (await r.json()).draftGroups || []; })().catch(e=>{ groups = null; throw e; }),
    draftables: async dg => dr[dg] ||= (async ()=>{ const r = await fetch(API+'draftgroups/'+dg+'/draftables'); if(!r.ok) throw new Error('draftables '+r.status); const j = await r.json();
      dr[dg+'_games'] = (j.competitions||[]).map(c=>({away: c.awayTeam && c.awayTeam.abbreviation, home: c.homeTeam && c.homeTeam.abbreviation, ms: Date.parse(c.startTime)}));
      dr[dg+'_names'] = new Map((j.draftables||[]).filter(d=>d.displayName).map(d=>[String(d.draftableId), d.displayName]));
      return (j.draftables||[]).map(d=>d.draftableId); })(),
    names: async dg => { await me.draftables(dg); return dr[dg+'_names'] || new Map(); },
    games: dg => dr[dg+'_games'] || []
  };
  return me;
})();

/* Player names for DraftKings draftable IDs (a pool or entries file without a player list): find the draft group
   holding them on DK's public API, then read its draftables. Returns Map id -> name (empty if not found). */
async function dkNames(ids, showdown, hint, api, now){
  api = api || liveApi;
  const nums = [...new Set(ids.filter(v=>/^\d+$/.test(String(v))).map(Number))];
  if(!nums.length) return new Map();
  const g = await findGroup({ids: nums, showdown: !!showdown}, hint || '', api, now);
  return g ? await api.names(g.draftGroupId) : new Map();
}

/* DraftKings player (draftable) IDs from a DK entries file's player list: {ids, showdown} or null */
function entriesIds(text){
  const lines = String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/);
  const showdown = /(^|,)\s*"?CPT"?\s*(,|$)/.test(lines[0]||'');
  let col = -1; const ids = [];
  for(const line of lines){
    const x = splitLine(line);
    if(col < 0){ const j = x.findIndex((v,i)=>v==='ID' && x.includes('Name + ID')); if(j >= 0) col = j; continue; }
    const v = (x[col]||'').trim(); if(/^\d{5,}$/.test(v)) ids.push(Number(v));
  }
  return ids.length >= 2 ? {ids: [...new Set(ids)], showdown} : null;
}

/* The DK draft group of a Slate Locks slate (for its entries download link).
   s = {sport, type, games:[{label:'PHI@ORL', ms}]}; text = the slate's entries file if this device has it.
   Player IDs pin the draft group exactly; without them the slate's games and first start time are matched. */
async function slateGroup(s, text, api, now){
  api = api || liveApi; now = now || Date.now();
  const info = text ? entriesIds(text) : null;
  if(info) return await findGroup(info, s.sport||'', api, now);
  const showdown = /showdown/i.test(s.type||'');
  const want = (s.games||[]).filter(g=>g.ms && !g.started).map(g=>norm(g.label)).filter(Boolean);
  const first = Math.min(...(s.games||[]).filter(g=>g.ms && !g.started).map(g=>g.ms));
  if(!want.length || !isFinite(first)) return null;
  const sportOf = g => (g.contestType && g.contestType.sport) || '';
  const cands = (await api.groups()).filter(g=>(!s.sport || sportOf(g)===s.sport) && Date.parse(g.minStartTime)===first
    && (!(g.games||[]).length || ((g.games.length===1) === showdown)))
    .sort((a,b)=>(/\S/.test(a.startTimeSuffix||'') && !/@/.test(a.startTimeSuffix||'') ? 1 : 0) - (/\S/.test(b.startTimeSuffix||'') && !/@/.test(b.startTimeSuffix||'') ? 1 : 0));
  for(const g of cands){
    try{ await api.draftables(g.draftGroupId); }catch(e){ continue; }
    const have = new Set((api.games(g.draftGroupId)||[]).map(x=>norm((x.away||'')+'@'+(x.home||''))));
    if(have.size===want.length && want.every(w=>have.has(w))) return g;
  }
  return null;
}
const norm = v => String(v||'').toUpperCase().replace(/\s+/g,'');

/* Does an entries file belong to this start? DK: its player IDs; FD: the slate ID in the name or player IDs. */
function entriesMatch(st, name, text){
  if(st.site==='FD') return new RegExp('(^|[^0-9])'+st.fdSlate+'([^0-9]|$)').test(name||'') || String(text||'').includes(st.fdSlate+'-');
  const nums = new Set((String(text||'').match(/\b\d{6,9}\b/g) || []).map(Number));
  const s = st.sample || []; if(!s.length) return false;
  return s.filter(x=>nums.has(x)).length >= Math.ceil(s.length * 0.5);
}

// ---------- browser side ----------
const LSK = 'ssStarts';
const load = () => { try{ return JSON.parse(localStorage.getItem(LSK)||'[]'); }catch(e){ return []; } };
const store = a => { try{ localStorage.setItem(LSK, JSON.stringify(a)); }catch(e){} };
let dbp = null;
function db(){ return dbp ||= new Promise((res, rej)=>{ const q = indexedDB.open('dfsStart', 1); q.onupgradeneeded = ()=>q.result.createObjectStore('files'); q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error); }); }
async function putFile(k, v){ const d = await db(); return new Promise((res, rej)=>{ const t = d.transaction('files','readwrite'); t.objectStore('files').put(v, k); t.oncomplete = res; t.onerror = ()=>rej(t.error); }); }
async function getFile(k){ const d = await db(); return new Promise((res, rej)=>{ const q = d.transaction('files').objectStore('files').get(k); q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error); }); }
async function delFiles(key){ try{ const d = await db(); const t = d.transaction('files','readwrite'); for(const k of ['pool','proj']) t.objectStore('files').delete(key+'|'+k); }catch(e){} }

const TZ = 'America/New_York';
const fmtT = ms => new Date(ms).toLocaleTimeString('en-US',{timeZone:TZ, hour:'numeric', minute:'2-digit'});
const fmtDay = ms => new Date(ms).toLocaleDateString('en-US',{timeZone:TZ, weekday:'short'});
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function prune(a){ const now = Date.now(); return a.filter(s=>(s.start ? s.start > now - 36*3600e3 : true) && s.at > now - 4*86400e3); }

let onChange = ()=>{};
async function add(name, text){
  const info = readIds(text);
  if(!info || !info.ids.length) return {ok:false, msg: name+': no player IDs found in this Sim Savant file'};
  let a = prune(load());
  const hint = sportHint(name);
  let st;
  if(info.site==='FD'){
    const key = 'FD|'+info.fdSlate;
    st = a.find(x=>x.key===key) || {key, site:'FD', fdSlate: info.fdSlate, sport: hint, type: info.showdown ? 'Showdown' : 'Classic', at: Date.now(), state:'found'};
    a = a.filter(x=>x.key!==key);
  } else {
    st = a.find(x=>x.site==='DK' && x.sample && x.sample.filter(v=>info.ids.includes(v)).length >= Math.ceil(x.sample.length*0.8));
    if(!st){
      st = {key:'DK|pending|'+Date.now()+Math.random().toString(36).slice(2,6), site:'DK', sport: hint, type: info.showdown ? 'Showdown' : 'Classic', at: Date.now(), state:'looking', sample: info.ids.slice(0,60)};
      const pk = st.key;
      a.unshift(st); store(a); onChange();
      try{
        const g = await findGroup(info, hint, liveApi);
        if(g){
          const games = liveApi.games(g.draftGroupId);
          Object.assign(st, {key:'DK|'+g.draftGroupId, dg:g.draftGroupId, sport:(g.contestType&&g.contestType.sport)||hint, start: Date.parse(g.minStartTime),
            suffix: (g.startTimeSuffix||'').trim().replace(/^\(|\)$/g,''), games: games.map(x=>x.away+' @ '+x.home), state:'found'});
        } else st.state = 'notfound';
      }catch(e){ st.state = 'error'; st.err = e.message; }
      a = prune(load()).filter(x=>x.key!==pk);
      // the same slate started twice (pool and projections dropped together): keep one card
      const dup = a.find(x=>x.key===st.key); if(dup){ st.files = Object.assign({}, dup.files); if(dup.ent) st.ent = dup.ent; a = a.filter(x=>x!==dup); }
    } else a = a.filter(x=>x!==st);
  }
  st.files = Object.assign({}, st.files, {[info.kind]: name});
  try{ await putFile(st.key+'|'+info.kind, {name, text}); }catch(e){}
  // an entries file you already added counts
  if(!st.ent){ try{ const f = (JSON.parse(localStorage.getItem('entryFiles')||'[]')).find(f=>entriesMatch(st, f.name, f.text)); if(f) st.ent = f.name; }catch(e){} }
  a.unshift(st); store(a); onChange();
  if(!st.ent) syncedEntries();
  const what = st.site==='FD' ? 'FanDuel slate '+st.fdSlate : st.state==='found' ? 'DraftKings '+st.sport+' '+st.type+' '+label(st) : 'a DraftKings slate (not found yet)';
  return {ok: st.state==='found', msg: 'Sim Savant file '+name+': '+what};
}

function label(st){
  if(st.site==='FD') return 'slate '+st.fdSlate;
  const g = st.games || [];
  const when = st.start ? fmtDay(st.start)+' '+fmtT(st.start) : '';
  if(g.length===1) return g[0]+(when ? ' · '+when : '');
  return (g.length ? g.length+' games' : '')+(st.suffix ? ' ('+st.suffix+')' : '')+(when ? ' from '+when : '');
}

/* An entries file was added on Slate Locks: tick off the start it belongs to */
function entriesAdded(name, text){
  const a = load(); let hit = 0;
  for(const st of a) if(!st.ent && st.state==='found' && entriesMatch(st, name, text)){ st.ent = name; st.entAt = Date.now(); hit++; }
  if(hit){ store(a); onChange(); }
  return hit;
}

/* Start cards still waiting for entries: look through the files added on your other machines (sync repo) */
let looking = false;
async function syncedEntries(){
  if(looking || !root.EntrySync || !root.EntrySync.configured() || !load().some(s=>!s.ent && s.state==='found')) return;
  looking = true;
  try{ for(const f of await root.EntrySync.remoteFiles([])) entriesAdded(f.name, f.text); }catch(e){ console.warn('Synced entries lookup failed:', e.message); }
  finally{ looking = false; }
}

function remove(key){ store(load().filter(x=>x.key!==key)); delFiles(key); onChange(); }

function render(el, pickFile){
  const a = prune(load()); store(a);
  el.hidden = !a.length; if(!a.length){ el.innerHTML = ''; return; }
  el.innerHTML = '<div class="slate-h"><strong>Start from Sim Savant</strong><span class="muted small">'+a.filter(x=>x.ent).length+' of '+a.length+' done</span></div>' + a.map(st=>{
    const head = '<div class="ssh"><span class="pill '+st.site+'">'+st.site+'</span> <strong>'+esc(st.sport||'')+'</strong> <span class="pill type">'+esc(st.type||'')+'</span> <strong>'+esc(st.state==='found' ? label(st) : '')+'</strong>'
      + '<button class="x ssx" data-k="'+esc(st.key)+'" title="Remove" aria-label="Remove"><svg viewBox="0 0 16 16" width="12" height="12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>';
    const files = '<div class="small muted">Sim Savant: '+esc(Object.values(st.files||{}).join(', '))+'</div>';
    let body;
    if(st.state==='looking') body = '<div class="small muted">Finding this slate on DraftKings…</div>';
    else if(st.state!=='found') body = '<div class="small warn">'+(st.state==='error' ? 'Couldn\'t reach DraftKings ('+esc(st.err)+').' : 'No upcoming DraftKings slate has these players. It may have locked already, or it isn\'t posted yet.')+'</div>'
      + '<div class="row ssbtns"><a class="btn" href="'+DK_EDIT+'" target="_blank" rel="noopener">Open DK Edit Entries</a><button class="ssup" data-k="'+esc(st.key)+'">Upload entries</button></div>';
    else if(st.ent) body = '<div class="row ssbtns"><span class="okdone">✓ Entries added</span> <span class="small muted">'+esc(st.ent)+'</span><a class="btn primary" href="picker.html?start='+encodeURIComponent(st.key)+'">Open in Picker</a></div>';
    else if(st.site==='FD') body = '<div class="row ssbtns"><a class="btn primary" href="'+FD_UPCOMING+'" target="_blank" rel="noopener">1. Download FD entries</a><button class="ssup" data-k="'+esc(st.key)+'">2. Upload it</button></div>'
      + '<div class="small muted">On FanDuel, open slate '+esc(st.fdSlate)+' under Upcoming and download its entries (edit entries) CSV.</div>';
    else body = '<div class="row ssbtns"><a class="btn primary" href="'+DK_ENTRIES(st.dg)+'" target="_blank" rel="noopener">1. Download DK entries</a><button class="ssup" data-k="'+esc(st.key)+'">2. Upload it</button></div>'
      + '<div class="small muted">One file has every contest you entered on this slate. Link not working? <a href="'+DK_EDIT+'" target="_blank" rel="noopener">Open DK Edit Entries</a> and pick this slate.</div>';
    return '<div class="ssrow'+(st.ent?' ssdone':'')+'">'+head+body+files+'</div>';
  }).join('');
  el.querySelectorAll('.ssx').forEach(b=>b.onclick = ()=>remove(b.dataset.k));
  el.querySelectorAll('.ssup').forEach(b=>b.onclick = ()=>pickFile());
}

const api = {sniff, readIds, sportHint, findGroup, dkNames, entriesMatch, entriesIds, slateGroup, label, DK_ENTRIES, DK_EDIT, FD_UPCOMING,
  add, entriesAdded, syncedEntries, render, remove, getFile, list: load, setOnChange: f=>{ onChange = f; }};
if(typeof module!=='undefined' && module.exports) module.exports = api;
root.SSStart = api;
})(typeof window!=='undefined' ? window : globalThis);
