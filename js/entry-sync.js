/* Entries files across devices, for the Lineup Picker.

   Slate Locks keeps every DraftKings / FanDuel entries file you add (localStorage "entryFiles", this device only),
   and the Picker matches the pool to one of them. On another device (or the iPhone home-screen app vs Safari,
   which have separate storage) those files weren't there, so the Picker asked for the file again.

   With Dupe Checker History sync set up (localStorage "dupeSync": a private repo + token), each entries file
   also goes to that repo:
     entries/index.json.gz      gzip JSON {format, version, files:[{name, hash, at, size}]}, newest first
     entries/<hash>.csv.gz      the raw file, gzip-compressed, named by the SHA-256 of its bytes
   Kept 7 days, newest 150 (a busy day is 15-20 files).

   Sending: a file waits in IndexedDB "dfsEntrySync" until it's in the repo, so leaving Slate Locks halfway through
   doesn't lose it: any page of this site that loads this script picks the sending up again.
   Reading: follow() is what every picker page uses. It looks through all synced files, newest first, keeps
   checking for a while when the slate's file isn't there yet, and says why when it can't look (no sync set up
   in this browser, token refused, no connection).
*/
(function(root){
'use strict';
const API = 'https://api.github.com', INDEX = 'entries/index.json.gz', FORMAT = 'dfs-entry-files', VERSION = 1;
const KEEP_MS = 7*86400e3, KEEP_N = 150, BATCH = 5, PARALLEL = 6;
const LS = {get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } }};
const cfg = () => { const c = LS.get('dupeSync', null); return c && c.token && c.repo ? c : null; };
const enc = t => new TextEncoder().encode(t);

// ---------- pure helpers (also used by tests) ----------
/* Add a file to the index list (newest first), drop duplicates by hash, then keep the last 7 days / newest 150. */
function addToIndex(files, f, now){
  const out = [f, ...(files||[]).filter(x=>x && x.hash!==f.hash)].sort((a,b)=>(b.at||0)-(a.at||0));
  return out.filter(x=>(x.at||0) > now-KEEP_MS).slice(0, KEEP_N);
}

// ---------- bytes ----------
async function sha(bytes){ const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); return [...h.slice(0,16)].map(b=>b.toString(16).padStart(2,'0')).join(''); }
async function gz(bytes){ return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
async function ungz(bytes){ return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
function b64(bytes){ let s = ''; for(let i=0;i<bytes.length;i+=0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i+0x8000)); return btoa(s); }
function unb64(s){ const bin = atob(s), out = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i] = bin.charCodeAt(i); return out; }

// ---------- GitHub ----------
/* A request that gets no answer (a phone that was in another app) ends after 30 seconds instead of never */
const limit = () => typeof AbortSignal!=='undefined' && AbortSignal.timeout ? AbortSignal.timeout(30e3) : undefined;
class GHError extends Error { constructor(status, msg){ super(msg); this.status = status; } }
async function gh(path, {method='GET', body, raw}={}){
  const c = cfg(); let r;
  try{ r = await fetch(API+path, {method, cache:'no-store', signal: limit(), body: body ? JSON.stringify(body) : undefined,
    headers: {Authorization: 'Bearer '+c.token, Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? {'Content-Type':'application/json'} : {})}}); }
  catch(e){ throw new GHError(0, 'No connection to GitHub.'); }
  if(r.ok) return r;
  let m = ''; try{ m = (await r.json()).message || ''; }catch(e){}
  throw new GHError(r.status, `GitHub ${r.status}${m ? ': '+m : ''}`);
}
const contentsPath = (repo, p) => `/repos/${repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;
async function readIndex(repo){
  let r; try{ r = await gh(contentsPath(repo, INDEX)); }catch(e){ if(e.status===404) return {sha:null, files:[]}; throw e; }
  const j = await r.json();
  const bytes = j.encoding==='base64' && j.content ? unb64(j.content.replace(/\s/g,'')) : new Uint8Array(await (await gh(`/repos/${repo}/git/blobs/${j.sha}`, {raw:true})).arrayBuffer());
  const data = JSON.parse(new TextDecoder().decode(await ungz(bytes)));
  if(data.format!==FORMAT) throw new Error('The sync repo holds something else at '+INDEX+'.');
  return {sha: j.sha, files: Array.isArray(data.files) ? data.files : []};
}
const putFile = (repo, p, bytes, message, sha) => gh(contentsPath(repo, p), {method:'PUT', body:{message, content: b64(bytes), ...(sha ? {sha} : {})}});

// ---------- this browser's storage: files waiting to be sent, and synced files already downloaded ----------
let dbp = null;
function db(){ return dbp ||= new Promise((res, rej)=>{ const q = indexedDB.open('dfsEntrySync', 1);
  q.onupgradeneeded = ()=>{ q.result.createObjectStore('pending', {keyPath:'hash'}); q.result.createObjectStore('cache', {keyPath:'hash'}); };
  q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error); }); }
// storage is a bonus: when the browser refuses it (private window, full disk) everything still works, only without it
async function idb(store, mode, fn){ try{ const d = await db(); return await new Promise((res, rej)=>{ const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = ()=>res(q && q.result); t.onerror = t.onabort = ()=>rej(t.error); }); }catch(e){ return null; } }
const pause = ms => new Promise(r=>setTimeout(r, ms));

// ---------- upload (Slate Locks) ----------
let queue = [], working = null; const inflight = new Map();
/* Send one entries file to the sync repo. Resolves true when it's there, false when sync isn't set up. */
async function push(name, text, at){
  const bytes = enc(text), f = {name, hash: await sha(bytes), at: at || Date.now(), size: bytes.length};
  if(inflight.has(f.hash)) return inflight.get(f.hash); // being sent already
  const job = (async ()=>{
    await idb('pending', 'readwrite', st=>st.put({...f, text}));
    return cfg() ? new Promise((ok, bad)=>{ queue.push({f, bytes, ok, bad}); start(); }) : false;
  })();
  inflight.set(f.hash, job); const done = ()=>inflight.delete(f.hash); job.then(done, done);
  return job;
}
function start(){ working ||= work().finally(()=>{ working = null; if(queue.length) start(); }); }
async function work(){
  const run = async ()=>{ while(queue.length) await sendBatch(queue.splice(0, BATCH)); };
  return navigator.locks ? navigator.locks.request('dfsEntrySync', run) : run(); // one tab at a time
}
/* Up to 5 files, then one index update for all of them. */
async function sendBatch(jobs){
  const c = cfg(), sent = [];
  for(const j of jobs){
    try{
      try{ await putFile(c.repo, `entries/${j.f.hash}.csv.gz`, await gz(j.bytes), `Entries file ${j.f.name}`); }
      catch(e){ if(e.status===409){ await pause(1000); await putFile(c.repo, `entries/${j.f.hash}.csv.gz`, await gz(j.bytes), `Entries file ${j.f.name}`).catch(x=>{ if(x.status!==422) throw x; }); }
        else if(e.status!==422) throw e; } // 422: already there
      sent.push(j);
    }catch(e){ j.bad(e); }
  }
  if(!sent.length) return;
  try{ await writeIndex(c.repo, sent.map(j=>j.f)); }catch(e){ for(const j of sent) j.bad(e); return; }
  for(const j of sent){ await idb('cache', 'readwrite', st=>st.put({hash: j.f.hash, name: j.f.name, at: j.f.at, text: new TextDecoder().decode(j.bytes)})); await idb('pending', 'readwrite', st=>st.delete(j.f.hash)); j.ok(true); }
}
async function writeIndex(repo, list){
  for(let i=0;i<8;i++){
    const idx = await readIndex(repo), fresh = list.filter(f=>!idx.files.some(x=>x.hash===f.hash && (x.at||0) >= f.at));
    if(!fresh.length) return;
    const files = fresh.reduce((a, f)=>addToIndex(a, f, Date.now()), idx.files);
    try{ await putFile(repo, INDEX, await gz(enc(JSON.stringify({format: FORMAT, version: VERSION, updatedAt: Date.now(), files}))), `Entries index: ${files.length} files`, idx.sha); return; }
    catch(e){ if(!(e.status===409 || (e.status===422 && !idx.sha))) throw e; } // another device wrote first: read again
    await pause(300*(i+1));
  }
  throw new Error('Other devices kept writing at the same time.');
}
/* Send whatever an earlier page didn't finish sending. */
let flushing = null;
function flush(){
  if(!cfg() || flushing) return flushing || Promise.resolve();
  return flushing = (async ()=>{
    for(const p of (await idb('pending', 'readonly', st=>st.getAll())) || []){
      if((p.at||0) < Date.now()-KEEP_MS){ await idb('pending', 'readwrite', st=>st.delete(p.hash)); continue; }
      try{ await push(p.name, p.text, p.at); }catch(e){ console.warn('Entries file sync failed:', e.message); return; }
    }
  })().finally(()=>{ flushing = null; });
}

// ---------- download (pickers, ledger) ----------
async function fetchFile(repo, f){
  const c = await idb('cache', 'readonly', st=>st.get(f.hash)); let text = c && c.text;
  if(text==null){
    const get = ()=>gh(contentsPath(repo, `entries/${f.hash}.csv.gz`), {raw:true});
    let r; try{ r = await get(); }catch(e){ if([401,403,404].includes(e.status)) throw e; await pause(800); r = await get(); }
    text = new TextDecoder().decode(await ungz(new Uint8Array(await r.arrayBuffer())));
    await idb('cache', 'readwrite', st=>st.put({hash: f.hash, name: f.name, at: f.at||0, text}));
  }
  return {name: f.name, at: f.at, hash: f.hash, text, synced: true};
}
/* Every entries file this browser holds in IndexedDB: waiting to be sent (without sync they stay there), sent, or
   already downloaded. localStorage "entryFiles" only has room for the newest 12. */
async function localFiles(){
  const all = [...(await idb('pending', 'readonly', st=>st.getAll())) || [], ...(await idb('cache', 'readonly', st=>st.getAll())) || []];
  return all.filter(f=>f.text!=null).map(f=>({name: f.name || 'entries.csv', at: f.at, text: f.text}));
}
/* Download a few at a time; a file that can't be read is left out (counted in out.failed) and doesn't stop the rest. */
async function fetchFiles(repo, list){
  const out = new Array(list.length); let i = 0, failed = 0, err = null;
  await Promise.all(Array.from({length: Math.min(PARALLEL, list.length)}, async ()=>{ while(i < list.length){ const k = i++;
    try{ out[k] = await fetchFile(repo, list[k]); }catch(e){ if(e.status!==404){ failed++; err = e; } } } }));
  const got = out.filter(Boolean); if(!got.length && err) throw err;
  got.failed = failed; got.error = err; return got;
}
/* Entries files in the sync repo that this device doesn't have yet (by content), newest first, up to `max`. */
async function remoteFiles(haveTexts, max=KEEP_N, skipHashes){
  const c = cfg(); if(!c) return [];
  const have = new Set(skipHashes||[]); for(const t of haveTexts||[]) have.add(await sha(enc(t)));
  return fetchFiles(c.repo, (await readIndex(c.repo)).files.filter(x=>!have.has(x.hash)).slice(0, max));
}
/* The newest synced file that match(files) accepts -> {m, checked, newest, failed, error}. match gets files
   ({name, text, at}) and returns {file, ...} or null. With localMatch (what this device already has for the slate),
   only files added after it are looked at. */
async function findRemote(match, saved, localMatch){
  const c = cfg(), have = new Set(); for(const f of saved||[]) have.add(await sha(enc(f.text)));
  const all = (await readIndex(c.repo)).files.slice().sort((a,b)=>(b.at||0)-(a.at||0));
  const list = all.filter(x=>!have.has(x.hash) && (!localMatch || (x.at||0) > (localMatch.file.at||0)));
  let failed = 0, error = null;
  for(let i=0; i<list.length; i+=12){
    const got = await fetchFiles(c.repo, list.slice(i, i+12)); failed += got.failed; error = got.error || error;
    const m = got.length ? match(got) : null; if(m) return {m, checked: all.length, newest: all[0].at, failed, error};
  }
  return {m: null, checked: all.length, newest: all.length ? all[0].at : 0, failed, error};
}
/* Keep a synced file with this device's own entries files (last 4 days, newest 12). */
function savedFiles(){ return LS.get('entryFiles', []) || []; }
function remember(f){
  let a = savedFiles().filter(x=>x.text!==f.text); a.push({name: f.name, text: f.text, at: f.at||Date.now(), synced: true});
  a = a.filter(x=>x.at > Date.now()-4*86400e3).sort((x,y)=>(y.at||0)-(x.at||0)).slice(0, 12);
  while(a.length){ try{ localStorage.setItem('entryFiles', JSON.stringify(a)); break; }catch(e){ a.pop(); } }
}

/* Find the pool's entries file for a picker page, here or among the synced files.
     match(files)   -> {file, ...} or null (PickerCore.matchSavedEntries with the page's pool)
     onFile(m)      the file to use; called again if a newer one for the same slate is in the repo
     onStatus(html) what to show while there's no file ('' = nothing to say)
   When nothing matches it checks again after 10 s, 20 s, 30 s, then every minute for 15 minutes, and whenever you
   come back to the page. Returns {stop}. */
const WAITS = [10, 20, 30, ...Array(14).fill(60)].map(s=>s*1000);
let current = null;
function follow({match, onFile, onStatus}){
  if(current) current.stop();
  let on = true, busy = false, tries = 0, timer = null;
  const say = html => { if(on) onStatus(html); };
  const me = current = {stop(){ on = false; clearTimeout(timer); if(current===me) current = null; }, check};
  async function check(byHand){
    if(!on || busy) return; busy = true; clearTimeout(timer);
    try{
      const saved = savedFiles(); let lm = null; try{ lm = match(saved); }catch(e){}
      if(lm) onFile(lm);
      if(!on) return;
      if(!cfg()){ if(!lm) say(statusHtml('off')); else me.stop(); return; }
      if(!lm && (!tries || byHand)) say('Looking for the entries file in your synced files…');
      try{
        const r = await findRemote(match, saved, lm);
        if(!on) return;
        if(r.m){ remember(r.m.file); onFile(r.m); me.stop(); return; }
        if(lm){ me.stop(); return; }
        say(statusHtml(r.failed ? 'partial' : 'none', r));
      }catch(e){ if(!on) return; if(lm){ me.stop(); return; } say(statusHtml(e.status===401 || e.status===403 || e.status===404 ? 'refused' : 'error', {error: e})); }
      if(tries < WAITS.length) timer = setTimeout(()=>check(), WAITS[tries++]);
    } finally { busy = false; }
  }
  check(); return me;
}
/* Is this entries file (PickerCore.parseEntries) for another slate than the pool? Only when its player list holds
   less than half of the pool's players: a late-swap file can miss some, and a file without a player list can't tell. */
function otherSlate(pool, ent){
  if(!ent || !ent.idName || !ent.idName.size) return false;
  const ids = new Set(pool.rows.flatMap(r=>r.ids)); let hit = 0; for(const id of ids) if(ent.idName.has(id)) hit++;
  return hit < ids.size/2;
}
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function statusHtml(kind, r={}){
  const again = ' <button type="button" class="sm" data-entry-check>Check now</button>', setup = t => ` <a href="analytics.html#history" data-entry-link>${t}</a>`;
  const when = r.newest ? new Date(r.newest).toLocaleString('en-US', {timeZone:'America/New_York', weekday:'short', hour:'numeric', minute:'2-digit'}) : '';
  if(kind==='off') return '<b class="warn">Sync is not set up in this browser</b>, so it can\'t see entries files you added on your other machines.'+setup('Set it up (Dupe Checker, History)');
  if(kind==='refused') return '<b class="warn">Your sync repo refused this browser\'s token</b> ('+esc(r.error.message)+').'+setup('Enter a token again (Dupe Checker, History)')+again;
  if(kind==='error') return '<b class="warn">Couldn\'t read your synced files</b> ('+esc(r.error.message)+'). Trying again by itself.'+again;
  if(kind==='partial') return `<b class="warn">${r.failed} synced file${r.failed===1?'':'s'} couldn't be read</b> (${esc(r.error && r.error.message)}). Trying again by itself.`+again;
  return `No entries file for this slate yet. Looked through ${r.checked} synced file${r.checked===1?'':'s'}${when ? ' (newest added '+esc(when)+' ET)' : ''}. It loads by itself once you add it on Slate Locks on any machine.`+again;
}

if(typeof document!=='undefined'){
  // the status sits inside the "choose a file" boxes: its button and link shouldn't open the file picker
  document.addEventListener('click', e=>{ const t = e.target && e.target.closest && e.target.closest('[data-entry-check],[data-entry-link]'); if(!t) return;
    e.stopPropagation(); if(t.hasAttribute('data-entry-check')){ e.preventDefault(); if(current) current.check(true); } }, true);
  let seen = 0; const back = ()=>{ if(document.hidden || Date.now()-seen < 3000) return; seen = Date.now(); if(current) current.check(); flush(); };
  document.addEventListener('visibilitychange', back); root.addEventListener('focus', back); root.addEventListener('online', ()=>{ seen = 0; back(); });
  setTimeout(flush, 3000);
  setTimeout(async ()=>{ const old = Date.now()-KEEP_MS; for(const n of ['cache', 'pending']) for(const f of (await idb(n, 'readonly', st=>st.getAll())) || []) if((f.at||0) < old) idb(n, 'readwrite', st=>st.delete(f.hash)); }, 8000);
}

const api = {push, flush, localFiles, remoteFiles, findRemote, follow, otherSlate, statusHtml, configured: ()=>!!cfg(), addToIndex};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.EntrySync = api;
})(typeof window!=='undefined' ? window : globalThis);
