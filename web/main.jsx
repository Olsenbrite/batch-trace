import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RecordBatch } from './RecordBatch.jsx';
import { api } from './shared.jsx';
import './style.css';
import { TraceForm, TraceResult } from './Trace.jsx';

function App() {
  const [view, setView] = useState('trace');
  const [items, setItems] = useState([]);
  const [question, setQuestion] = useState({ code: '', direction: 'forward' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const loadItems = () => api('items').then(setItems, (problem) => setError(problem.message));
  useEffect(() => { loadItems(); }, []);

  // A saved batch changes the stock and the chains, so an answer from before it must not stay on screen.
  function batchSaved() {
    setResult(null);
    setError('');
    loadItems();
  }

  async function runTrace(code, direction) {
    setView('trace');
    setQuestion({ code, direction }); // a code pressed in the answer also shows in the form
    try {
      setResult(await api(`trace?${new URLSearchParams({ code, direction })}`));
      setError('');
    } catch (problem) {
      setResult(null); // never leave an old answer under a new question
      setError(problem.message);
    }
  }

  const tab = (name, text) => (
    <button type="button" aria-current={view === name ? 'page' : undefined} onClick={() => setView(name)}>{text}</button>
  );

  return (
    <>
      <header>
        <div className="page">
          <h1>batch-trace</h1>
          <p>Tamarro Sauce Works, an invented company with invented data</p>
          <nav aria-label="Main">{tab('trace', 'Trace a code')}{tab('record', 'Record a batch')}</nav>
        </div>
      </header>
      <main className="page">
        {view === 'trace' ? (
          <>
            <TraceForm items={items} question={question} onChange={setQuestion} onTrace={runTrace} />
            <p role="alert" className="error">{error}</p>
            {result && <TraceResult result={result} onTrace={runTrace} />}
          </>
        ) : (
          <RecordBatch items={items} onSaved={batchSaved} onTrace={runTrace} />
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
