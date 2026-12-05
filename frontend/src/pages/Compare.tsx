import { useState } from 'react';
import { AppShell, useDocumentTitle } from '../components/common';
import type { AssessmentResult } from '../lib/model';
import { formatScore } from '../lib/model';

interface ExportShape { result?: AssessmentResult }
interface Loaded { name: string; result: AssessmentResult }

function parseExport(text: string, name: string): Loaded {
  const parsed = JSON.parse(text) as ExportShape;
  const result = parsed.result;
  if (!result || typeof result.score !== 'number' || !Array.isArray(result.domains)) {
    throw new Error('not a CyberPulse JSON result export');
  }
  return { name, result };
}

function CompareInput({ label, onLoad }: { label: string; onLoad: (value: Loaded) => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <label className="cp-card cp-compare-input">
      <strong>{label}</strong>
      <input type="file" accept="application/json,.json" onChange={(event) => {
        const file = event.target.files?.[0];
        setError(null);
        if (!file) return;
        void file.text().then((text) => onLoad(parseExport(text, file.name))).catch(() => setError('The selected file is not a valid CyberPulse JSON result export.'));
      }} />
      {error ? <p role="alert" className="cp-error-text">{error}</p> : null}
    </label>
  );
}

export function ComparePage() {
  useDocumentTitle('Compare exported results — CyberPulse');
  const [baseline, setBaseline] = useState<Loaded | null>(null);
  const [current, setCurrent] = useState<Loaded | null>(null);
  const rows = baseline && current ? current.result.domains.map((domain) => {
    const before = baseline.result.domains.find((item) => item.code === domain.code);
    const delta = domain.score !== null && before?.score != null ? domain.score - before.score : null;
    return { domain, before, delta };
  }) : [];
  const overallDelta = baseline && current ? current.result.score - baseline.result.score : null;
  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <p className="cp-eyebrow">Local comparison</p>
          <h1>Compare two exported CyberPulse results</h1>
          <p className="cp-lede cp-text-103">Select two JSON exports. Comparison is performed entirely in this browser; files are not uploaded or sent to the CyberPulse API.</p>
          <div className="cp-grid cp-grid--2 cp-align-start">
            <CompareInput label="Baseline export" onLoad={setBaseline} />
            <CompareInput label="Current export" onLoad={setCurrent} />
          </div>
          {baseline && current ? (
            <section aria-labelledby="comparison-result">
              <h2 id="comparison-result">Comparison</h2>
              <p><strong>Overall readiness:</strong> {formatScore(baseline.result.score)} → {formatScore(current.result.score)} / 100 {overallDelta !== null ? <span className={overallDelta >= 0 ? 'cp-delta-positive' : 'cp-delta-negative'}>({overallDelta >= 0 ? '+' : ''}{overallDelta.toFixed(1)})</span> : null}</p>
              <p className="cp-note">Baseline calculated {new Date(baseline.result.calculated_at).toLocaleString('en-GB')}; current calculated {new Date(current.result.calculated_at).toLocaleString('en-GB')}. Model versions: {baseline.result.model_version} → {current.result.model_version}.</p>
              {baseline.result.model_version !== current.result.model_version ? <div className="cp-alert cp-alert--warning"><p><strong>Different model versions.</strong> Domain movement may reflect model changes as well as organizational change.</p></div> : null}
              <div className="cp-table-wrap" tabIndex={0} aria-label="Scrollable domain comparison table">
                <table className="cp-table">
                  <caption className="visually-hidden">Domain score comparison</caption>
                  <thead><tr><th>Domain</th><th>Baseline</th><th>Current</th><th>Change</th></tr></thead>
                  <tbody>{rows.map(({ domain, before, delta }) => <tr key={domain.code}><td>{domain.code}. {domain.name}</td><td className="cp-numcell">{before?.score == null ? 'N/A' : formatScore(before.score)}</td><td className="cp-numcell">{domain.score == null ? 'N/A' : formatScore(domain.score)}</td><td className={`cp-numcell ${delta !== null ? (delta >= 0 ? 'cp-delta-positive' : 'cp-delta-negative') : ''}`}>{delta === null ? 'N/A' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          ) : <p className="cp-note">Select both files to view the comparison.</p>}
        </div>
      </section>
    </AppShell>
  );
}
