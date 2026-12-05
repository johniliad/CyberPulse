import { useEffect, useMemo, useRef, useState } from 'react';
import { ANSWER_OPTIONS, CONTROL_MAP, DOMAINS, MODEL, MODEL_INFO, QUESTIONS, formatScore, type AssessmentResult, type DomainResult, type OrganizationProfile } from '../lib/model';
import { STATUS_LABELS, domainStatus, portfolio, sortDomains, type DomainStatus } from '../lib/report';
import { ArchitectFooter, BriefDisclaimer, ConfirmActionModal, DisclaimerModal, SkipLink } from './common';
import { hrefFor, navigate } from '../lib/router';
import { api } from '../lib/api';
import { clearAuthStorage, getSessionToken } from '../lib/storage';

const fmt = (value: number | string | null | undefined) => formatScore(typeof value === 'string' ? Number(value) : value, 1);

function Status({ domain }: { domain: DomainResult }) {
  const status = domainStatus(domain);
  return (
    <span className={`cp-status cp-status-text-${status}`}>
      <span aria-hidden className={`cp-status-dot cp-status-bg-${status}`} />
      {domain.is_critical_gap ? 'Critical gap' : STATUS_LABELS[status]}
    </span>
  );
}

function Legend() {
  return (
    <ul className="cp-legend-list" aria-label="Domain status legend">
      {(['gap', 'watch', 'strength'] as const).map((status) => (
        <li key={status} className="cp-legend-item">
          <span aria-hidden className={`cp-status-dot cp-status-bg-${status}`} />
          {STATUS_LABELS[status]}
        </li>
      ))}
    </ul>
  );
}

function Ticks() {
  return (
    <div className="cp-ticks" aria-hidden>
      {[0, 25, 50, 75, 100].map((tick) => <span key={tick}>{tick}</span>)}
    </div>
  );
}

export function CriticalGapBanner({ domains }: { domains: Array<Pick<DomainResult, 'code' | 'name'>> }) {
  if (!domains.length) {
    return (
      <div className="cp-alert cp-alert--success" role="status">
        <div>
          <strong>No critical-domain gap detected</strong>
          <p>No designated critical domain is below the critical gap threshold.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="cp-alert cp-alert--danger" role="alert">
      <div>
        <strong>Critical gap requires attention</strong>
        <p>{domains.map((domain) => domain.name).join('; ')}</p>
      </div>
    </div>
  );
}

export function ReadinessVisual({ result }: { result: AssessmentResult }) {
  const score = result.score;
  const low = result.range_low;
  const high = result.range_high;
  const radius = 82;
  const circumference = 2 * Math.PI * radius;
  const x = (value: number) => 20 + (value / 100) * 280;
  return (
    <div className="cp-score-card cp-surface" aria-label={`Estimated readiness ${fmt(score)} out of 100, ${result.readiness_label}`}>
      <h2 className="visually-hidden">Cybersecurity readiness score and Likely Range</h2>
      <div className="cp-dial-wrap">
        <svg viewBox="0 0 220 170" aria-hidden>
          <circle cx="110" cy="104" r={radius} fill="none" stroke="#dce6e9" strokeWidth="13" />
          <circle
            cx="110"
            cy="104"
            r={radius}
            fill="none"
            stroke="#087e83"
            strokeWidth="13"
            strokeLinecap="round"
            strokeDasharray={`${(circumference * score) / 100} ${circumference}`}
            transform="rotate(-90 110 104)"
          />
          <text x="110" y="70" textAnchor="middle" fill="#526675" fontSize="9" letterSpacing="1">ESTIMATED READINESS</text>
          <text x="110" y="112" textAnchor="middle" fill="#102a3a" fontSize="44" fontWeight="800">{fmt(score)}</text>
          <text x="110" y="132" textAnchor="middle" fill="#526675" fontSize="11">/ 100</text>
        </svg>
      </div>
      <p className="cp-readiness-label">{result.readiness_label}</p>
      <p className="cp-note">Server-calculated deterministic score</p>
      <div className="cp-range-panel">
        <div className="cp-range-title">
          <h3 className="cp-range-heading">Likely Range</h3>
          <span className="cp-badge cp-badge--accent">{result.confidence} model confidence</span>
        </div>
        <svg viewBox="0 0 320 76" className="cp-range-svg" role="img" aria-label={`Likely range ${fmt(low)} to ${fmt(high)}, score ${fmt(score)}`}>
          <line x1="20" x2="300" y1="36" y2="36" stroke="#dce6e9" strokeWidth="8" strokeLinecap="round" />
          <line x1={x(low)} x2={x(high)} y1="36" y2="36" stroke="#087e83" strokeWidth="8" strokeLinecap="round" />
          <line x1={x(75)} x2={x(75)} y1="16" y2="56" stroke="#526675" strokeWidth="1.5" strokeDasharray="3 4" />
          <circle cx={x(score)} cy="36" r="8" fill="#102a3a" stroke="#fff" strokeWidth="3" />
          {[0, 25, 50, 75, 100].map((tick) => <text key={tick} x={x(tick)} y="68" textAnchor="middle" fill="#526675" fontSize="10">{tick}</text>)}
        </svg>
        <p className="cp-range-value cp-m0">{fmt(low)}–{fmt(high)}</p>
        <p className="cp-range-explainer">
          10th–90th percentile of {result.iterations.toLocaleString('en-GB')} seeded simulations; not a statistical confidence interval. Strength at 75 is a model interpretation band, not a regulatory pass threshold.
        </p>
      </div>
    </div>
  );
}

export function SummaryStats({ result }: { result: AssessmentResult }) {
  const { counts, applicable } = portfolio(result.domains);
  const critical = result.domains.filter((domain) => domain.is_critical_gap).length;
  const items = [
    [critical, critical === 1 ? 'critical gap' : 'critical gaps'],
    [applicable, 'applicable domains'],
    [counts.strength, 'strengths'],
  ] as const;
  return (
    <dl className="cp-grid cp-grid--3">
      {items.map(([value, label]) => (
        <div className="cp-card cp-flex-baseline" key={label}>
          <dt className="cp-color-muted">{label}</dt>
          <dd className="cp-summary-value">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PortfolioMix({ domains }: { domains: DomainResult[] }) {
  const { counts, applicable } = portfolio(domains);
  const segments = (['gap', 'watch', 'strength'] as const).map((status) => ({
    status,
    count: counts[status],
    percent: applicable ? (counts[status] / applicable) * 100 : 0,
  }));
  return (
    <section aria-labelledby="portfolio-mix-heading">
      <div className="cp-flex-between-wrap">
        <h2 id="portfolio-mix-heading" className="cp-m0">Portfolio mix</h2>
        <Legend />
      </div>
      <div className="cp-portfolio-bar" aria-label="Applicable domain distribution">
        {segments.filter((segment) => segment.percent > 0).map((segment) => (
          <div
            key={segment.status}
            title={`${segment.count} ${STATUS_LABELS[segment.status].toLowerCase()} domains · ${Math.round(segment.percent)}%`}
            className={`cp-portfolio-segment cp-status-bg-${segment.status} cp-w-${Math.max(1, Math.round(segment.percent))}`}
          >
            {Math.round(segment.percent)}%
          </div>
        ))}
      </div>
      <div className="cp-grid cp-grid--3 cp-mt-1">
        {segments.map((segment) => (
          <p className="cp-note cp-m0" key={segment.status}><strong className="cp-color-heading">{segment.count}</strong> {segment.status === 'strength' ? 'strengths' : segment.status === 'gap' ? 'gaps' : 'watch'}</p>
        ))}
      </div>
      <p className="cp-note">{counts.not_applicable} not applicable · excluded from the score and distribution</p>
    </section>
  );
}

function DomainBar({ domain, compact = false }: { domain: DomainResult; compact?: boolean }) {
  const status = domainStatus(domain);
  return (
    <div className={`cp-domain-row ${domain.is_critical_gap ? 'cp-domain-row--critical' : ''}`} title={`${domain.name} · ${domain.score === null ? 'N/A' : fmt(domain.score)} · ${domain.is_critical_gap ? 'Critical gap' : STATUS_LABELS[status]}. Maturity inferred from executive answers; no control assessed directly.`}>
      <span className="cp-domain-index">{domain.code}</span>
      <span className="cp-domain-name">{domain.name}</span>
      <span className="cp-domain-track" aria-hidden>
        <span className={`cp-domain-fill ${status === 'not_applicable' ? 'cp-domain-fill--na' : `cp-status-bg-${status}`} cp-w-${Math.round(domain.score ?? 0)}`} />
      </span>
      <span className={`cp-domain-score ${status === 'not_applicable' ? 'cp-domain-score--na' : ''}`}>
        {domain.score === null ? 'N/A' : fmt(domain.score)}{compact ? '' : <><br /><Status domain={domain} /></>}
      </span>
    </div>
  );
}

export function DomainReadinessMap({ domains }: { domains: DomainResult[] }) {
  const [filter, setFilter] = useState<'all' | 'gap' | 'watch' | 'strength'>('all');
  const { counts, applicable } = portfolio(domains);
  const visible = sortDomains(domains.filter((domain) => domainStatus(domain) !== 'not_applicable' && (filter === 'all' || domainStatus(domain) === filter)), 'score');
  return (
    <section aria-labelledby="domain-map-heading">
      <div className="cp-flex-between-wrap">
        <h2 id="domain-map-heading" className="cp-m0">Domain readiness map</h2>
        <Legend />
      </div>
      <div className="cp-btn-row cp-no-print cp-my-1" role="group" aria-label="Filter domains">
        {(['all', 'gap', 'watch', 'strength'] as const).map((status) => (
          <button key={status} type="button" className={`cp-btn cp-btn--small ${filter === status ? 'cp-btn--primary' : 'cp-btn--secondary'}`} aria-pressed={filter === status} onClick={() => setFilter(status)}>
            {status === 'all' ? 'All' : status === 'gap' ? 'Gaps' : status === 'strength' ? 'Strengths' : 'Watch'} ({status === 'all' ? applicable : counts[status]})
          </button>
        ))}
      </div>
      <div className="cp-ticks-width"><Ticks /></div>
      <div className="cp-domain-map">
        {visible.map((domain) => <DomainBar key={domain.code} domain={domain} />)}
        {!visible.length ? <p className="cp-note">No applicable domains in this category.</p> : null}
      </div>
      {counts.not_applicable > 0 ? (
        <div className="cp-mt-1">
          <p className="cp-note"><strong>Not applicable</strong></p>
          <div className="cp-btn-row">
            {domains.filter((domain) => domainStatus(domain) === 'not_applicable').map((domain) => <span key={domain.code} className="cp-badge cp-badge--muted">{domain.name} · N/A</span>)}
          </div>
        </div>
      ) : null}
    </section>
  );
}


type RemediationProfile = { horizon: 'Quick win' | 'Structural initiative'; effort: 'Low' | 'Medium' | 'High'; impact: 'Medium' | 'High'; evidence: string };

const AUTHORITY_RESOURCES = [
  ['NIS2 Directive (EU) 2022/2555', 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32022L2555'],
  ['ENISA NIS2 overview', 'https://www.enisa.europa.eu/topics/state-of-cybersecurity-in-the-eu/cybersecurity-policies/nis-directive-2'],
  ['Hellenic National Cybersecurity Authority', 'https://cyber.gov.gr/en/'],
] as const;

function remediationProfile(domainCode: string): RemediationProfile {
  const quick = ['3', '4', '7', '10', '11', '14', '17', '18', '19', '21'];
  const highImpact = ['2', '9', '10', '14', '16', '21', '23', '24'];
  const lowEffort = ['3', '4', '18'];
  const evidence = ['1','2','3','4','5','6','15'].includes(domainCode)
    ? 'approved policies, management minutes, risk register, audit report, corrective-action tracker'
    : ['8','11','14','16','17','19'].includes(domainCode)
      ? 'asset inventory, configuration baseline, vulnerability scan, remediation ticket, technical test evidence'
      : ['10','21','24'].includes(domainCode)
        ? 'access review, incident runbook, exercise record, reporting procedure, continuity test evidence'
        : 'owner assignment, implementation records, supplier or system evidence, test results, management review';
  return {
    horizon: quick.includes(domainCode) ? 'Quick win' : 'Structural initiative',
    effort: lowEffort.includes(domainCode) ? 'Low' : quick.includes(domainCode) ? 'Medium' : 'High',
    impact: highImpact.includes(domainCode) ? 'High' : 'Medium',
    evidence,
  };
}

function remediationControlFamilies(domainCode: string): string {
  return [...CONTROL_MAP.values()]
    .filter((control) => control.domain_code === domainCode)
    .slice(0, 6)
    .map((control) => control.control_code)
    .join(', ');
}

function exportRemediationCsv(result: AssessmentResult): void {
  const rows = [
    ['rank','domain_code','domain','score','control_families','horizon','effort','impact','owner','target_date','status','suggested_evidence','recommendation','resources'],
    ...result.recommendations.map((item, index) => {
      const profile = remediationProfile(item.domain_code);
      return [index + 1, item.domain_code, item.name, fmt(item.score), remediationControlFamilies(item.domain_code), profile.horizon, profile.effort, profile.impact, '', '', 'not started', profile.evidence, item.text, AUTHORITY_RESOURCES.map((resource) => resource[1]).join(' | ')];
    }),
  ];
  downloadCsv(`cyberpulse-${result.assessment_id}-remediation-plan.csv`, rows);
}

export function PrioritySequence({ result }: { result: AssessmentResult }) {
  const recommendations = result.recommendations;
  const [selected, setSelected] = useState<string | null>(null);
  const active = recommendations.find((item) => item.domain_code === selected);
  const activeDomain = result.domains.find((domain) => domain.code === selected);
  return (
    <section aria-labelledby="priority-heading">
      <div className="cp-flex-between-wrap">
        <h2 id="priority-heading" className="cp-m0">Recommended remediation sequence</h2>
        <div className="cp-btn-row">
          <Legend />
          <button type="button" className="cp-btn cp-btn--secondary cp-btn--small cp-no-print" onClick={() => exportRemediationCsv(result)}>Export remediation CSV</button>
        </div>
      </div>
      <p className="cp-note">Ordered by critical domains first, then lowest estimated score.</p>
      {recommendations.length ? (
        <>
          <ol className="cp-priority-list">
            {recommendations.map((item, index) => {
              const domain = result.domains.find((candidate) => candidate.code === item.domain_code);
              if (!domain) return null;
              return (
                <li key={item.domain_code}>
                  <button
                    type="button"
                    className={`cp-priority-item cp-priority-button ${selected === item.domain_code ? 'is-selected' : ''}`}
                    aria-expanded={selected === item.domain_code}
                    aria-controls="priority-detail"
                    onClick={() => setSelected(selected === item.domain_code ? null : item.domain_code)}
                  >
                    <span className="cp-priority-rank">{index + 1}</span>
                    <span className="cp-priority-copy">
                      <span className="cp-priority-title">{item.name}</span>
                      <span className="cp-priority-subtitle">{item.is_critical_domain ? 'Critical domain' : 'Priority capability'}</span>
                    </span>
                    <span className="cp-priority-score">{fmt(item.score)}<small>/ 100</small></span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div id="priority-detail" role="region" aria-label="Priority detail" aria-live="polite">
            {active && activeDomain ? (
              <div className="cp-alert cp-alert--warning cp-mt-1">
                <div>
                  <strong>{fmt(active.score)} / 100 · <Status domain={activeDomain} /></strong>
                  <p>{active.text}</p>
                  {(() => {
                    const profile = remediationProfile(active.domain_code);
                    const families = remediationControlFamilies(active.domain_code);
                    return (
                      <>
                        <p><strong>Control families:</strong> {families || active.name}</p>
                        <p><strong>Implementation shape:</strong> {profile.horizon} · {profile.effort} effort · {profile.impact} impact</p>
                        <p><strong>Suggested evidence/artifacts:</strong> {profile.evidence}.</p>
                        <p><strong>Recommended next action:</strong> validate this inference with a control-by-control review, assign an accountable owner, remediate critical gaps first, and record objective evidence before reassessment.</p>
                        <p><strong>Authoritative resources:</strong> {AUTHORITY_RESOURCES.map(([label, url]) => <a key={url} href={url} target="_blank" rel="noopener noreferrer external">{label}</a>).reduce<React.ReactNode[]>((items, link) => items.length ? [...items, ' · ', link] : [link], [])}</p>
                      </>
                    );
                  })()}
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : <p className="cp-note">No recommendations triggered.</p>}
    </section>
  );
}

export function CapabilityCharts({ result }: { result: AssessmentResult }) {
  const sections = [
    { title: 'Capabilities to preserve', list: result.strengths, strength: true, annotation: 'Comparatively mature capability based on the executive assessment.' },
    { title: 'Management attention required', list: result.gaps, strength: false, annotation: 'Comparatively weak capability requiring management attention.' },
  ];
  return (
    <div className="cp-grid cp-grid--2">
      {sections.map(({ title, list, strength, annotation }) => (
        <section key={title} aria-label={title}>
          <h2>{title}</h2>
          <p className="cp-note">{strength ? 'Strengths · highest score first' : 'Gaps · lowest score first'}</p>
          <div className="cp-domain-map">
            {[...list].sort((a, b) => strength ? b.score - a.score : a.score - b.score).map((item) => {
              const domain = result.domains.find((candidate) => candidate.code === item.domain_code);
              return domain ? (
                <div key={item.domain_code}>
                  <DomainBar domain={domain} compact />
                  <p className="cp-note cp-note-flow">{item.text}</p>
                </div>
              ) : null;
            })}
            {!list.length ? <p className="cp-note">None identified.</p> : null}
          </div>
          <p className="cp-note">{annotation}</p>
        </section>
      ))}
    </div>
  );
}

export function EvidenceTable({ domains }: { domains: DomainResult[] }) {
  const [sort, setSort] = useState<'code' | 'name' | 'score'>('code');
  const [descending, setDescending] = useState(false);
  const sorted = useMemo(() => sortDomains(domains, sort, descending), [domains, sort, descending]);
  const change = (next: typeof sort) => {
    if (sort === next) setDescending(!descending);
    else {
      setSort(next);
      setDescending(false);
    }
  };
  return (
    <details className="cp-details">
      <summary>View data table</summary>
      <div className="cp-details-body cp-table-wrap cp-flush-table" tabIndex={0} aria-label="Scrollable domain evidence table">
        <table className="cp-table">
          <caption className="visually-hidden">All domain scores and saved classifications</caption>
          <thead>
            <tr>
              {([['code', '#'], ['name', 'Domain'], ['score', 'Score']] as const).map(([key, label]) => (
                <th key={key} aria-sort={sort === key ? (descending ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" onClick={() => change(key)} aria-label={`Sort by ${label === '#' ? 'domain number' : label.toLowerCase()}`}>{label} ↕</button>
                </th>
              ))}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((domain) => (
              <tr key={domain.code}>
                <td>{domain.code}</td>
                <td>{domain.name}</td>
                <td className="cp-numcell">{domain.score === null ? 'N/A' : fmt(domain.score)}</td>
                <td><Status domain={domain} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function MethodologyContent({ result }: { result?: AssessmentResult }) {
  const applicable = result ? portfolio(result.domains).applicable : null;
  return (
    <div className="cp-form">
      <section>
        <h2>What CyberPulse estimates</h2>
        <p>
          CyberPulse estimates cybersecurity posture from {QUESTIONS.length} high-level executive answers. Those answers are statistically mapped to {MODEL_INFO.controlCount} controls across {MODEL_INFO.domainCount} domains through {MODEL_INFO.inferenceCount} weighted inference mappings. No underlying control is assessed directly.
        </p>
      </section>
      <section>
        <h2>Calculation pipeline</h2>
        <ol className="cp-method-list">
          <li>Answers A–E are converted to maturity values 0, 25, 50, 75 and 100. “Don’t know / insufficient evidence” receives no maturity value; it is excluded from direct scoring and represented as uncertainty.</li>
          <li>Each control estimate is the weighted average of mapped answer maturity values, using evidence-based mappings and influence weights in the bundled model.</li>
          <li>AI, OT/IoT/IoMT and software-development answers determine applicability. “No” removes the relevant control family from scoring. “Unsure” keeps it in scope and adds applicability uncertainty; an unsure software-development answer also downgrades the effective confidence of that family’s mappings. Entity type and cloud dependency are contextual metadata and do not alter the score.</li>
          <li>Domain scores and the overall readiness score are control-weighted averages over applicable controls only.</li>
          <li>The deterministic score is calculated only on the server. The browser never recalculates the authoritative result.</li>
        </ol>
        <div className="cp-formula">control estimate = Σ(answer maturity × influence weight) / Σ(influence weights)</div>
      </section>
      <section>
        <h2>Likely Range and model confidence</h2>
        <p>
          The Likely Range is produced by {result ? result.iterations.toLocaleString('en-GB') : '5,000'} seeded Monte Carlo simulations. It represents model uncertainty around answer interpretation, mapping strength, unresolved applicability and explicit insufficient-evidence answers. It is not a statistical confidence interval and does not measure evidence quality.
        </p>
        <p>
          Model confidence uses weighted shares, not a simple count of mappings. It is High when the weighted high-confidence mapping share is greater than 80% and unresolved applicability is below 5%; Medium when the weighted high-confidence share is at least 60% and unresolved applicability is below 15%; otherwise Low.
        </p>
        {result ? (
          <dl className="cp-grid cp-grid--3">
            <div className="cp-card"><dt className="cp-note">High-confidence share</dt><dd className="cp-m0 cp-fw800">{(result.high_share * 100).toFixed(1)}%</dd></div>
            <div className="cp-card"><dt className="cp-note">Unresolved applicability/evidence</dt><dd className="cp-m0 cp-fw800">{(result.unresolved_share * 100).toFixed(1)}%</dd></div>
            <div className="cp-card"><dt className="cp-note">Applicable domains</dt><dd className="cp-m0 cp-fw800">{applicable}</dd></div>
          </dl>
        ) : null}
      </section>
      <section>
        <h2>Interpretation bands</h2>
        <ul className="cp-method-list">
          <li>0–24.99 · Critical Gap</li>
          <li>25–44.99 · Early Stage</li>
          <li>45–64.99 · Developing</li>
          <li>65–79.99 · Substantially Ready</li>
          <li>80–100 · Advanced Readiness</li>
        </ul>
        <p>Strength is assigned at 75 or higher, gap below 45, recommendation below 65, and critical gap below 40 in designated critical domains.</p>
      </section>
      <section>
        <h2>Model validation status</h2>
        <div className="cp-alert cp-alert--warning" role="note"><p><strong>Proposed initial inference model.</strong> The bundled model is versioned and integrity-checked, but subject-matter-expert validation is still required. Treat results as transparent decision-support input, not as a validated compliance measurement.</p></div>
      </section>
      <section>
        <h2>Limitations</h2>
        <BriefDisclaimer />
      </section>
    </div>
  );
}

function downloadFile(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => { link.remove(); URL.revokeObjectURL(url); }, 1000);
}

function exportJson(result: AssessmentResult, profile: OrganizationProfile | null, answers: Record<string, string>): void {
  downloadFile(`cyberpulse-${result.assessment_id}.json`, JSON.stringify({ result, profile, answers }, null, 2), 'application/json');
}

function exportCsv(result: AssessmentResult): void {
  const rows = [['domain_code','domain','score','status'], ...result.domains.map((domain) => [domain.code, domain.name, domain.score === null ? 'N/A' : fmt(domain.score), domain.is_critical_gap ? 'Critical gap' : STATUS_LABELS[domainStatus(domain)]])];
  downloadFile(`cyberpulse-${result.assessment_id}-domains.csv`, rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"','""')}"`).join(',')).join('\n'), 'text/csv');
}

function csvEscape(value: unknown): string {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, rows: unknown[][]): void {
  downloadFile(filename, rows.map((row) => row.map(csvEscape).join(',')).join('\n'), 'text/csv');
}

async function exportPdf(result: AssessmentResult, profile: OrganizationProfile | null, answers: Record<string, string>, includeAnswers: boolean, includeControlAppendix: boolean): Promise<void> {
  const [{ PDFDocument }, { toBlob }] = await Promise.all([import('pdfkit'), import('pdfkit/output')]);
  const fetchFont = async (path: string) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`PDF font unavailable: ${path}`);
    return response.arrayBuffer();
  };
  const [regularFont, boldFont] = await Promise.all([
    fetchFont('/fonts/DejaVuSans.ttf'),
    fetchFont('/fonts/DejaVuSans-Bold.ttf'),
  ]);
  const title = 'CyberPulse Executive Cybersecurity Posture Report';
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 48, left: 48, right: 48 },
    pdfVersion: '1.7',
    subset: 'PDF/UA',
    tagged: true,
    displayTitle: true,
    lang: 'en',
    font: null,
    info: {
      Title: title,
      Author: 'CyberPulse',
      Subject: 'Executive cybersecurity posture assessment report',
      Creator: 'CyberPulse',
      Producer: 'CyberPulse',
    },
  });
  const output = toBlob(doc);
  doc.registerFont('regular', regularFont);
  doc.registerFont('bold', boldFont);
  const root = doc.struct('Document');
  doc.addStructure(root);
  let section = doc.struct('Sect');
  root.add(section);
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const write = (text: string, size = 10, bold = false, structType = 'P') => {
    doc.font(bold ? 'bold' : 'regular').fontSize(size).text(`${text} `, {
      width: usable,
      structParent: section,
      structType,
      lineGap: 2,
      paragraphGap: 4,
    });
  };
  const startSection = () => {
    section = doc.struct('Sect');
    root.add(section);
    doc.moveDown(0.35);
  };
  const heading = (text: string) => {
    startSection();
    write(text, 14, true, 'H2');
  };
  const writeList = (items: string[], emptyText: string) => {
    if (!items.length) {
      write(emptyText, 10);
      return;
    }
    items.forEach((item) => write(`• ${item}`, 10));
  };

  const company = profile?.name || 'Organization';
  write(title, 18, true, 'H1');
  write(`${company} · Generated ${new Date().toLocaleString('en-GB')} · Assessment calculated ${new Date(result.calculated_at).toLocaleString('en-GB')}`, 9);
  write(`Assessment ID: ${result.assessment_id} · Model version: ${result.model_version}`, 8);
  write(profile
    ? `Profile: ${profile.entity_type} entity · AI use ${profile.ai_use} · OT/IoT/IoMT use ${profile.ot_iot_iomt_use} · software development ${profile.software_development} · cloud dependency ${profile.cloud_dependency}`
    : 'Organization profile unavailable in this browser session.', 8);

  heading('Executive result');
  write(`Estimated readiness: ${fmt(result.score)} / 100 (${result.readiness_label})`, 12, true);
  write(`Likely Range: ${fmt(result.range_low)}-${fmt(result.range_high)} · ${result.confidence} model confidence · ${result.iterations.toLocaleString('en-GB')} Monte Carlo iterations. The range is model uncertainty, not a statistical confidence interval.`, 10);
  write(result.critical_gap_summary ?? 'No critical-domain gap detected.', 10, Boolean(result.critical_gap));

  heading('Domain posture');
  writeList(sortDomains(result.domains, 'code').map((domain) => {
    const status = domain.is_critical_gap ? 'Critical gap' : STATUS_LABELS[domainStatus(domain)];
    return `${domain.code}. ${domain.name}: ${domain.score === null ? 'N/A' : fmt(domain.score)} / 100 · ${status}`;
  }), 'No domain results available.');

  heading('Strengths');
  writeList(result.strengths.map((item) => `${item.name} (${fmt(item.score)})`), 'No domain-level strengths identified.');
  heading('Gaps requiring attention');
  writeList(result.gaps.map((item) => `${item.name} (${fmt(item.score)})`), 'No domain-level gaps identified.');

  heading('Recommended remediation sequence');
  if (!result.recommendations.length) write('No recommendations triggered.', 10);
  result.recommendations.forEach((item, index) => {
    const remediation = remediationProfile(item.domain_code);
    write(`${index + 1}. ${item.name} · ${fmt(item.score)} / 100 · ${remediation.horizon} · ${remediation.effort} effort · ${remediation.impact} impact`, 10, true);
    write(`Control families: ${remediationControlFamilies(item.domain_code)}. Suggested evidence: ${remediation.evidence}.`, 9);
  });

  if (includeAnswers) {
    heading('Observed executive answers');
    QUESTIONS.forEach((question, index) => {
      const option = ANSWER_OPTIONS.find((candidate) => candidate.code === answers[question.code]);
      write(`${String(index + 1).padStart(2, '0')}. ${question.title}: ${option ? `${option.code} - ${option.label}` : 'Not answered'}`, 9);
    });
  }

  if (includeControlAppendix) {
    heading('Control-level inference evidence appendix');
    write('Included only because it was explicitly selected. These are inferred estimates, not direct control assessments.', 9);
    for (const controlResult of result.controls ?? []) {
      const control = CONTROL_MAP.get(controlResult.control_code);
      if (control) write(`${controlResult.control_code} · ${control.control_text_el} · ${controlResult.applicable && controlResult.estimate !== null ? `${fmt(controlResult.estimate)} / 100` : 'N/A'}`, 8);
    }
  }

  heading('Interpretation and limitations');
  write(`CyberPulse is an inference-based executive estimate derived from ${MODEL_INFO.questionCount} high-level answers mapped to ${MODEL_INFO.controlCount} controls across ${MODEL_INFO.domainCount} domains. It is not an audit, certification, compliance determination or substitute for control-by-control validation. Validate important findings, assign owners and retain objective evidence before reassessment.`, 9);
  write('This PDF contains embedded Unicode fonts, document title and language metadata, and a tagged logical structure with heading and paragraph reading order. The interactive HTML report remains the most fully accessible representation because it also provides keyboard navigation, live regions and responsive tables.', 9);

  doc.end();
  const blob = await output;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cyberpulse-${result.assessment_id}-report.pdf`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => { link.remove(); URL.revokeObjectURL(url); }, 1000);
}

async function copyExecutiveSummary(result: AssessmentResult, company: string): Promise<boolean> {
  const summary = `${company}: CyberPulse readiness ${fmt(result.score)}/100 (${result.readiness_label}), Likely Range ${fmt(result.range_low)}–${fmt(result.range_high)}, ${result.confidence} model confidence. Indicative inference-based estimate only; not an audit or compliance determination.`;
  if (!navigator.clipboard?.writeText) return false;
  try { await navigator.clipboard.writeText(summary); return true; } catch { return false; }
}

function ActionMenu({ label, danger = false, children }: { label: string; danger?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const first = rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])');
    window.setTimeout(() => first?.focus(), 0);
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === 'Tab') { setOpen(false); return; }
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];
    if (!items.length) return;
    if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const needle = event.key.toLocaleLowerCase();
      const start = Math.max(0, items.indexOf(document.activeElement as HTMLElement));
      const match = [...items.slice(start + 1), ...items.slice(0, start + 1)].find((item) => item.textContent?.trim().toLocaleLowerCase().startsWith(needle));
      if (match) { event.preventDefault(); match.focus(); }
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };
  return (
    <div className="cp-menu" ref={rootRef} onKeyDown={onKeyDown}>
      <button type="button" ref={triggerRef} className={`cp-btn cp-btn--small ${danger ? 'cp-btn--danger' : 'cp-btn--secondary'} cp-menu-trigger`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {label}<span aria-hidden className="cp-menu-caret">▾</span>
      </button>
      {open ? <div className="cp-menu-panel" role="menu" aria-label={label} onClick={(event) => { if ((event.target as HTMLElement).closest('[role="menuitem"]')) setOpen(false); }}>{children}</div> : null}
    </div>
  );
}

function MenuItemButton({ danger = false, disabled = false, onClick, children }: { danger?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" role="menuitem" className={`cp-menu-item ${danger ? 'cp-menu-item--danger' : ''}`} onClick={onClick} disabled={disabled}>{children}</button>;
}

function EndSessionButton({ menuItem = false }: { menuItem?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = async () => {
    const token = getSessionToken();
    if (!token) {
      setOpen(false);
      navigate({ name: 'landing' });
      return;
    }
    setBusy(true);
    try { await api.endSession(token); } catch {
      setBusy(false);
      setError('Server deletion failed. The assessment data was not deleted and local access remains available so you can retry; otherwise it becomes eligible for automatic deletion at expiry.');
      return;
    }
    clearAuthStorage();
    navigate({ name: 'landing' });
  };
  return (
    <>
      <button type="button" role={menuItem ? 'menuitem' : undefined} className={menuItem ? 'cp-menu-item cp-menu-item--danger' : 'cp-btn cp-btn--danger cp-btn--small'} onClick={() => setOpen(true)}>Delete & end access</button>
      <ConfirmActionModal
        open={open}
        title="Delete this assessment?"
        confirmLabel="Delete permanently"
        cancelLabel="Keep assessment"
        danger
        busy={busy}
        onConfirm={end}
        onClose={() => { setOpen(false); setError(null); }}
      >
        {error ? <p role="alert" className="cp-error-text">{error}</p> : null}
        <p>This permanently deletes the current assessment, saved answers, organization profile and stored result, then ends access in this browser tab.</p>
        <p>This action cannot be undone.</p>
      </ConfirmActionModal>
    </>
  );
}

function controlEvidenceStatus(item: { applicable: boolean; estimate: number | null; insufficient_evidence?: boolean }): DomainStatus {
  if (item.insufficient_evidence) return 'insufficient_evidence';
  if (!item.applicable || item.estimate === null) return 'not_applicable';
  if (item.estimate < 45) return 'gap';
  if (item.estimate >= 75) return 'strength';
  return 'watch';
}

function controlExplainability(controlCode: string, answers: Record<string, string>): string[] {
  const mappings = MODEL.inference_mappings.filter((mapping) => mapping.control_code === controlCode);
  return [
    mappings.map((m) => m.question_code).join(' | '),
    mappings.map((m) => `${m.question_code}:${answers[m.question_code] ?? 'unanswered'}`).join(' | '),
    mappings.map((m) => `${m.question_code}:${m.influence_weight}`).join(' | '),
    mappings.map((m) => `${m.question_code}:${m.confidence}`).join(' | '),
    mappings.map((m) => `${m.question_code}:${m.rationale}`).join(' | '),
  ];
}

function ControlEvidence({ result, printable = false, answers = {} }: { result: AssessmentResult; printable?: boolean; answers?: Record<string, string> }) {
  const controls = result.controls ?? [];
  const [query, setQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DomainStatus>('all');
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const rows = useMemo(() => controls.map((item) => {
    const control = CONTROL_MAP.get(item.control_code);
    const domainCode = control?.domain_code ?? '';
    const domainName = control ? DOMAINS.find((domain) => domain.code === control.domain_code)?.name ?? control.domain_code : '—';
    const text = control?.control_text_el ?? 'Control text unavailable';
    const status = controlEvidenceStatus(item);
    return { item, domainCode, domainName, text, status };
  }), [controls]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((row) => {
      if (domainFilter !== 'all' && row.domainCode !== domainFilter) return false;
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      return !needle || `${row.item.control_code} ${row.domainName} ${row.text}`.toLocaleLowerCase().includes(needle);
    });
  }, [rows, query, domainFilter, statusFilter]);
  if (!controls.length) return null;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = printable ? filtered : filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const exportRows = [
    ['control_code', 'domain_code', 'domain', 'control_text', 'estimate', 'status', 'applicable', 'applicability_uncertain', 'contributing_questions', 'contributing_answers', 'influence_weights', 'mapping_confidence', 'mapping_rationale'],
    ...filtered.map((row) => [
      row.item.control_code,
      row.domainCode,
      row.domainName,
      row.text,
      row.item.applicable && row.item.estimate !== null ? fmt(row.item.estimate) : 'N/A',
      STATUS_LABELS[row.status],
      row.item.applicable ? 'yes' : 'no',
      row.item.applicability_uncertain ? 'yes' : 'no',
      ...controlExplainability(row.item.control_code, answers),
    ]),
  ];
  const resetPage = (action: () => void) => { action(); setPage(1); };
  return (
    <details className="cp-details">
      <summary>View control-level inference evidence</summary>
      <div className="cp-details-body">
        <div className="cp-control-filters cp-no-print">
          <label>Search
            <input className="cp-input" type="search" value={query} onChange={(event) => resetPage(() => setQuery(event.target.value))} placeholder="Control code or text" />
          </label>
          <label>Domain
            <select className="cp-select" value={domainFilter} onChange={(event) => resetPage(() => setDomainFilter(event.target.value))}>
              <option value="all">All domains</option>
              {DOMAINS.map((domain) => <option key={domain.code} value={domain.code}>{domain.code} · {domain.name}</option>)}
            </select>
          </label>
          <label>Status
            <select className="cp-select" value={statusFilter} onChange={(event) => resetPage(() => setStatusFilter(event.target.value as 'all' | DomainStatus))}>
              <option value="all">All statuses</option>
              <option value="gap">Gaps only</option>
              <option value="strength">Strengths only</option>
              <option value="watch">Watch only</option>
              <option value="not_applicable">Not applicable</option>
              <option value="insufficient_evidence">Insufficient evidence</option>
            </select>
          </label>
          <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={() => downloadCsv(`cyberpulse-${result.assessment_id}-controls.csv`, exportRows)}>Export control CSV</button>
        </div>
        <p className="cp-note" role="status">Showing {visible.length} of {filtered.length} matching controls ({controls.length} total).</p>
        <div className="cp-table-wrap cp-flush-table" tabIndex={0} aria-label="Scrollable control evidence table">
          <table className="cp-table">
            <caption className="visually-hidden">Control-level inferred estimates</caption>
            <thead><tr><th>Control</th><th>Domain</th><th>Underlying control text</th><th>Status</th><th>Estimate</th></tr></thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.item.control_code}>
                  <td>{row.item.control_code}</td>
                  <td>{row.domainName}</td>
                  <td className="cp-control-text">{row.text}{row.item.applicability_uncertain ? ' Applicability uncertain.' : ''}</td>
                  <td><span className={`cp-status cp-status-text-${row.status}`}><span aria-hidden className={`cp-status-dot cp-status-bg-${row.status}`} />{STATUS_LABELS[row.status]}</span></td>
                  <td className="cp-numcell">{row.item.applicable && row.item.estimate !== null ? fmt(row.item.estimate) : 'N/A'}</td>
                </tr>
              ))}
              {!visible.length ? <tr><td colSpan={5}>No controls match the active filters.</td></tr> : null}
            </tbody>
          </table>
        </div>
        {!printable && pageCount > 1 ? (
          <nav className="cp-pagination cp-no-print" aria-label="Control evidence pages">
            <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={currentPage === 1}>Previous</button>
            <span>Page {currentPage} of {pageCount}</span>
            <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={currentPage === pageCount}>Next</button>
          </nav>
        ) : null}
      </div>
    </details>
  );
}
export function ExecutiveReportView({
  id,
  result,
  profile,
  answers,
  printable = false,
}: {
  id: string;
  result: AssessmentResult;
  profile: OrganizationProfile | null;
  answers: Record<string, string>;
  printable?: boolean;
}) {
  const [disclaimerOpen, setDisclaimerOpen] = useState(false);
  const [printAnswers, setPrintAnswers] = useState(false);
  const [printControlAppendix, setPrintControlAppendix] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [freshOpen, setFreshOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const copySummary = async () => {
    setCopyFeedback(null);
    const copied = await copyExecutiveSummary(result, profile?.name || 'Organization');
    setCopyFeedback(copied ? 'Executive summary copied to the clipboard.' : 'Clipboard access failed. The summary was not copied; use JSON export or copy the result manually.');
  };
  const downloadPdf = async () => {
    setPdfBusy(true);
    setPdfError(false);
    try {
      await exportPdf(result, profile, answers, printAnswers, printControlAppendix);
    } catch (cause) {
      console.error('CyberPulse PDF generation failed.', cause);
      setPdfError(true);
    } finally {
      setPdfBusy(false);
    }
  };
  const date = new Date(result.calculated_at);
  const company = profile?.name || 'Organization';
  const critical = result.domains.filter((domain) => domain.is_critical_gap).map((domain) => ({ code: domain.code, name: domain.name }));
  const applicable = portfolio(result.domains).applicable;
  return (
    <div className="cp-shell">
      <SkipLink />
      <header className="cp-header cp-no-print">
        <div className="cp-container cp-header-inner">
          <a className="cp-brand" href="/" aria-label="CyberPulse home"><span className="cp-brand-mark" aria-hidden>CP</span><span>CyberPulse</span></a>
          <nav aria-label="Report actions" className="cp-report-actions">
            <div className="cp-report-view-nav" aria-label="Report views">
              {printable ? (
                <>
                  <a className="cp-btn cp-btn--ghost cp-btn--small" href={hrefFor({ name: 'results', id })}>Results</a>
                  <a className="cp-btn cp-btn--ghost cp-btn--small" href={hrefFor({ name: 'methodology', id })}>Methodology</a>
                  <button type="button" className="cp-btn cp-btn--primary cp-btn--small" onClick={() => window.print()}>Print layout</button>
                </>
              ) : (
                <>
                  <a className="cp-btn cp-btn--ghost cp-btn--small" href={hrefFor({ name: 'methodology', id })}>Methodology</a>
                  <a className="cp-btn cp-btn--primary cp-btn--small" href={hrefFor({ name: 'report', id })}>Executive report</a>
                </>
              )}
            </div>
            <ActionMenu label="Export">
              <MenuItemButton onClick={() => void downloadPdf()} disabled={pdfBusy}>{pdfBusy ? 'Preparing PDF…' : 'Download PDF'}</MenuItemButton>
              <MenuItemButton onClick={() => exportJson(result, profile, answers)}>JSON export</MenuItemButton>
              <MenuItemButton onClick={() => exportCsv(result)}>Domain CSV export</MenuItemButton>
              <MenuItemButton onClick={() => void copySummary()}>Copy executive summary</MenuItemButton>
            </ActionMenu>
            <ActionMenu label="Danger zone" danger>
              <MenuItemButton danger onClick={() => setFreshOpen(true)}>Start new assessment</MenuItemButton>
              <EndSessionButton menuItem />
            </ActionMenu>
          </nav>
        </div>
      </header>
      <main id="main-content" className="cp-main" tabIndex={-1}>
        <div className={`cp-container cp-report-document ${printable ? 'cp-report-document--printable' : 'cp-report-document--screen'}`}>
          {pdfError ? <div className="cp-alert cp-alert--danger cp-no-print" role="alert"><p><strong>PDF generation failed.</strong> The Unicode font or PDF library could not be loaded. Check the connection and try again, or use the browser print layout.</p></div> : null}
          {copyFeedback ? <p className="cp-note cp-no-print" role="status">{copyFeedback}</p> : null}
          <section className={printable ? 'cp-report-cover' : 'cp-report-section'} aria-labelledby="report-title">
            <div className="cp-score-layout">
              <div>
                <p className="cp-eyebrow">Cybersecurity readiness</p>
                <h1 id="report-title" className={`${printable ? '' : 'cp-title cp-title--small'} cp-m0 cp-anywhere`.trim()}>{company}</h1>
                <p className="cp-lede cp-text-100">
                  An executive inference estimate from {QUESTIONS.length} high-level answers — not an audit of the {MODEL_INFO.controlCount} underlying controls.
                </p>
                <div className="cp-report-cover cp-meta-grid cp-report-meta-grid-reset">
                  {[
                    ['Assessment date', date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })],
                    ['Entity type', `${profile?.entity_type ?? 'Unknown'} entity`],
                    ['Cloud dependency', `${profile?.cloud_dependency ?? 'Unknown'} (context only)`],
                    ['Methodology', MODEL_INFO.displayName],
                    ['Stored model version', `Model v${result.model_version}`],
                  ].map(([label, value]) => <div className="cp-meta-item" key={label}><span>{label}</span><strong>{value}</strong></div>)}
                </div>
                <div className="cp-mt-12"><CriticalGapBanner domains={critical} /></div>
              </div>
              <ReadinessVisual result={result} />
            </div>
          </section>

          <section className="cp-report-section" aria-label="Model validation status">
            <div className="cp-alert cp-alert--warning" role="note"><p><strong>Model validation status:</strong> CyberPulse uses a proposed initial inference model for which subject-matter-expert validation is still required. Use the result as transparent decision-support input, not as a validated compliance measurement.</p></div>
          </section>
          <section className="cp-report-section"><SummaryStats result={result} /></section>
          <section className="cp-report-section"><PortfolioMix domains={result.domains} /></section>
          <section className="cp-report-section"><DomainReadinessMap domains={result.domains} /></section>
          <section className="cp-report-section"><PrioritySequence result={result} /></section>
          <section className="cp-report-section"><CapabilityCharts result={result} /></section>
          <section className="cp-report-section"><EvidenceTable domains={result.domains} /><div className="cp-mt-1"><ControlEvidence result={result} printable={printable} answers={answers} /></div></section>

          <section className="cp-report-section" aria-labelledby="methodology-summary-heading">
            <div className="cp-flex-between-wrap">
              <h2 id="methodology-summary-heading" className="cp-m0">Methodology & limitations</h2>
              <a className="cp-btn cp-btn--secondary cp-btn--small cp-no-print" href={hrefFor({ name: 'methodology', id })}>Full methodology</a>
            </div>
            <ol className="cp-stats cp-report-stats-list" aria-label="Inference process">
              {[
                [`${QUESTIONS.length}`, 'executive answers'],
                [`${MODEL_INFO.controlCount}`, 'inferred controls'],
                [`${MODEL_INFO.inferenceCount}`, 'weighted mappings'],
                [`${applicable}`, 'applicable domains'],
              ].map(([value, label]) => <li className="cp-stat" key={label}><strong>{value}</strong><span>{label}</span></li>)}
            </ol>
            <p className="cp-note">
              {QUESTIONS.length} executive answers on a five-level maturity scale plus an explicit insufficient-evidence option were mapped to {MODEL_INFO.controlCount} controls across {DOMAINS.length} domains through {MODEL_INFO.inferenceCount} weighted inference mappings, with applicability set by the organization profile. No control was assessed directly.
            </p>
            <details className="cp-details cp-mt-1">
              <summary>How this result was produced</summary>
              <div className="cp-details-body cp-grid cp-grid--4">
                {[
                  ['Observed', `What you answered: ${QUESTIONS.length} executive questions on a five-level maturity scale, with an additional insufficient-evidence option.`],
                  ['Inferred', `What the model estimates for ${MODEL_INFO.controlCount} controls across ${MODEL_INFO.domainCount} domains, using weighted mappings and profile applicability.`],
                  ['Calculated', `The deterministic score of ${fmt(result.score)} is a weighted average of applicable control estimates, calculated on the server.`],
                  ['Uncertain', `Likely Range ${fmt(result.range_low)}–${fmt(result.range_high)} from ${result.iterations.toLocaleString('en-GB')} simulations, with ${result.confidence.toLowerCase()} model confidence.`],
                ].map(([title, text]) => <div key={title}><h3 className="cp-heading-reset">{title}</h3><p className="cp-note">{text}</p></div>)}
              </div>
            </details>
            <div className="cp-no-print cp-print-answer-toggle"><label className="cp-note"><input type="checkbox" checked={printAnswers} onChange={(event) => setPrintAnswers(event.target.checked)} /> Include observed answers in print/PDF</label><label className="cp-note"><input type="checkbox" checked={printControlAppendix} onChange={(event) => setPrintControlAppendix(event.target.checked)} /> Include full control-evidence appendix in PDF</label></div>
            <details className="cp-details cp-no-print cp-mt-1">
              <summary>Show your {QUESTIONS.length} observed answers</summary>
              <div className="cp-details-body">
                <ol className="cp-answer-list">
                  {QUESTIONS.map((question, index) => {
                    const option = ANSWER_OPTIONS.find((candidate) => candidate.code === answers[question.code]);
                    return (
                      <li key={question.code}>
                        <span className="cp-answer-code">{String(index + 1).padStart(2, '0')}</span>
                        <span>
                          <span className="cp-answer-title">{question.title}</span>
                          <span className="cp-answer-value cp-block">{option ? `${option.code} · ${option.label}` : '—'}</span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </details>

            {printAnswers ? (
              <section className="cp-print-only" aria-labelledby="print-answers-heading">
                <h2 id="print-answers-heading">Observed answers</h2>
                <ol className="cp-answer-list">
                  {QUESTIONS.map((question, index) => {
                    const option = ANSWER_OPTIONS.find((candidate) => candidate.code === answers[question.code]);
                    return <li key={question.code}><span className="cp-answer-code">{String(index + 1).padStart(2, '0')}</span><span><span className="cp-answer-title">{question.title}</span><span className="cp-answer-value">{option ? `${option.code} · ${option.label}` : '—'}</span></span></li>;
                  })}
                </ol>
              </section>
            ) : null}
            <div className="cp-alert cp-alert--info cp-mt-1">
              <div>
                <strong>Important limitation</strong>
                <p>CyberPulse is indicative and inference-based. <button type="button" className="cp-btn cp-btn--ghost cp-btn--small cp-no-print" onClick={() => setDisclaimerOpen(true)}>Read the full disclaimer</button></p>
              </div>
            </div>
          </section>
          <section className="cp-report-section">
            <p className="cp-note">
              Calculated deterministically on the server with model v{result.model_version}. Stored {date.toLocaleString('en-GB')}. No AI was used.
            </p>
          </section>
        </div>
      </main>
      <ArchitectFooter />
      <ConfirmActionModal
        open={freshOpen}
        title="Start a new assessment?"
        confirmLabel="Delete and start fresh"
        cancelLabel="Keep existing assessment"
        danger
        onConfirm={() => navigate({ name: 'profile', fresh: true })}
        onClose={() => setFreshOpen(false)}
      >
        <p>Starting a new assessment permanently deletes this completed assessment, including its saved answers, organization profile and stored result.</p>
        <p>Existing data is deleted only after the new access verification succeeds.</p>
      </ConfirmActionModal>
      <DisclaimerModal open={disclaimerOpen} onClose={() => setDisclaimerOpen(false)} />
    </div>
  );
}
