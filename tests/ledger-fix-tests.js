// One-off ledger data fixes (KC@LAR contests + files saved onto the KC@BUF slate).   node tests/ledger-fix-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
const L = require('../js/ledger.js');
const BUF = '2026-11-26|DK|NFL|KC@BUF', LAR = '2026-12-03|DK|NFL|KC@LAR', F = L.FIXES[0];
const c = (id, at) => ({id, name:'c'+id, fee:'$5', entries:['e'+id], result:{hash:'r'+id, at}, skip:0, at});
const f = (hash, at=1) => ({name:'x.csv', hash, size:1, at});
const bad = () => ({key:BUF, updatedAt:5, files:{entries:f(F.files.entries), pool:f(F.files.pool), ss_cov:f(F.files.ss_cov), ss_highest:f('buf-high'), sv_pool:f('buf-sv')},
  contests:Object.fromEntries(['198130094','198130111', ...F.contests].map(id=>[id, c(id, 1)]))});
const lar = () => ({key:LAR, updatedAt:4, files:{entries:f('lar-ent'), pool:f('lar-pool')},
  contests:Object.fromEntries(F.contests.filter(id=>id!=='198415826').map(id=>[id, c(id, 2)]))});
const raw = {slates:{[BUF]:bad(), [LAR]:lar()}, deleted:{}, files:{}};
const before = JSON.stringify(raw);
const R = L.repair(raw);
t('input not changed', JSON.stringify(raw)===before);
t('KC@BUF keeps only its own contests', Object.keys(R.slates[BUF].contests).sort().join()==='198130094,198130111', Object.keys(R.slates[BUF].contests));
t('KC@BUF keeps its own files, drops the KC@LAR ones', Object.keys(R.slates[BUF].files).sort().join()==='ss_highest,sv_pool', Object.keys(R.slates[BUF].files));
t('KC@LAR: its 6 contests unchanged (no double count) + the free one', Object.keys(R.slates[LAR].contests).length===7 && R.slates[LAR].contests['198416491'].at===2 && R.slates[LAR].contests['198415826'].at===1);
t('KC@LAR files unchanged', R.slates[LAR].files.entries.hash==='lar-ent' && R.slates[LAR].files.pool.hash==='lar-pool');
t('fixed data passes unchanged', L.repair(R)===R || JSON.stringify(L.repair(R))===JSON.stringify(R));
const fixedOk = JSON.stringify(L.repair(R))===JSON.stringify(R);
// a device that still has the bad copy, merged with a fixed copy (either order, either newer): stays fixed
for(const [a, b, n] of [[R, raw, 'fixed+old'], [raw, R, 'old+fixed']]){
  const newer = JSON.parse(JSON.stringify(b)); newer.slates[BUF].updatedAt = 99; newer.slates[LAR].updatedAt = 99;
  const M = L.merge(a, newer);
  t('merge '+n+' stays fixed', Object.keys(M.slates[BUF].contests).length===2 && Object.keys(M.slates[BUF].files).length===2 && Object.keys(M.slates[LAR].contests).length===7);
}
// a KC@BUF file added later with another hash is kept
const later = JSON.parse(before); later.slates[BUF].files.entries = f('real-buf-entries');
t('a later KC@BUF entries file is kept', L.repair(later).slates[BUF].files.entries.hash==='real-buf-entries');
// sync pushes the fix: canon of the raw synced copy differs from the fixed one
t('sync sees a change to push', L.canon(R)!==L.canon(raw));
// load() fixes the local copy
store.ledger = before; const loaded = L.load();
t('load fixes local copy', Object.keys(loaded.slates[BUF].contests).length===2 && Object.keys(loaded.slates[LAR].contests).length===7);
// no KC@LAR slate: contests just leave KC@BUF
const noLar = JSON.parse(before); delete noLar.slates[LAR];
t('without KC@LAR the contests still leave KC@BUF', Object.keys(L.repair(noLar).slates[BUF].contests).length===2 && !L.repair(noLar).slates[LAR]);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
