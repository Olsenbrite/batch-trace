import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Opens the database and creates the tables the first time.
export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 });
  const isNew = !db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'lots'").get();
  if (isNew) db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  return db;
}

// A request the user can fix. Anything else that is thrown is a bug and becomes a 500.
export class RuleError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}
