import { useEffect, useRef } from 'react';
import { KINDS, kg, plural, showDate } from './shared.jsx';

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

export function TraceForm({ items, question, onChange, onTrace }) {
  const { code, direction } = question;

  const option = (value, problem, ask) => (
    <label className="option">
      <input type="radio" name="direction" checked={direction === value} onChange={() => onChange({ code, direction: value })} />
      <span>{problem} <strong>{ask}</strong></span>
    </label>
  );

  return (
    <form className="ask" onSubmit={(event) => { event.preventDefault(); onTrace(code, direction); }}>
      <fieldset>
        <legend>What happened?</legend>
        {option('forward', 'A lot or batch is bad.', 'Where did it go?')}
        {option('backward', 'A pack came back.', 'What went into it?')}
      </fieldset>
      <div className="code-field">
        <label htmlFor="code">Lot or batch code</label>
        <input id="code" list="codes" value={code} onChange={(event) => onChange({ code: event.target.value, direction })}
          required autoComplete="off" autoCapitalize="characters" aria-describedby="code-hint" />
        <button type="submit" className="main-button">Trace</button>
        <p id="code-hint">Type a code or pick from the list. Lots start with L, mixes with M and finished batches with B. Try L-109 or B-307.</p>
      </div>
      <datalist id="codes">
        {items.map((item) => <option key={item.code} value={item.code} label={`${item.name}, ${KINDS[item.kind].toLowerCase()}`} />)}
      </datalist>
    </form>
  );
}

function Code({ code, onTrace }) {
  return (
    <button type="button" className="code" onClick={() => onTrace(code, 'forward')}>
      {code}<span className="hidden"> see where it went</span>
    </button>
  );
}

// One line of the chain, then everything one step further along, drawn by the same component.
// shortcut: a batch reached by two routes is drawn twice, group them if chains get much longer.
// path holds the codes above this one. A code that is already in it is a loop in bad data, so stop there.
function Branch({ code, used_g, path = [], result, names, onTrace }) {
  const forward = result.direction === 'forward';
  const isLoop = path.includes(code);
  const next = isLoop ? [] : result.links
    .filter((link) => code === (forward ? link.input_code : link.batch_code))
    .map((link) => ({ code: forward ? link.batch_code : link.input_code, used_g: link.used_g }));
  return (
    <li>
      <Code code={code} onTrace={onTrace} /> <span className="name">{names.get(code)}</span>
      {used_g && <span className="quiet"> {forward ? `took ${kg(used_g)}` : `${kg(used_g)} went in`}</span>}
      {isLoop && <span className="quiet"> (loop, see above)</span>}
      {next.length > 0 && (
        <ul>{next.map((step) => <Branch key={step.code} {...step} path={[...path, code]} result={result} names={names} onTrace={onTrace} />)}</ul>
      )}
    </li>
  );
}

function Label({ item, direction, onTrace }) {
  const isLot = item.kind === 'lot';
  const cells = [
    [isLot ? 'Received' : 'Made on', showDate(item.available_on)],
    ['Use by', showDate(item.use_by)],
    [isLot ? 'Weight received' : 'Weight made', kg(item.total_g)],
    ...(isLot ? [['Supplier', item.supplier]] : []),
  ];
  return (
    <div className="label">
      <p>{KINDS[item.kind]}</p>
      <p className="big-code">{item.code}</p>
      <p className="label-name">{item.name}</p>
      <dl>{cells.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {!isLot && (
        <button type="button" onClick={() => onTrace(item.code, direction === 'forward' ? 'backward' : 'forward')}>
          {direction === 'forward' ? 'See what went into it' : 'See where it went'}
        </button>
      )}
    </div>
  );
}

function Weights({ items, onTrace }) {
  const parts = [['shipped', 'Shipped', 'shipped_g'], ['used', 'Used in batches', 'used_g'], ['stock', 'In stock', 'left_g']];
  return (
    <section className="wide">
      <h3>Where the weight is now</h3>
      <ul className="rows">
        {items.map((item) => (
          <li key={item.code} className="weights">
            <span><Code code={item.code} onTrace={onTrace} /> {item.name}</span>
            <span className="bar" aria-hidden="true">
              {parts.map(([name, , key]) => <span key={name} className={name} style={{ flexGrow: item[key] }} />)}
            </span>
            <span className="amounts">
              {parts.filter(([, , key]) => item[key] > 0).map(([name, text, key]) => (
                <span key={name}><i className={name} aria-hidden="true" />{text} {kg(item[key])}</span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Customers({ shipments, code }) {
  const byCustomer = Object.values(Object.groupBy(shipments, (shipment) => shipment.customer));
  return (
    <section>
      <h3>Customers to call</h3>
      {byCustomer.length === 0 && <p>Nothing has been shipped, so there is nobody to call.</p>}
      <ul className="rows">
        {byCustomer.map((rows) => (
          <li key={rows[0].customer}>
            <strong>{rows[0].customer}</strong> <a href={`tel:${rows[0].phone.replaceAll(' ', '')}`}>{rows[0].phone}</a>
            <br />
            {kg(sum(rows, 'shipped_g'))} from {[...new Set(rows.map((row) => row.batch_code))].join(', ')}
          </li>
        ))}
      </ul>
      <a className="main-button" href={`/api/recall.csv?${new URLSearchParams({ code })}`} download>Download recall list (CSV)</a>
    </section>
  );
}

export function TraceResult({ result, onTrace }) {
  const { start, items, shipments, direction } = result;
  const forward = direction === 'forward';
  const heading = useRef(null);
  // Move the keyboard and the screen reader to the new answer.
  useEffect(() => heading.current.focus(), [result]);

  const others = items.filter((item) => item.code !== start.code);
  const count = (kind) => others.filter((item) => item.kind === kind).length;
  const batches = `${plural(count('finished'), 'finished batch', 'finished batches')} and ${plural(count('mix'), 'mix', 'mixes')}`;
  const names = new Map(items.map((item) => [item.code, item.name]));
  const customers = new Set(shipments.map((shipment) => shipment.customer)).size;

  return (
    <div className="result">
      <Label item={start} direction={direction} onTrace={onTrace} />
      <div className="answer">
        <h2 ref={heading} tabIndex={-1}>
          {forward
            ? `${start.code} went into ${batches}`
            : `${start.code} was made from ${plural(count('lot'), 'supplier lot')}`}
        </h2>
        {forward ? (
          <>
            <p className="figure shipped-figure"><strong>{kg(sum(items, 'shipped_g'))}</strong> shipped to {plural(customers, 'customer')}</p>
            <p className="figure stock-figure"><strong>{kg(sum(items, 'left_g'))}</strong> still in the warehouse, to block now</p>
          </>
        ) : (
          <p>{others.length > 0 ? `On the way it used ${batches}. ` : ''}Press a lot code to see every other batch that used it.</p>
        )}
      </div>
      <section>
        <h3>{forward ? 'The chain, from this code to the last batch' : 'The chain, from this code back to the suppliers'}</h3>
        <ul className="chain"><Branch code={start.code} result={result} names={names} onTrace={onTrace} /></ul>
      </section>
      {forward ? <Customers shipments={shipments} code={start.code} /> : (
        <section>
          <h3>Supplier lots inside</h3>
          <ul className="rows">
            {items.filter((item) => item.kind === 'lot').map((lot) => (
              <li key={lot.code}><Code code={lot.code} onTrace={onTrace} /> {lot.name}<br />{lot.supplier}, use by {showDate(lot.use_by)}</li>
            ))}
          </ul>
        </section>
      )}
      {forward && <Weights items={items} onTrace={onTrace} />}
    </div>
  );
}
