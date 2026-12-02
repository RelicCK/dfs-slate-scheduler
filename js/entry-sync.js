/* Entries files across devices, for the Lineup Picker.

   Slate Locks keeps every DraftKings / FanDuel entries file you add (localStorage "entryFiles", this device only),
   and the Picker matches the pool to one of them. On another device (or the iPhone home-screen app vs Safari,
   which have separate storage) those files weren't there, so the Picker asked for the file again.

   With Dupe Checker History sync set up (localStorage "dupeSync": a private repo + token), each entries file
   also goes to that repo:
     entries/index.json.gz      gzip JSON {format, version, files:[{name, hash, at, size}]}, newest first
     entries/<hash>.csv.gz      the raw file, gzip-compressed, named by the SHA-256 of its bytes
   The Picker looks there when nothing on this device matches the pool, and keeps the file it finds.
   Kept 7 days, newest 40.
*/
(function(root){
'use strict';
const API = 'https://api.github.com', INDEX = 'entries/index.json.gz', FORMAT = 'dfs-entry-files', VERSION = 1;
const KEEP_MS = 7*86400e3, KEEP_N = 40;
const LS = {get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } }};
const cfg = () => { const c = LS.get('dupeSync', null); return c && c.token && c.repo ? c : null; };
const enc = t => new TextEncoder().encode(t);

// ---------- pure helpers (also used by tests) ----------
/* Add a file to the index list (newest first), drop duplicates by hash, then keep the last 7 days / newest 40. */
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
class GHError extends Error { constructor(status, msg){ super(msg); this.status = status; } }
async function gh(path, {method='GET', body, raw}={}){
  const c = cfg(); let r;
  try{ r = await fetch(API+path, {method, cache:'no-store', body: body ? JSON.stringify(body) : undefined,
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

// ---------- upload (Slate Locks) ----------
let chain = Promise.resolve();
/* Send one entries file to the sync repo. Resolves true when it's there, false when sync isn't set up. */
function push(name, text, at){
  const job = chain.then(async ()=>{
    const c = cfg(); if(!c) return false;
    const bytes = enc(text), hash = await sha(bytes);
    try{ await putFile(c.repo, `entries/${hash}.csv.gz`, await gz(bytes), `Entries file ${name}`); }
    catch(e){ if(e.status!==422) throw e; } // already there
    const f = {name, hash, at: at || Date.now(), size: bytes.length};
    for(let i=0;i<4;i++){
      const idx = await readIndex(c.repo);
      if(idx.files.some(x=>x.hash===hash && (x.at||0) >= f.at)) return true;
      const out = {format: FORMAT, version: VERSION, updatedAt: Date.now(), files: addToIndex(idx.files, f, Date.now())};
      try{ await putFile(c.repo, INDEX, await gz(enc(JSON.stringify(out))), `Entries index: ${out.files.length} files`, idx.sha); return true; }
      catch(e){ if(!(e.status===409 || (e.status===422 && !idx.sha))) throw e; } // another device wrote first: read again
    }
    throw new Error('Other devices kept writing at the same time.');
  });
  chain = job.catch(()=>{});
  return job;
}

// ---------- download (Picker) ----------
/* Entries files in the sync repo that this device doesn't have yet (by content), newest first, up to `max`. */
async function remoteFiles(haveTexts, max=15, skipHashes){
  const c = cfg(); if(!c) return [];
  const have = new Set(skipHashes||[]); for(const t of haveTexts||[]) have.add(await sha(enc(t)));
  const idx = await readIndex(c.repo), out = [];
  for(const f of idx.files.filter(x=>!have.has(x.hash)).slice(0, max)){
    try{ const r = await gh(contentsPath(c.repo, `entries/${f.hash}.csv.gz`), {raw:true});
      out.push({name: f.name, at: f.at, hash: f.hash, text: new TextDecoder().decode(await ungz(new Uint8Array(await r.arrayBuffer()))), synced: true}); }
    catch(e){ if(e.status!==404) throw e; }
  }
  return out;
}

const api = {push, remoteFiles, configured: ()=>!!cfg(), addToIndex};
if(typeof module!=='undefined' && module.exports) module.exports = api; else root.EntrySync = api;
})(typeof window!=='undefined' ? window : globalThis);
