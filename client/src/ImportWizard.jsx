import { useState } from 'react';
import { api, post } from './api.js';
import { Modal, Button, Select, Field, FormError, Badge, useToast } from './ui.jsx';

export default function ImportWizard({ onClose, onDone }) {
  const toast = useToast();
  const [type, setType] = useState('companies'); const [file, setFile] = useState(null);
  const [prev, setPrev] = useState(null); const [map, setMap] = useState({}); const [dupe, setDupe] = useState('skip');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [result, setResult] = useState(null);

  const upload = async () => {
    setBusy(true); setErr('');
    try { const fd = new FormData(); fd.append('type', type); fd.append('file', file); const r = await api('/import/preview', { method: 'POST', form: fd }); setPrev(r.data); setMap(r.data.suggested); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const run = async (dryRun) => {
    setBusy(true); setErr('');
    try { const r = await post('/import/commit', { token: prev.token, mapping: map, onDuplicate: dupe, dryRun }); setResult(r.data); if (!dryRun) { toast(`Imported ${r.data.created} new, ${r.data.updated} updated`); onDone(); } }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (<Modal title="Import from CSV / XLSX" size="wide" onClose={onClose} footer={<><Button onClick={onClose}>Close</Button>
    {prev && <><Button loading={busy} onClick={() => run(true)}>Validate (dry run)</Button><Button variant="primary" loading={busy} disabled={result && !result.dryRun} onClick={() => run(false)}>Import</Button></>}
    {!prev && <Button variant="primary" loading={busy} disabled={!file} onClick={upload}>Continue</Button>}</>}>
    <FormError msg={err} />
    {!prev ? (<div className="grid">
      <Field label="What are you importing?"><Select value={type} onChange={(e) => setType(e.target.value)} options={[{ value: 'companies', label: 'Companies' }, { value: 'contacts', label: 'Contacts (matched to companies by domain)' }]} /></Field>
      <Field label="File (.csv or .xlsx, up to 5 MB, first row = headers)"><input type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files[0])} /></Field>
      <div className="alert info">Imported contact details are always saved as <b>unverified</b> – verify them with a source before marking them verified.</div></div>) : (
      <div className="grid"><p>{prev.total} rows found. Map your columns to CRM fields:</p>
        <div className="tbl-wrap"><table><thead><tr><th>Your column</th><th>Example</th><th>Maps to</th></tr></thead><tbody>
          {prev.headers.map((h, i) => (<tr key={i}><td className="cell-main">{h}</td><td className="cell-sub">{prev.sample[0]?.[i]}</td>
            <td><select className="select" aria-label={`Map ${h}`} value={map[i] || ''} onChange={(e) => setMap({ ...map, [i]: e.target.value })}><option value="">— ignore —</option>{Object.entries(prev.fields).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td></tr>))}</tbody></table></div>
        {type === 'companies' && <Field label="When a domain already exists"><Select value={dupe} onChange={(e) => setDupe(e.target.value)} options={[{ value: 'skip', label: 'Skip (keep existing record)' }, { value: 'update', label: 'Update existing record' }]} /></Field>}
        {result && (<div className={`alert ${result.errors.length ? 'warn' : 'ok'}`} style={{ display: 'block' }}><b>{result.dryRun ? 'Validation result' : 'Import complete'}:</b> {result.created} to create · {result.updated} to update · {result.skipped} skipped · {result.errors.length} errors
          {result.duplicates.length > 0 && <details><summary>{result.duplicates.length} duplicates</summary>{result.duplicates.map((d, i) => <div key={i}>Row {d.row}: {d.domain || d.email} – {d.reason}</div>)}</details>}
          {result.errors.length > 0 && <details open><summary>Errors</summary>{result.errors.map((d, i) => <div key={i}>Row {d.row}: {d.message}</div>)}</details>}</div>)}</div>)}</Modal>);
}
