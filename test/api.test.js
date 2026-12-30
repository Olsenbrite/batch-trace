import assert from 'node:assert/strict';
import { on } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { createApp } from '../server/app.js';
import { batch, smallFactory } from './helpers.js';

let db, server, url;

beforeEach(async () => {
  server?.close();
  db = smallFactory();
  server = createApp(db);
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (body) => fetch(`${url}/api/batches`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const stock = (code) => db.prepare('SELECT left_g FROM items WHERE code = ?').get(code)?.left_g;

// Sends a batch that must be refused, and checks that nothing at all was written.
async function refuses(changes, status, message) {
  const count = () => db.prepare('SELECT (SELECT count(*) FROM batches) + (SELECT count(*) FROM batch_inputs) AS n').get().n;
  const before = count();
  const response = await post(batch(changes));
  assert.equal(response.status, status);
  assert.match((await response.json()).error, message);
  assert.equal(count(), before);
}

test('records a batch, takes the stock and can trace it', async () => {
  const response = await post(batch({ inputs: [{ code: 'l-1', used_g: 40000 }] })); // exactly what is left
  assert.equal(response.status, 201);
  assert.equal((await response.json()).left_g, 9000);
  assert.equal(stock('L-1'), 0);
  const { items } = await (await fetch(`${url}/api/trace?code=L-1`)).json();
  assert.ok(items.some((item) => item.code === 'B-9'));
});

test('refuses more than is left of a lot', () => refuses({ inputs: [{ code: 'L-1', used_g: 40001 }] }, 422, /L-1 has only 40 kg left/));
test('refuses more than is left of a mix', () => refuses({ inputs: [{ code: 'M-1', used_g: 10001 }] }, 422, /M-1 has only 10 kg left/));
test('counts shipped weight as gone', () => refuses({ inputs: [{ code: 'B-1', used_g: 25001 }] }, 422, /B-1 has only 25 kg left/));
test('refuses an expired lot', () => refuses({ inputs: [{ code: 'L-3', used_g: 1000 }] }, 422, /L-3 expired on 2026-01-31/));
test('refuses a lot that had not arrived yet', () => refuses({ inputs: [{ code: 'L-4', used_g: 1000 }] }, 422, /L-4 was not here yet/));
test('refuses an unknown code', () => refuses({ inputs: [{ code: 'L-77', used_g: 1000 }] }, 422, /L-77/));
test('refuses a batch that feeds itself', () => refuses({ inputs: [{ code: ' b-9', used_g: 1000 }] }, 422, /B-9 cannot be an ingredient of itself/));
test('refuses a code that is already used', () => refuses({ code: 'M-1' }, 409, /M-1 is already used/));
test('refuses the code of a lot for a batch', () => refuses({ code: 'L-2' }, 409, /L-2 is already used/));

test('refuses the same lot on two lines, which could hide using too much', () =>
  refuses({ inputs: [{ code: 'L-1', used_g: 30000 }, { code: 'L-1', used_g: 30000 }] }, 422, /listed twice/));

test('one bad ingredient cancels the whole batch, with the stock of the good one', async () => {
  await refuses({ inputs: [{ code: 'L-1', used_g: 5000 }, { code: 'L-3', used_g: 1000 }] }, 422, /L-3 expired/);
  assert.equal(stock('L-1'), 40000);
});

test('two people cannot use the same stock at the same moment', async () => {
  const inputs = [{ code: 'L-1', used_g: 30000 }]; // 40 kg left, so only one can have 30
  const responses = await Promise.all([post(batch({ code: 'B-8', inputs })), post(batch({ code: 'B-9', inputs }))]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 422]);
  assert.equal(stock('L-1'), 10000);
});

test('a second connection waits for the write lock, then sees the new stock', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'batch-trace-'));
  const file = join(folder, 'trace.db');
  const first = smallFactory(file);
  // The first writer takes 30 of the 40 kg, but has not finished yet.
  first.exec("BEGIN IMMEDIATE; INSERT INTO batch_inputs (batch_code, lot_code, used_g) VALUES ('B-1', 'L-1', 30000)");

  const second = new Worker(new URL('./second-writer.js', import.meta.url), { workerData: file });
  const messages = on(second, 'message');
  await messages.next(); // ready: it now asks for 30 kg too
  await wait(200);
  first.exec('COMMIT');
  const { value: [answer] } = await messages.next();
  assert.match(answer, /L-1 has only 10 kg left/);

  first.close();
  await second.terminate();
  rmSync(folder, { recursive: true });
});

test('refuses values that make no sense', async () => {
  await refuses({ code: '=1+1' }, 422, /batch code/);
  await refuses({ kind: 'soup' }, 422, /mix or finished/);
  await refuses({ product: ' ' }, 422, /product name/);
  await refuses({ made_on: '2026-02-30' }, 422, /real made on date/);
  const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  await refuses({ made_on: inTwoDays, use_by: '2099-01-01' }, 422, /in the future/);
  await refuses({ use_by: '2026-02-01' }, 422, /before the made on date/);
  await refuses({ made_g: 0 }, 422, /weight made/);
  await refuses({ inputs: [] }, 422, /at least one ingredient/);
  for (const used_g of [-5000, 0.5, '1000', null]) await refuses({ inputs: [{ code: 'L-1', used_g }] }, 422, /weight of L-1/);
});

test('answers bad requests without breaking', async () => {
  assert.equal((await post(null)).status, 422);
  const json = { 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${url}/api/batches`, { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await fetch(`${url}/api/batches`, { method: 'POST', headers: json, body: '{' })).status, 400);
  assert.equal((await fetch(`${url}/api/batches`, { method: 'POST', headers: json, body: 'x'.repeat(200_000) })).status, 413);
  assert.equal((await fetch(`${url}/api/recall.csv?code=nope`)).status, 404);
  assert.equal((await fetch(`${url}//`)).status, 404);
  assert.equal((await fetch(`${url}/..%2fpackage.json`)).status, 404);
});
