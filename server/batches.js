import { RuleError } from './db.js';
import { tidyCode } from './trace.js';

const isGrams = (value) => Number.isSafeInteger(value) && value > 0;
const kg = (grams) => `${grams / 1000} kg`;

function isDate(text) {
  if (!/^\d{4}-\d\d-\d\d$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  // 2026-02-30 can roll over to March, so check that the date comes back unchanged.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

// The date where it is latest on Earth (UTC+14), so nobody's own "today" is ever refused.
const latestToday = () => new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);

// Checks everything that needs no database.
function checkForm(body) {
  const code = tidyCode(body?.code);
  const product = String(body?.product ?? '').trim();
  const { kind, made_on, use_by, made_g } = body ?? {};
  const inputs = Array.isArray(body?.inputs)
    ? body.inputs.map((input) => ({ code: tidyCode(input?.code), used_g: input?.used_g }))
    : [];

  if (!/^[A-Z][A-Z0-9-]{1,19}$/.test(code)) throw new RuleError('The batch code needs 2 to 20 letters, digits or dashes, starting with a letter.');
  if (kind !== 'mix' && kind !== 'finished') throw new RuleError('Choose mix or finished product.');
  if (!product || product.length > 60) throw new RuleError('The product name needs 1 to 60 characters.');
  if (!isDate(made_on) || !isDate(use_by)) throw new RuleError('Enter a real made on date and use by date.');
  if (made_on > latestToday()) throw new RuleError('The made on date is in the future.');
  if (use_by < made_on) throw new RuleError('The use by date is before the made on date.');
  if (!isGrams(made_g)) throw new RuleError('The weight made must be more than zero.');
  if (!inputs.length) throw new RuleError('Add at least one ingredient.');

  const seen = new Set();
  for (const input of inputs) {
    if (input.code === code) throw new RuleError(`${code} cannot be an ingredient of itself.`);
    if (seen.has(input.code)) throw new RuleError(`${input.code} is listed twice. Add the weights together on one line.`);
    if (!isGrams(input.used_g)) throw new RuleError(`The weight of ${input.code || 'each ingredient'} must be more than zero.`);
    seen.add(input.code);
  }
  return { code, kind, product, made_on, use_by, made_g, inputs };
}

export function recordBatch(db, body) {
  const { inputs, ...batch } = checkForm(body);
  const findItem = db.prepare('SELECT * FROM items WHERE code = ?');

  // IMMEDIATE takes the write lock now, so nobody can use the stock between our check and our write.
  db.exec('BEGIN IMMEDIATE');
  try {
    if (findItem.get(batch.code)) throw new RuleError(`The code ${batch.code} is already used.`, 409);
    db.prepare(`INSERT INTO batches (code, kind, product, made_on, use_by, made_g)
      VALUES (:code, :kind, :product, :made_on, :use_by, :made_g)`).run(batch);

    for (const { code, used_g } of inputs) {
      const item = findItem.get(code);
      if (!item) throw new RuleError(`No lot or batch has the code "${code}".`);
      if (item.available_on > batch.made_on) throw new RuleError(`${code} was not here yet on ${batch.made_on}. It dates from ${item.available_on}.`);
      if (item.use_by < batch.made_on) throw new RuleError(`${code} expired on ${item.use_by}.`);
      if (item.left_g < used_g) throw new RuleError(`${code} has only ${kg(item.left_g)} left. You entered ${kg(used_g)}.`);
      const column = item.kind === 'lot' ? 'lot_code' : 'source_code';
      db.prepare(`INSERT INTO batch_inputs (batch_code, ${column}, used_g) VALUES (?, ?, ?)`).run(batch.code, code, used_g);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return findItem.get(batch.code);
}
