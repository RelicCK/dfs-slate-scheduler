// Results folder scan, "Get next" and "Add all files".   node tests/results-folder-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
const store = {}; global.localStorage = {getItem:k=>k in store ? store[k] : null, setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>{ delete store[k]; }};
global.DupeCore = require('../js/dupe-core.js');
const L = require('../js/ledger.js'), R = require('../js/results-folder.js');
const NOW = Date.now(), file = (name, text, age=0) => new File([text], name, {lastModified: NOW-age});
const std = 'Rank,EntryId,EntryName,TimeRemaining,Points,Lineup\n1,55,relicck,0,10,CPT A FLEX B\n';
(async ()=>{
  const st = {seen:{}, held:{}, told:{}}, calls = [];
  const add = async f => { calls.push(f.name); if(/none/.test(f.name)) return {ok:false, msg:f.name+': no slate'}; if(/have/.test(f.name)) return {ok:true, skip:true, msg:'x'};
    if(/other/.test(f.name)) throw Object.assign(new Error('no'), {notResults:true}); return {ok:true, msg:`Added results for ${f.name} (S, 1 entries).`}; };
  const files = [file('contest-standings-1.csv', std), file('none.csv', std), file('have.csv', std), file('pool.csv', 'a,b\n1,2'), file('other.zip', 'zz'),
    file('x.crdownload', 'zz'), file('empty.csv', ''), file('old.csv', std, 40*864e5)];
  let r = await R.scan(files, st, add, NOW);
  t('takes results only: no pools, unfinished, empty or old files', calls.join()==='contest-standings-1.csv,none.csv,have.csv,other.zip', calls);
  t('reports what was added and what has no slate', r.added.length===1 && r.bad.length===1, r);
  calls.length = 0; r = await R.scan(files, st, add, NOW);
  t('second pass does nothing', !calls.length && !r.added.length && !r.changed);
  st.held = {}; r = await R.scan(files, st, add, NOW);
  t('unmatched file is tried again when slates change, without repeating the message', calls.join()==='none.csv' && !r.bad.length, calls);
  r = await R.scan([], st, add, NOW); t('forgets files that left the folder', !Object.keys(st.seen).length && r.changed);
  t('several results in one message', R.summary(['Added results for A (S, 1 entries).','Added results for B (S, 2 entries).'], [])==='Added 2 results: A (S, 1 entries) · B (S, 2 entries).');

  const c = (id, o={}) => ({id, name:'c'+id, entries:['1'], ...o}), due = (...open) => ({key:'k', rec:{site:'DK', label:'A@B'}, open});
  const D = [due(c('100', {extra:{}}), c('101')), due(c('5-6'), c('unusual'))];
  let n = L.nextResult(D, NOW);
  t('own contests before extras, no link = not offered', n.next.c.id==='101' && n.left===3 && n.total===3 && /exportfullstandingscsv\/101$/.test(n.next.url), n);
  D[0].open[1].opened = NOW-1000; n = L.nextResult(D, NOW);
  t('moves on after opening; FanDuel link', n.next.c.id==='5-6' && /fanduel\.com/.test(n.next.url) && n.left===2);
  t('start over offers it again', L.nextResult(D, NOW, NOW-500).next.c.id==='101');
  t('opened yesterday is offered again', L.nextResult(D, NOW+13*3600e3).next.c.id==='101');
  D[1].open[0].opened = D[0].open[0].opened = NOW; n = L.nextResult(D, NOW); t('all opened: none left', !n.next && n.left===0 && n.total===3);

  store.ledger = JSON.stringify({slates:{k:{date:'2026-12-27', site:'DK', label:'A@B', files:{}, updatedAt:1, contests:{'1234567':{...c('1234567'), entries:['55'], result:{hash:'h', at:1}}}}}, deleted:{}, files:{}});
  const have = await L.addResult(file('contest-standings-1234567.csv', std), null, {auto:true});
  t('folder leaves a contest that has results alone', have.ok && have.skip && L.load().slates.k.contests['1234567'].result.hash==='h');
  const byId = await L.addResult(file('renamed.csv', std), null, {auto:true});
  t('same when only the entry IDs say so', byId.ok && byId.skip);
  let e = null; try{ await L.addResult(file('p.csv', 'a,b\n1,2'), null, {auto:true}); }catch(x){ e = x; } t('other files are flagged', e && e.notResults);
  const m = await L.addResults([file('p.csv', 'a,b\n1,2'), file('q.csv', std.replace('55','77'))]);
  t('add all: one bad file does not stop the rest', m.ok===0 && m.bad===2, m);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
