// Runs in its own thread with its own connection, like a second copy of the server on the same file.
import { parentPort, workerData } from 'node:worker_threads';
import { recordBatch } from '../server/batches.js';
import { openDb } from '../server/db.js';
import { batch } from './helpers.js';

const db = openDb(workerData);
parentPort.postMessage('ready');
let answer = 'saved';
try {
  recordBatch(db, batch({ inputs: [{ code: 'L-1', used_g: 30000 }] }));
} catch (error) {
  answer = error.message;
}
db.close();
parentPort.postMessage(answer);
