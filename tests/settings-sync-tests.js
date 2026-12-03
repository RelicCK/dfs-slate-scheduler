// Settings sync checks with a fake GitHub contents API.   node tests/settings-sync-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
const files = {}; let shaN = 0;
global.fetch = async (url, o={}) => { const p = url.replace('https://api.github.com',''), f = files[p];
  const res = (status, body) => ({status, ok: status<300, json: async()=>body});
  if((o.method||'GET')==='GET') return f ? res(200, {sha:f.sha, content:f.content, encoding:'base64'}) : res(404, {message:'Not Found'});
  const b = JSON.parse(o.body); if(f && b.sha!==f.sha) return res(409, {message:'conflict'}); if(!f && b.sha) return res(422, {});
  files[p] = {sha:'s'+(++shaN), content:b.content}; return res(201, {}); };
const S = require('../js/settings-sync.js');
(async()=>{
  t('off without History sync', !S.configured() && await S.push('x', {a:1}, 1)===false && await S.pull('x')===null);
  store.dupeSync = JSON.stringify({token:'tk', repo:'me/dfs-history'});
  t('nothing there yet', await S.pull('find-grid')===null);
  t('push then pull', await S.push('find-grid', {cap:[25,35]}, 100)===true && JSON.stringify((await S.pull('find-grid')).value)==='{"cap":[25,35]}' && (await S.pull('find-grid')).at===100);
  t('newer write replaces', await S.push('find-grid', {cap:[50]}, 200)===true && (await S.pull('find-grid')).value.cap[0]===50);
  t('older write is dropped', await S.push('find-grid', {cap:[1]}, 150)===false && (await S.pull('find-grid')).value.cap[0]===50);
  t('reset (null) syncs too', await S.push('find-grid', null, 300)===true && (await S.pull('find-grid')).value===null);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
