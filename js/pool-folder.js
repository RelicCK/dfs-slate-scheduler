/* Pool folder (computer, Chrome / Edge) for the Savant Score Picker: watch the folder you export Sim Savant pools to and
   keep each slate's DK / FD upload file in it, under "Ready to upload/<slate date>/".

   Only files you exported yourself are read; nothing here talks to Sim Savant, DraftKings or FanDuel. Pool files are never
   changed. The only file ever deleted is an upload file this page wrote itself, still exactly as written, when another
   device used a newer pool for that slate.
   The folder handle, a token for it and the pool files already taken live in IndexedDB "dfsPoolFolder" (this browser only).
   Both Slate Locks (through a hidden copy of the Picker) and the Picker itself can do the work. One of them does it at a
   time (Web Lock "dfsPoolFolder"); the others wait and read the folder's state again when it's their turn.

   Also here (no DOM): when a slate first locks, and which device used the newest pool of a slate (settings/pool-files.json
   in the History repo: contest IDs, pool time and a fingerprint, no lineups). */
(function(root){
'use strict';
const EVERY = 4000, OUT = 'Ready to upload', KEEP_MS = 12*3600e3;
const isCandidate = name => /\.csv$/i.test(name) && !/^\./.test(name);
/* Files this site made itself: "... upload.csv" and "NOT FOR UPLOAD ...", also a browser's copies like "... upload (1).csv".
   DK's and FD's own entries files are named DKEntries... and FanDuel-...-entries-upload-template.csv. */
const isOurs = name => / upload( ?\(\d+\)| - Copy)*\.csv$/i.test(name) || /^NOT FOR UPLOAD /.test(name);
/* Late swap output some other tool saves: "dk-entries-swapped.csv", "fd-entries-swapped (1).csv". It holds lineups after a swap,
   so it's never a slate's entries file. */
const isSwap = name => /(^|[-_ ])entries-swapped( ?\(\d+\)| - Copy)*\.csv$/i.test(name);
const fileKey = f => f.name+'|'+f.size+'|'+f.lastModified;

/* Pool files not taken yet, oldest first (so the newest pool of a slate is taken last). isPool(text) tells a pool from other files.
   other = files that aren't pools, told once: {name, text, file, entries: true for a DK / FD entries file}. */
async function newPools(files, seen, isPool, now=Date.now()){
  const out = [], other = [], here = new Set(); let changed = false;
  for(const f of files){
    if(!isCandidate(f.name) || !f.size) continue;
    const k = fileKey(f); here.add(k);
    if(seen[k] || now - f.lastModified > KEEP_MS) continue;
    const t = await f.text(); if(isPool(t)) out.push(f); else { const quiet = isOurs(f.name) || isSwap(f.name), entries = /entry[ _]id/i.test(t.slice(0, 200)); seen[k] = entries && !quiet ? 'e' : 1; changed = true; if(!quiet) other.push({name: f.name, text: t, file: f, entries}); }
  }
  for(const k of Object.keys(seen)) if(!here.has(k)){ delete seen[k]; changed = true; }
  return {pools: out.sort((a,b)=>a.lastModified-b.lastModified), other, changed};
}

// ---------- when a slate first locks ----------
function etMs(y, mo, d, h, mi){ // New York wall time -> ms
  const guess = Date.UTC(y, mo-1, d, h, mi), wall = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', hourCycle:'h23', year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'numeric'}).formatToParts(new Date(ms)).map(x=>[x.type, +x.value])); return Date.UTC(p.year, p.month-1, p.day, p.hour, p.minute); };
  let ms = guess + (guess - wall(guess)); ms += guess - wall(ms); return ms; }
const etDate = ms => new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date(ms));
/* DraftKings: the entries file lists every game's time; FanDuel: Slate Locks' times (locks = its saved slates).
   0 = unknown. A file saved after the first game started marks players (LOCKED), whatever times it still lists. */
function firstLock(entText, ids, locks){
  const S = root.Soccer, t = S && S.atGames ? S.atGames(entText) : String(entText||''); let min = Infinity, m;
  if(/\(LOCKED\)/.test(t)) return 1;
  const re = /\b[A-Z0-9]{2,5}@[A-Z0-9]{2,5}\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)/g, done = new Set();
  while((m = re.exec(t))){ const k = m.slice(1).join(); if(done.has(k)) continue; done.add(k); min = Math.min(min, etMs(+m[3], +m[1], +m[2], +m[4]%12 + (m[6]==='PM' ? 12 : 0), +m[5])); }
  const fd = /^(\d+)-\d+$/.exec(String((ids||[])[0]||'')), s = fd && (locks||{})['FD|'+fd[1]];
  for(const g of (s && s.games) || []) if(g && g.ms) min = Math.min(min, g.ms);
  return min===Infinity ? 0 : min;
}

// ---------- which device used the newest pool ----------
/* rec = {c: [contest IDs], h: pool fingerprint, pa: pool time, at: when these lineups were first made, u: when this was written,
   l: lineups fingerprint, d: device id, n: device name, m: 1 = made by hand in the Picker, f: when you chose this pool over a
   newer one, p: [[h, pa]] every pool seen for the slate}. One per slate and device. */
const stamp = r => r.u || r.at;
const shares = (a, b) => { const s = new Set(a); return b.some(x=>s.has(x)); };
function mergeRecs(a, b, now=Date.now()){
  const out = [];
  for(const r of [...(a||[]), ...(b||[])].filter(r=>r && Array.isArray(r.c) && stamp(r) > now-2*KEEP_MS).sort((x,y)=>stamp(y)-stamp(x)))
    if(!out.some(o=>o.d===r.d && shares(o.c, r.c))) out.push(r);
  return out;
}
/* When each pool of a slate was first seen on any device. A phone may give a file the time you chose it instead of the time you
   exported it, and an old pool can come back later by mistake: its first time counts. */
function poolTimes(recs, c){
  const T = new Map(), add = (h, pa) => { if(h && pa && !(T.get(h) <= pa)) T.set(h, pa); };
  for(const r of recs||[]) if(shares(r.c, c)){ add(r.h, r.pa); for(const [h, pa] of r.p||[]) add(h, pa); }
  return T;
}
const timeOf = (T, r) => Math.max(r.f||0, Math.min(T.get(r.h)||Infinity, r.pa||Infinity)); // how new a record's file counts as
/* The newer file another device has for this slate, else null: a newer pool, or the same pool changed by hand or chosen there
   since. me = {c, h, pa, d, l, f} */
function newerElsewhere(recs, me){
  const T = poolTimes(recs, me.c), own = timeOf(T, me);
  const best = (recs||[]).filter(r=>shares(r.c, me.c) && r.d!==me.d && (r.h!==me.h || ((r.m || r.f) && r.l!==me.l))).map(r=>({...r, pa: timeOf(T, r)})).sort((x,y)=>y.pa-x.pa)[0];
  return best && best.pa > own ? best : null;
}
/* The record that counts for a slate: the one of its newest pool, then the newest lineups. Or null */
function current(recs, c){
  c = (c||[]).map(String); const l = (recs||[]).filter(r=>r && Array.isArray(r.c) && r.c.some(x=>c.includes(String(x)))), T = poolTimes(l, l.flatMap(r=>r.c));
  return l.sort((a,b)=>timeOf(T, b)-timeOf(T, a) || b.at-a.at)[0] || null;
}

/* What a page that just opened still has to look at again: entries files, as their slate may not be on Slate Locks yet */
const reopen = seen => { for(const k of Object.keys(seen)) if(seen[k]==='e') delete seen[k]; return seen; };

const api = {isOurs, isSwap, reopen, newPools, isCandidate, fileKey, etMs, etDate, firstLock, mergeRecs, newerElsewhere, poolTimes, timeOf, current, shares, stamp, OUT, KEEP_MS};
if(typeof module!=='undefined' && module.exports){ module.exports = api; return; }

// ---------- storage ----------
let dbp = null;
const db = () => dbp ||= new Promise((res, rej)=>{ const q = indexedDB.open('dfsPoolFolder', 1); q.onupgradeneeded = ()=>q.result.createObjectStore('kv'); q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error); });
async function kv(mode, f){ const d = await db(); return new Promise((res, rej)=>{ const t = d.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = ()=>res(q && q.result); t.onerror = t.onabort = ()=>rej(t.error); }); }
const get = k => kv('readonly', s=>s.get(k)), put = (k, v) => kv('readwrite', s=>s.put(v, k)), del = k => kv('readwrite', s=>s.delete(k));

// ---------- the folder ----------
const supported = () => typeof root.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined';
let dir = null, token = '', state = 'off', err = '', busy = false, seen = {}, hooks = null, worker = null, release = null;
// state: off (none chosen) | ask (the browser wants a tap to allow the folder again) | wait (another tab has it) | on
const set = (s, e='') => { if(s===state && e===err) return; state = s; err = e; hooks.paint(); };
const problem = e => { if(e.name==='NotAllowedError') set('ask'); else set(state, e.name==='NotFoundError' ? 'The folder was moved or deleted. Choose it again.' : e.message); };

async function tick(){
  if(state!=='on' || busy) return;
  busy = true; const d = dir;
  try{
    const files = [];
    for await(const h of d.values()) if(h.kind==='file' && isCandidate(h.name)){ try{ files.push(await h.getFile()); }catch(e){ /* still being written, or gone */ } }
    const r = await newPools(files, seen, hooks.isPool); if(d!==dir) return;
    if(r.other.length && hooks.other) hooks.other(r.other);
    if(r.pools.length){ await hooks.take(r.pools); for(const f of r.pools) seen[fileKey(f)] = 1; }
    if(r.pools.length || r.changed) await put('seen', seen);
    if(err) set('on');
    await hooks.make();
  }catch(e){ if(d===dir) problem(e); }finally{ busy = false; }
}
/* A page behind another tab only gets a timer once a minute; a worker's timer keeps its pace. */
function run(){
  if(release) return; set('wait');
  const go = async () => { // another tab may have changed the folder, or taken pools, while this one waited
    try{ dir = await get('dir') || null; seen = reopen(await get('seen') || {}); token = await get('token') || ''; }catch(e){}
    if(!dir) return set('off');
    if(await dir.queryPermission({mode:'readwrite'})!=='granted') return set('ask');
    await new Promise(done=>{ release = done; set('on'); hooks.paint(); tick(); }); };
  if(navigator.locks) navigator.locks.request('dfsPoolFolder', ()=>dir ? go() : null).catch(()=>{}); else go();
  if(!worker){ try{ worker = new Worker(URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${EVERY})`]))); worker.onmessage = tick; }catch(e){ worker = setInterval(tick, EVERY); } }
}
async function start(h){
  hooks = h; if(!supported()) return;
  try{
    dir = await get('dir') || null; if(!dir) return;
    seen = await get('seen') || {}; token = await get('token') || '';
    if(await dir.queryPermission({mode:'readwrite'})==='granted') run(); else set('ask');
  }catch(e){ console.warn('pool folder:', e.message); }
}
const chan = typeof BroadcastChannel==='function' ? new BroadcastChannel('dfsPoolFolder') : null, tell = () => chan && chan.postMessage(1);
if(chan) chan.onmessage = ()=>{ if(hooks && (state==='off' || state==='ask')) start(hooks); }; // chosen or allowed in another tab
const pick = () => root.showDirectoryPicker({id: 'dfs-pools', mode: 'readwrite', startIn: 'downloads'});
/* For Slate Locks, whose own click has to open the browser's question: allow the saved folder again */
async function grant(){ const d = dir || await get('dir'); return !!d && await d.requestPermission({mode:'readwrite'})==='granted'; }
async function choose(chosen){
  let d; try{ d = chosen || await root.showDirectoryPicker({id: 'dfs-pools', mode: 'readwrite', startIn: 'downloads'}); }
  catch(e){ if(e.name!=='AbortError') set(state, e.message); return; }
  dir = d; seen = {}; token = Math.random().toString(36).slice(2); err = '';
  try{ await put('dir', d); await put('seen', {}); await put('token', token); }catch(e){ console.warn('pool folder:', e.message); }
  tell(); if(release){ hooks.paint(); tick(); } else run();
}
async function allow(){ try{ if(await dir.requestPermission({mode:'readwrite'})==='granted'){ tell(); if(release){ set('on'); tick(); } else run(); } }catch(e){ set(state, e.message); } }
async function stop(){ dir = null; seen = {}; try{ await del('dir'); await del('seen'); await del('token'); }catch(e){} if(release){ release(); release = null; } set('off'); }

const day = async (date, create) => (await dir.getDirectoryHandle(OUT, {create})).getDirectoryHandle(date, {create});
async function write(date, name, csv){
  const h = await (await day(date, true)).getFileHandle(name, {create: true}), w = await h.createWritable();
  try{ await w.write(csv); await w.close(); }catch(e){ try{ await w.abort(); }catch(x){} throw e; }
}
/* Take back an upload file this page wrote, only when it's still exactly what was written */
async function takeBack(date, name, csv){
  try{ const d = await day(date, false), h = await d.getFileHandle(name); if(await (await h.getFile()).text()!==csv) return false; await d.removeEntry(name); return true; }
  catch(e){ if(e.name==='NotFoundError') return true; throw e; }
}

Object.assign(api, {supported, pick, grant, start, choose, allow, stop, tick, write, takeBack, state: ()=>state, error: ()=>err, on: ()=>state==='on', folder: ()=>dir ? dir.name : '', token: ()=>token});
root.PoolFolder = api;
})(typeof window!=='undefined' ? window : globalThis);
