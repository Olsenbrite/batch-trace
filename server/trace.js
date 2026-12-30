import { RuleError } from './db.js';

// Both queries start from one code and keep following batch_inputs until nothing new turns up.
// UNION (not UNION ALL) drops codes already found, so even a loop in bad data cannot run forever.
const CHAIN = {
  // Where did it go? From an input to the batches that used it.
  forward: `WITH RECURSIVE chain (code) AS (
    SELECT :code
    UNION
    SELECT batch_inputs.batch_code FROM batch_inputs JOIN chain ON batch_inputs.input_code = chain.code
  ) `,
  // What went into it? From a batch to its inputs.
  backward: `WITH RECURSIVE chain (code) AS (
    SELECT :code
    UNION
    SELECT batch_inputs.input_code FROM batch_inputs JOIN chain ON batch_inputs.batch_code = chain.code
  ) `,
};

export const tidyCode = (code) => String(code ?? '').trim().toUpperCase();

export function trace(db, rawCode, direction = 'forward') {
  const code = tidyCode(rawCode);
  if (!Object.hasOwn(CHAIN, direction)) throw new RuleError('Direction must be forward or backward.', 400);
  const start = db.prepare('SELECT * FROM items WHERE code = ?').get(code);
  if (!start) throw new RuleError(`No lot or batch has the code "${code}".`, 404);

  const query = (sql) => db.prepare(CHAIN[direction] + sql).all({ code });
  const items = query('SELECT items.* FROM items JOIN chain USING (code) ORDER BY available_on, code');
  const links = query(`SELECT input_code, batch_code, used_g FROM batch_inputs
    WHERE input_code IN (SELECT code FROM chain) AND batch_code IN (SELECT code FROM chain)
    ORDER BY batch_code, input_code`);
  const shipments = query(`SELECT batch_code, product, customers.name AS customer, phone, shipped_on, shipped_g
    FROM shipments JOIN chain ON chain.code = batch_code
    JOIN batches ON batches.code = batch_code JOIN customers ON customers.id = customer_id
    ORDER BY customer, batch_code, shipped_on`);
  return { direction, start, items, links, shipments };
}

// A spreadsheet runs a cell that starts with one of these as a formula. A leading ' makes it plain text.
const FORMULA = /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/;

function csvCell(value) {
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  return `"${(FORMULA.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

// The recall list: one row per delivery to call about, then one row per item to block in the warehouse.
export function recallCsv(db, rawCode) {
  const { items, shipments } = trace(db, rawCode, 'forward');
  const rows = [
    ['Action', 'Code', 'Product', 'Customer', 'Phone', 'Shipped on', 'Kg'],
    ...shipments.map((s) => ['Call customer', s.batch_code, s.product, s.customer, s.phone, s.shipped_on, s.shipped_g / 1000]),
    ...items.filter((i) => i.left_g > 0).map((i) => ['Block in warehouse', i.code, i.name, '', '', '', i.left_g / 1000]),
  ];
  // The first character tells Excel that the file is UTF-8.
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',') + '\r\n').join('');
}
