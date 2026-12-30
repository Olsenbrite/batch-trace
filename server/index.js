import { createApp } from './app.js';
import { openDb } from './db.js';
import { seed } from './seed.js';

const { DB_FILE = 'data/trace.db', HOST = '127.0.0.1', PORT = 3000 } = process.env;

const db = openDb(DB_FILE);
if (!db.prepare('SELECT 1 FROM lots').get()) seed(db);

createApp(db).listen(PORT, HOST, () => console.log(`batch-trace is running on http://localhost:${PORT}`));

// Inside a container Node must handle the stop signal itself, or "docker stop" waits ten seconds.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit());
