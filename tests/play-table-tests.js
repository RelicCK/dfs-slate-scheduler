/* node tests/play-table-tests.js */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const {parseSpend, clean} = require('../js/play-table.js');
assert.deepStrictEqual(parseSpend('#spend=nfl-sd:40,nba-sd:30'), {'nfl-sd': 40, 'nba-sd': 30});
assert.deepStrictEqual(parseSpend('#spend=nfl-sd%3A40'), {'nfl-sd': 40});
assert.deepStrictEqual(parseSpend('#spend=nfl-sd:0,bad:x,<b>:5,nba-sd:999999999'), {'nfl-sd': 0});
for(const h of ['', '#', '#spend=', '#spend=%', '#other=1']) assert.strictEqual(parseSpend(h), null);
assert.deepStrictEqual(clean(null), {at: 0, amounts: {}});
assert.deepStrictEqual(clean({at: 5, amounts: {a: '12', b: 'x', c: ''}}), {at: 5, amounts: {a: 12}});
// the public table: complete rows, unique ids, no dollar amounts
const raw = fs.readFileSync(path.join(__dirname, '../play-table.json'), 'utf8'), t = JSON.parse(raw);
assert.ok(/^\d{4}-\d\d-\d\d$/.test(t.updated));
assert.ok(!raw.includes('$'), 'dollar amounts must stay out of the public file');
assert.strictEqual(new Set(t.rows.map(r=>r.id)).size, t.rows.length);
for(const r of t.rows){ assert.ok(/^[a-z0-9-]+$/.test(r.id) && r.slate && r.skip, r.id); assert.ok(r.sizes.length && r.sizes.every(z=>z.size && z.entries), r.id); assert.ok(['normal', 'light', 'nodata'].includes(r.level), r.id); }
console.log('play table: all checks passed');
