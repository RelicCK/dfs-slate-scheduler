// Settings sync checks with a fake GitHub contents API.   node tests/settings-sync-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
const files = {}; let shaN = 0, busy = 0, busyStatus = 409, puts = 0;
const realTimeout = setTimeout; global.setTimeout = (f, ms, ...a) => realTimeout(f, 0, ...a); // don't really wait
global.fetch = async (url, o={}) => { const p = url.replace('https://api.github.com',''), f = files[p];
  const res = (status, body) => ({status, ok: status<300, json: async()=>body});
  if((o.method||'GET')==='GET') return f ? res(200, {sha:f.sha, content:f.content, encoding:'base64'}) : res(404, {message:'Not Found'});
  puts++; if(busy>0){ busy--; if(!busyStatus) throw new TypeError('Failed to fetch'); return res(busyStatus, {message:'busy'}); }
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
  busy = 6; t('gets through 6 refused writes in a row (409, other files being saved)', await S.push('lock-alerts', {a:1}, 400)===true && (await S.pull('lock-alerts')).value.a===1);
  busy = 2; busyStatus = 0; t('gets through a dropped connection', await S.push('lock-alerts', {a:2}, 500)===true);
  busy = 99; busyStatus = 409; puts = 0; t('gives up after 8 tries', await S.push('lock-alerts', {a:3}, 600)===false && puts===8, puts);
  busy = 99; busyStatus = 401; puts = 0; t('a refused token stops at once', await S.push('lock-alerts', {a:3}, 600)===false && puts===1, puts);
  busy = 0;
  t('two devices adding at the same moment both keep theirs', (await Promise.all([1,2,3].map(n=>S.update('list', v=>[...(v||[]), n])))).every(Boolean) && (await S.pull('list')).value.length===3);
  let first = true; t('another device writes between read and write: starts again from its value', await S.update('list', v=>{ if(first){ first = false; const f = files['/repos/me/dfs-history/contents/settings/list.json'], d = JSON.parse(Buffer.from(f.content,'base64')); d.value.push(9); files['/repos/me/dfs-history/contents/settings/list.json'] = {sha:'other', content:Buffer.from(JSON.stringify(d)).toString('base64')}; } return [...v, 4]; }) && (await S.pull('list')).value.join()==='1,2,3,9,4', (await S.pull('list')).value);
  await S.push('ahead', 1, Date.now()+9e6); t('works when another device\'s clock is ahead', await S.update('ahead', ()=>2) && (await S.pull('ahead')).value===2);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
