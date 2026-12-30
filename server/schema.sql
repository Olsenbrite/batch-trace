-- All weights are whole grams, so sums are exact (0.1 + 0.2 is not 0.3 in decimals on a computer).
-- All dates are 'YYYY-MM-DD' text, so comparing the text compares the dates.

CREATE TABLE suppliers (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE customers (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL
) STRICT;

CREATE TABLE lots (
  code        TEXT PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES suppliers (id),
  material    TEXT NOT NULL,
  received_on TEXT NOT NULL,
  use_by      TEXT NOT NULL,
  received_g  INTEGER NOT NULL CHECK (received_g > 0)
) STRICT;

CREATE TABLE batches (
  code    TEXT PRIMARY KEY,
  kind    TEXT NOT NULL CHECK (kind IN ('mix', 'finished')),
  product TEXT NOT NULL,
  made_on TEXT NOT NULL,
  use_by  TEXT NOT NULL,
  made_g  INTEGER NOT NULL CHECK (made_g > 0)
) STRICT;

-- An input is either a supplier lot or an earlier batch, never both.
CREATE TABLE batch_inputs (
  batch_code  TEXT NOT NULL REFERENCES batches (code),
  lot_code    TEXT REFERENCES lots (code),
  source_code TEXT REFERENCES batches (code),
  used_g      INTEGER NOT NULL CHECK (used_g > 0),
  input_code  TEXT GENERATED ALWAYS AS (coalesce(lot_code, source_code)) VIRTUAL,
  CHECK ((lot_code IS NULL) <> (source_code IS NULL)),
  CHECK (source_code <> batch_code)
) STRICT;
CREATE UNIQUE INDEX inputs_of_batch ON batch_inputs (batch_code, input_code);
CREATE INDEX batches_using_input ON batch_inputs (input_code);

CREATE TABLE shipments (
  id          INTEGER PRIMARY KEY,
  batch_code  TEXT NOT NULL REFERENCES batches (code),
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  shipped_on  TEXT NOT NULL,
  shipped_g   INTEGER NOT NULL CHECK (shipped_g > 0)
) STRICT;
CREATE INDEX shipments_of_batch ON shipments (batch_code);

-- One list of everything that has a code, with its balance worked out from the records.
-- The sums are subqueries, not joins: joining inputs and shipments together would multiply the rows.
CREATE VIEW items AS
WITH stock AS (
  SELECT lots.code, 'lot' AS kind, material AS name, suppliers.name AS supplier,
         received_on AS available_on, use_by, received_g AS total_g, 0 AS shipped_g
  FROM lots JOIN suppliers ON suppliers.id = supplier_id
  UNION ALL
  SELECT code, kind, product, NULL, made_on, use_by, made_g,
         (SELECT coalesce(sum(shipped_g), 0) FROM shipments WHERE batch_code = batches.code)
  FROM batches
),
used AS (
  SELECT *, (SELECT coalesce(sum(used_g), 0) FROM batch_inputs WHERE input_code = stock.code) AS used_g
  FROM stock
)
SELECT *, total_g - used_g - shipped_g AS left_g FROM used;
