// Pool folder: which files are taken, first lock, newest pool across devices.   node tests/pool-folder-tests.js
let pass=0, fail=0; const t=(n,c,x)=>{ if(c){pass++;console.log('  ok  ',n);} else {fail++;console.log('  FAIL',n,x!==undefined?JSON.stringify(x):'');} };
global.Soccer = require('../js/soccer.js'); const P = require('../js/pool-folder.js');
const NOW = Date.now(), file = (name, text, age=0) => new File([text], name, {lastModified: NOW-age});
(async ()=>{
  const seen = {}, isPool = s => /^pool/.test(s);
  const files = [file('b.csv','pool',1000), file('a (1).csv','pool',5000), file('DKEntries.csv','Entry ID'), file('x.crdownload','pool'), file('empty.csv',''), file('yesterday.csv','pool',13*3600e3)];
  let r = await P.newPools(files, seen, isPool, NOW);
  t('pools only, oldest first', r.pools.map(f=>f.name).join()==='a (1).csv,b.csv', r.pools.map(f=>f.name));
  t('other files are remembered, pools not until taken', Object.keys(seen).length===1);
  t('other files are reported, entries files marked', r.other.some(o=>o.name==='DKEntries.csv' && o.entries) && !r.other.some(o=>/pool|yester|crdown/.test(o.name)), r.other);
  const names = ['3 games from 200 PM DK CFB upload.csv','ECU-SCAR DK CFB upload (1).csv','FanDuel-CFB-2026-12-29-138642 upload (2) (1).csv','NOT FOR UPLOAD x.csv','DKEntries (1).csv','FanDuel-CFB-2026-12-29-138642-entries-upload-template.csv','my upload list.csv'];
  const o = await P.newPools(names.map(n=>file(n, 'Entry ID,x')), {}, isPool, NOW);
  t("this site's own upload files and their copies are skipped quietly, real entries files are not", o.other.map(x=>x.name).join()===names.slice(4).join(), o.other);
  const sw = {}, w = await P.newPools(['dk-entries-swapped.csv','fd-entries-swapped (1).csv','dk-entries.csv'].map(n=>file(n, 'Entry ID,x')), sw, isPool, NOW);
  t('late swap files are skipped quietly', w.other.map(x=>x.name).join()==='dk-entries.csv', w.other.map(x=>x.name));
  t('entries files are looked at again when a page opens, others are not', Object.keys(P.reopen(sw)).length===2 && !Object.keys(sw).some(k=>/^dk-entries\.csv/.test(k)), sw);
  t('swap names only', !P.isSwap('DKEntries.csv') && !P.isSwap('FanDuel-CFB-2026-12-29-138642-entries-upload-template.csv') && P.isSwap('DK-Entries-Swapped - Copy.csv'));
  for(const f of r.pools) seen[P.fileKey(f)] = 1;
  r = await P.newPools(files, seen, isPool, NOW); t('second look: nothing new', !r.pools.length && !r.changed);
  r = await P.newPools([...files, file('b.csv','pool again')], seen, isPool, NOW); t('the same name saved again is a new pool', r.pools.length===1);
  await P.newPools([], seen, isPool, NOW); t('forgets files that left', !Object.keys(seen).length);

  t('ET to ms, winter and summer', P.etMs(2026,12,29,19,0)===Date.UTC(2026,11,30,0,0) && P.etMs(2026,7,1,19,0)===Date.UTC(2026,6,1,23,0));
  const g = '5000,BOS@WAS 12/29/2026 08:00PM ET,WAS\n5000,MIA@NYK 12/29/2026 07:00PM ET,NYK';
  t('DraftKings: earliest game', P.firstLock(g, ['1'])===P.etMs(2026,12,29,19,0));
  t('noon is 12 PM', P.firstLock('A@BOS A1@B1 12/29/2026 12:30PM ET')===P.etMs(2026,12,29,12,30));
  t('soccer "vs" games', P.firstLock('TOT vs BHA 12/29/2026 02:30PM ET', ['1'])===P.etMs(2026,12,29,14,30));
  t('a file with locked players has started', P.firstLock('Bam Adebayo (123) (LOCKED)\n'+g)===1);
  t('FanDuel: Slate Locks times', P.firstLock('x', ['137137-5'], {'FD|137137': {games:[{ms:200},{ms:100},{}]}})===100);
  t('unknown = 0', P.firstLock('x', ['137137-5'], {})===0);

  const me = {c:['1','2'], h:'A', pa:100, d:'pc'}, rec = (d, h, pa, c=['2']) => ({c, h, pa, at:NOW, d, n:d});
  t('newer pool elsewhere', P.newerElsewhere([rec('phone','B',200)], me).n==='phone');
  t('older pool, other slate or our own record: fine', !P.newerElsewhere([rec('phone','B',50), rec('phone','B',200,['9']), rec('pc','B',200)], me));
  t('the same pool copied to the phone later is not newer', !P.newerElsewhere([rec('phone','A',900)], me));
  t('a pool the phone dates late counts from its first use', !P.newerElsewhere([rec('phone','B',900), rec('laptop','B',50)], me));
  const seenA = {...rec('pc','B',200), p:[['B',200],['A',100]]};
  t('an old pool added again on the phone does not win', P.newerElsewhere([seenA], {c:['2'], h:'A', pa:900, d:'phone'}).n==='pc' && !P.newerElsewhere([{...rec('phone','A',900), at:NOW+5}, seenA], {c:['2'], h:'B', pa:200, d:'pc'}));
  t('and the slate still goes by the newer pool', P.current([{...rec('phone','A',900), at:NOW+5}, seenA], ['2']).d==='pc');
  t('same pool: the file made by hand elsewhere counts', P.newerElsewhere([{...rec('pc','A',100), m:1, f:500, l:'x'}], {c:['2'], h:'A', pa:100, d:'phone', l:'y'}).m===1 && !P.newerElsewhere([{...rec('pc','A',100), m:1, f:500, l:'x'}], {c:['2'], h:'A', pa:100, d:'phone', l:'x'}));
  t('chosen here over a newer pool', !P.newerElsewhere([rec('phone','B',200)], {...me, f:300}) && P.newerElsewhere([{...rec('pc','A',100), f:300}], {c:['2'], h:'B', pa:200, d:'phone'}).n==='pc');
  t('no records', P.current([], ['1'])===null && P.current(null, null)===null);
  const m = P.mergeRecs([rec('pc','A',1)], [{...rec('pc','Z',0), at:NOW-5}, rec('phone','B',2), {...rec('x','C',3), at:NOW-25*3600e3}], NOW);
  t('one record per slate and device, a day at most', m.length===2 && m.find(x=>x.d==='pc').h==='A', m);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
