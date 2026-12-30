import { recordBatch } from './batches.js';

// Everything here is invented. The same seed number always gives the same data.
// Dates count back from today, so the demo never shows a warehouse full of expired stock.

const SUPPLIERS = ['Ostrel Farms', 'Quillmere Spice', 'Vandry Vinegar'];
const CUSTOMERS = [
  ['Corvane Foodhall', '01 555 0114'], ['Fennick Canteens', '01 555 0127'], ['Marlpit Grocers', '01 555 0139'],
  ['Osmery Market', '01 555 0152'], ['Tindle and Rook Deli', '01 555 0168'],
];
// name: [supplier number, kg in one delivery, days until use by]
const MATERIALS = {
  'Tomato paste': [1, 210, 60], 'Garlic puree': [1, 104, 40], 'Chilli powder': [2, 28, 200],
  Salt: [2, 19, 700], Sugar: [2, 35, 400], Vinegar: [3, 115, 300],
};
// Made in this order in every run, because a mix must exist before it can be used.
const RECIPES = [
  { product: 'Spice base', kind: 'mix', days: 30, uses: { 'Chilli powder': 12, Salt: 8, 'Garlic puree': 20 } },
  { product: 'Hot sauce base', kind: 'mix', days: 30, uses: { 'Tomato paste': 90, Vinegar: 30, 'Spice base': 20 } },
  { product: 'Hot tomato sauce', kind: 'finished', days: 180, uses: { 'Hot sauce base': 115, Sugar: 15 } },
  { product: 'Garlic chilli dip', kind: 'finished', days: 120, uses: { 'Spice base': 14, 'Garlic puree': 25, Vinegar: 20 } },
];

// Small random number generator (mulberry32): Math.random cannot be given a seed.
function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function seed(db, today = new Date().toISOString().slice(0, 10), seedNumber = 7) {
  const random = randomFrom(seedNumber);
  const day = (offset) => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);
  const grams = (kg) => Math.round(kg * 10) * 100; // scales that read to 0.1 kg

  const addSupplier = db.prepare('INSERT INTO suppliers (name) VALUES (?)');
  SUPPLIERS.forEach((name) => addSupplier.run(name));
  const addCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)');
  CUSTOMERS.forEach((customer) => addCustomer.run(...customer));

  // Four deliveries of every material, eight days apart, plus one lot that has expired.
  const addLot = db.prepare('INSERT INTO lots VALUES (?, ?, ?, ?, ?, ?)');
  let lotNumber = 101;
  for (const received of [-34, -26, -18, -10]) {
    for (const [name, [supplier, kg, days]] of Object.entries(MATERIALS)) {
      addLot.run(`L-${lotNumber++}`, supplier, name, day(received), day(received + days), grams(kg));
    }
  }
  addLot.run(`L-${lotNumber}`, 2, 'Smoked paprika', day(-90), day(-6), grams(18));

  // Eight production runs, four days apart. Oldest use by date is used first.
  const pick = db.prepare('SELECT code FROM items WHERE name = ? AND left_g >= ? AND available_on <= ? AND use_by >= ? ORDER BY use_by, code LIMIT 1');
  const next = { mix: 201, finished: 301 };
  for (let run = 0; run < 8; run++) {
    const madeOn = day(-32 + run * 4);
    for (const { product, kind, days, uses } of RECIPES) {
      const wanted = { ...uses };
      // Twice, 5 kg of finished sauce goes back into the next base. Factories call this rework.
      if (product === 'Hot sauce base' && (run === 3 || run === 6)) wanted['Hot tomato sauce'] = 5;
      const inputs = Object.entries(wanted).map(([name, kg]) => {
        const used_g = grams(kg * (0.9 + random() * 0.1));
        return { code: pick.get(name, used_g, madeOn, madeOn).code, used_g };
      });
      const total = inputs.reduce((sum, input) => sum + input.used_g, 0);
      recordBatch(db, {
        code: `${kind === 'mix' ? 'M' : 'B'}-${next[kind]++}`, kind, product, inputs,
        made_on: madeOn, use_by: day(-32 + run * 4 + days), made_g: grams((total * 0.95) / 1000),
      });
    }
  }

  // Each finished batch goes to two or three customers; the rest is still in the warehouse.
  const addShipment = db.prepare('INSERT INTO shipments (batch_code, customer_id, shipped_on, shipped_g) VALUES (?, ?, ?, ?)');
  for (const { code, left_g, available_on } of db.prepare("SELECT * FROM items WHERE kind = 'finished' ORDER BY code").all()) {
    const first = Math.floor(random() * CUSTOMERS.length);
    const drops = random() < 0.5 ? 2 : 3;
    for (let drop = 0; drop < drops; drop++) {
      const shippedOn = new Date(Date.parse(available_on) + (drop + 1) * 86_400_000).toISOString().slice(0, 10);
      addShipment.run(code, ((first + drop) % CUSTOMERS.length) + 1, shippedOn, grams((left_g * (0.2 + random() * 0.12)) / 1000));
    }
  }
}
