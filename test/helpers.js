import { recordBatch } from '../server/batches.js';
import { openDb } from '../server/db.js';

// A tiny factory with numbers that are easy to check by hand:
// 100 kg chilli (L-1) -> 50 kg mix (M-1) -> 80 kg sauce (B-1) -> 5 kg back into the next sauce (B-2).
// L-2 is tomato. L-3 has expired. Nothing uses L-4.
export function smallFactory(file) {
  const db = openDb(file);
  db.exec(`
    INSERT INTO suppliers VALUES (1, 'Test Supplier');
    INSERT INTO customers VALUES (1, 'Shop One', '01 555 0101'), (2, 'Shop Two', '01 555 0102');
    INSERT INTO lots VALUES
      ('L-1', 1, 'Chilli', '2026-01-01', '2026-12-31', 100000),
      ('L-2', 1, 'Tomato', '2026-01-01', '2026-12-31', 200000),
      ('L-3', 1, 'Garlic', '2026-01-01', '2026-01-31', 50000),
      ('L-4', 1, 'Salt',   '2026-02-15', '2026-12-31', 10000);
  `);
  recordBatch(db, batch({ code: 'M-1', kind: 'mix', made_g: 50000, inputs: [{ code: 'L-1', used_g: 60000 }] }));
  recordBatch(db, batch({ code: 'B-1', made_g: 80000, inputs: [{ code: 'M-1', used_g: 40000 }, { code: 'L-2', used_g: 45000 }] }));
  recordBatch(db, batch({ code: 'B-2', made_g: 70000, inputs: [{ code: 'B-1', used_g: 5000 }, { code: 'L-2', used_g: 70000 }] }));
  db.exec(`INSERT INTO shipments (batch_code, customer_id, shipped_on, shipped_g) VALUES
    ('B-1', 1, '2026-02-03', 30000), ('B-1', 2, '2026-02-04', 20000), ('B-2', 2, '2026-02-05', 10000)`);
  return db;
}

export function batch(changes) {
  return {
    code: 'B-9', kind: 'finished', product: 'Test sauce', made_on: '2026-02-02', use_by: '2026-08-01',
    made_g: 9000, inputs: [{ code: 'L-1', used_g: 10000 }], ...changes,
  };
}
