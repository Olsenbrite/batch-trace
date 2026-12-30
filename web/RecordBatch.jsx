import { useRef, useState } from 'react';
import { api, kg, showDate } from './shared.jsx';

const toGrams = (kilograms) => Math.round(Number(kilograms) * 1000);
const newRow = () => ({ id: crypto.randomUUID(), code: '', kg: '' });

export function RecordBatch({ items, onSaved, onTrace }) {
  const [rows, setRows] = useState([newRow()]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(null);
  const addButton = useRef(null);

  const change = (id, field, value) => setRows(rows.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  const find = (code) => items.find((item) => item.code === code.trim().toUpperCase());

  function remove(id) {
    setRows(rows.filter((row) => row.id !== id));
    addButton.current.focus(); // the pressed button is about to disappear, and the focus with it
  }

  // The server makes every decision about stock, dates and codes. This form only shows its answer.
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { made_kg, ...batch } = Object.fromEntries(new FormData(form));
    setError('');
    setSaved(null);
    try {
      setSaved(await api('batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...batch,
          made_g: toGrams(made_kg),
          inputs: rows.map((row) => ({ code: row.code, used_g: toGrams(row.kg) })),
        }),
      }));
      form.reset();
      setRows([newRow()]);
      onSaved();
    } catch (problem) {
      setError(problem.message);
    }
  }

  return (
    <form className="record" onSubmit={save}>
      <h2>Record a batch</h2>
      <div className="fields">
        <label>Batch code<input name="code" required autoComplete="off" autoCapitalize="characters" /></label>
        <label>Product<input name="product" required maxLength="60" autoComplete="off" /></label>
        <label>Type
          <select name="kind" defaultValue="finished">
            <option value="finished">Finished product</option>
            <option value="mix">Mix, used in later batches</option>
          </select>
        </label>
        <label>Weight made (kg)<input name="made_kg" type="number" min="0.001" step="0.001" required /></label>
        <label>Made on<input name="made_on" type="date" required defaultValue={new Date().toLocaleDateString('en-CA')} /></label>
        <label>Use by<input name="use_by" type="date" required /></label>
      </div>

      {rows.map((row, index) => {
        const item = find(row.code);
        return (
          <fieldset key={row.id} className="ingredient">
            <legend>Ingredient {index + 1}</legend>
            <label>Lot or batch code
              <input list="stock" required autoComplete="off" value={row.code} onChange={(event) => change(row.id, 'code', event.target.value)} />
            </label>
            <label>Weight used (kg)
              <input type="number" min="0.001" step="0.001" required value={row.kg} onChange={(event) => change(row.id, 'kg', event.target.value)} />
            </label>
            {rows.length > 1 && (
              <button type="button" onClick={() => remove(row.id)}>
                Remove<span className="hidden"> ingredient {index + 1}</span>
              </button>
            )}
            {item && <p>{item.name}: {kg(item.left_g)} left, use by {showDate(item.use_by)}</p>}
          </fieldset>
        );
      })}
      <datalist id="stock">
        {items.filter((item) => item.left_g > 0).map((item) => <option key={item.code} value={item.code} label={`${item.name}, ${kg(item.left_g)} left`} />)}
      </datalist>

      <button type="button" ref={addButton} onClick={() => setRows([...rows, newRow()])}>Add ingredient</button>
      <p role="alert" className="error">{error}</p>
      <button type="submit" className="main-button">Save batch</button>
      <div role="status">
        {saved && (
          <p className="saved">
            Saved {saved.code}, {kg(saved.total_g)} of {saved.name}.{' '}
            <button type="button" onClick={() => onTrace(saved.code, 'backward')}>See what went into {saved.code}</button>
          </p>
        )}
      </div>
    </form>
  );
}
