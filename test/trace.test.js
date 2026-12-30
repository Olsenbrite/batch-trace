import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../server/db.js';
import { seed } from '../server/seed.js';
import { recallCsv, trace } from '../server/trace.js';
import { smallFactory } from './helpers.js';

const codes = (result) => result.items.map((item) => item.code).sort();
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

test('forward: finds batches that used the lot directly, through a mix, and through rework', () => {
  const result = trace(smallFactory(), 'L-1', 'forward');
  assert.deepEqual(codes(result), ['B-1', 'B-2', 'L-1', 'M-1']);
  assert.equal(sum(result.items, 'shipped_g'), 60000); // 30 + 20 + 10 kg
  assert.equal(sum(result.items, 'left_g'), 135000); // L-1 40, M-1 10, B-1 25, B-2 60 kg
});

test('backward: finds every lot inside a batch, and no batch made later', () => {
  const db = smallFactory();
  assert.deepEqual(codes(trace(db, 'B-2', 'backward')), ['B-1', 'B-2', 'L-1', 'L-2', 'M-1']);
  assert.deepEqual(codes(trace(db, 'B-1', 'backward')), ['B-1', 'L-1', 'L-2', 'M-1']);
});

test('a code that nothing used returns only itself', () => {
  assert.deepEqual(codes(trace(smallFactory(), 'L-4', 'forward')), ['L-4']);
});

test('codes can be typed in small letters with spaces around them', () => {
  assert.equal(trace(smallFactory(), ' l-1 ').start.code, 'L-1');
});

test('unknown codes and directions are refused', () => {
  const db = smallFactory();
  assert.throws(() => trace(db, 'L-99'), { status: 404, message: /L-99/ });
  assert.throws(() => trace(db, 'L-1', 'constructor'), { status: 400 });
});

test('a loop in damaged data does not trace forever', () => {
  const db = smallFactory();
  // recordBatch would refuse this, so write it straight into the table: B-2 feeds the mix it came from.
  db.exec("INSERT INTO batch_inputs (batch_code, source_code, used_g) VALUES ('M-1', 'B-2', 1000)");
  assert.deepEqual(codes(trace(db, 'M-1', 'forward')), ['B-1', 'B-2', 'M-1']);
});

test('forward and backward agree for every lot and batch in the demo data', () => {
  const db = openDb();
  seed(db, '2026-06-15');
  const all = db.prepare('SELECT code, kind FROM items').all();
  const pairs = (direction) => all.flatMap(({ code }) =>
    codes(trace(db, code, direction)).map((other) => (direction === 'forward' ? `${code} > ${other}` : `${other} > ${code}`))).sort();
  const forward = pairs('forward');
  assert.ok(forward.length > 200);
  assert.deepEqual(forward, pairs('backward'));
});

test('mass balance: the stock of every item matches the raw tables and is never below zero', () => {
  const db = openDb();
  seed(db, '2026-06-15');
  const items = db.prepare('SELECT * FROM items').all();
  assert.equal(items.length, 25 + 32);
  // Add up each code from the raw tables, so a mistake inside the view cannot hide itself.
  const perCode = (sql) => new Map(db.prepare(sql).all().map((row) => [row.code, row.g]));
  const total = perCode('SELECT code, received_g AS g FROM lots UNION ALL SELECT code, made_g FROM batches');
  const used = perCode('SELECT input_code AS code, sum(used_g) AS g FROM batch_inputs GROUP BY input_code');
  const shipped = perCode('SELECT batch_code AS code, sum(shipped_g) AS g FROM shipments GROUP BY batch_code');
  for (const { code, total_g, used_g, shipped_g, left_g } of items) {
    const expected = [total.get(code), used.get(code) ?? 0, shipped.get(code) ?? 0];
    assert.deepEqual([total_g, used_g, shipped_g], expected, code);
    assert.equal(left_g, expected[0] - expected[1] - expected[2], code);
    assert.ok(left_g >= 0, `${code} has less than nothing left`);
  }
});

test('the same seed gives the same data', () => {
  const dump = () => {
    const db = openDb();
    seed(db, '2026-06-15');
    return JSON.stringify(db.prepare('SELECT * FROM items').all());
  };
  assert.equal(dump(), dump());
});

test('recall list: its weights add up to shipped plus in stock', () => {
  const lines = recallCsv(smallFactory(), 'L-1').trim().split('\r\n').slice(1);
  const weights = lines.map((line) => Number(line.split(',').at(-1)));
  assert.equal(lines.length, 3 + 4); // three deliveries, four items to block
  assert.equal(weights.reduce((a, b) => a + b), 60 + 135);
});

test('recall list: text that looks like a formula is made harmless', () => {
  for (const nasty of ['=HYPERLINK("http://x.test")', '+1', '-1', '@SUM(A1)', '\t=1', ' =1', '\uFF1D1']) {
    const db = smallFactory();
    db.prepare("UPDATE batches SET product = ? WHERE code = 'B-1'").run(nasty);
    assert.ok(recallCsv(db, 'B-1').includes(`"'${nasty.replaceAll('"', '""')}"`), nasty);
  }
});
