import { ArchitectCard, ArchitectFooter, BriefDisclaimer, DisclaimerNotice, SiteHeader, SkipLink, StartAssessmentControls, useDocumentTitle } from '../components/common';
import { DOMAINS, MODEL_INFO } from '../lib/model';

const STEPS = [
  ['Profile', 'Describe your organization and which technology areas apply — AI, OT/IoT/IoMT and in-house software development.'],
  ['25 questions', 'Answer one executive-level question per screen on a five-level maturity scale, with an explicit insufficient-evidence option. Progress is saved as you go.'],
  ['Results', 'Receive an estimated score, Likely Range, confidence rating, 24 domain scores and prioritized actions.'],
] as const;

export function Landing() {
  useDocumentTitle('CyberPulse | Executive Cybersecurity Posture Assessment');
  const stats: Array<[number, string]> = [
    [MODEL_INFO.questionCount, 'executive questions'],
    [MODEL_INFO.controlCount, 'inferred controls'],
    [MODEL_INFO.domainCount, 'domains'],
    [MODEL_INFO.inferenceCount, 'inference mappings'],
  ];
  return (
    <div className="cp-shell">
      <SkipLink />
      <SiteHeader />
      <main id="main-content" className="cp-main" tabIndex={-1}>
        <section className="cp-container cp-hero">
          <div>
            <p className="cp-eyebrow">Executive readiness estimate</p>
            <h1 className="cp-title">How strong is your organization’s cybersecurity posture?</h1>
            <p className="cp-lede">
              CyberPulse distills a comprehensive 169-control cybersecurity self-assessment into 25 executive questions. Weighted inference and Monte Carlo simulation produce a posture score, likely range, confidence level, domain insights and prioritized security gaps.
            </p>
            <div className="cp-actions">
              <StartAssessmentControls hero />
            </div>
            <p className="cp-note">Free to use, no sign-up. Typically 15–20 minutes. <a href="#/compare">Compare two saved JSON exports locally</a>.</p>
            <DisclaimerNotice />
          </div>
          <div className="cp-hero-visual">
            <div className="cp-hero-frame">
              <img className="cp-hero-image" src="/cyberpulse-card.webp" alt="CyberPulse cybersecurity posture visual with assessment model statistics" width="720" height="480" loading="eager" fetchPriority="high" decoding="async" />
            </div>
          </div>
        </section>

        <section className="cp-section cp-section--tight cp-stats-section">
          <div className="cp-container">
            <div className="cp-stats" role="list" aria-label="Assessment model statistics">
              {stats.map(([number, label]) => (
                <div className="cp-stat" role="listitem" key={label}>
                  <strong>{number}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="cp-section">
          <div className="cp-container">
            <div className="cp-section-heading">
              <p className="cp-eyebrow">Method</p>
              <h2>How it works</h2>
            </div>
            <ol className="cp-grid cp-grid--3 cp-reset-list">
              {STEPS.map(([title, description], index) => (
                <li className="cp-card" key={title}>
                  <span className="cp-num">0{index + 1}</span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="cp-section">
          <div className="cp-container">
            <div className="cp-section-heading">
              <p className="cp-eyebrow">Coverage</p>
              <h2>Domains covered</h2>
              <p>Inference spans the complete 24-domain control portfolio, including critical domains for resilience, incident handling, supply-chain assurance and emerging technology.</p>
            </div>
            <ol className="cp-domain-list">
              {DOMAINS.map((domain) => <li key={domain.code}>{domain.name}</li>)}
            </ol>
          </div>
        </section>

        <section className="cp-section cp-section--tight">
          <div className="cp-container cp-grid cp-grid--2 cp-align-start">
            <div className="cp-card">
              <h2 className="cp-heading-reset">Responsible interpretation</h2>
              <BriefDisclaimer />
              <p className="cp-note">{MODEL_INFO.displayName} · {MODEL_INFO.modelKey} · v{MODEL_INFO.version}</p>
            </div>
            <ArchitectCard />
          </div>
        </section>
      </main>
      <ArchitectFooter />
    </div>
  );
}
