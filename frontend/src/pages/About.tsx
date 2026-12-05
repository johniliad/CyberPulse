import { ArchitectCard, AppShell, BriefDisclaimer, StartAssessmentControls, useDocumentTitle } from '../components/common';
import { MODEL_INFO } from '../lib/model';

export function AboutPage() {
  useDocumentTitle('About CyberPulse — Cybersecurity Posture Assessment');
  return (
    <AppShell wide>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <p className="cp-eyebrow">About this product</p>
          <h1 className="cp-title cp-title--small">CyberPulse turns executive answers into a transparent cybersecurity posture signal.</h1>
          <p className="cp-lede cp-text-103">
            CyberPulse is an independent executive cybersecurity posture assessment built by Dr. John ILIADIS. It is designed for boards, executives, security leaders and advisors who need a rapid, structured and explicitly uncertain first indication of organizational cybersecurity maturity before investing time in a full control-by-control assessment.
          </p>
          <div className="cp-actions cp-mt-15">
            <StartAssessmentControls hero />
            <a className="cp-btn cp-btn--secondary" href="/methodology">Read the methodology</a>
          </div>
        </div>
      </section>

      <section className="cp-section cp-section--tight">
        <div className="cp-grid cp-grid--2">
          <article className="cp-card">
            <h2>What the application does</h2>
            <p>
              CyberPulse compresses a broad {MODEL_INFO.controlCount}-control, {MODEL_INFO.domainCount}-domain cybersecurity assessment model into {MODEL_INFO.questionCount} high-value executive questions. Your answers are sent to the server, where weighted inference mappings estimate the likely state of the underlying controls without asking you to assess every control directly.
            </p>
            <p>
              Question-level educational guidance explains why each question matters, what strong practice looks like and what evidence to consider. The result is a deterministic readiness score from 0 to 100, a Likely Range produced by seeded Monte Carlo simulation, a confidence rating, domain-level posture, critical-gap indicators, prioritized remediation themes, strengths, gaps and control-level inference evidence.
            </p>
          </article>
          <article className="cp-card">
            <h2>How the estimate is produced</h2>
            <p>
              Answers use a five-level maturity scale plus an explicit “Don’t know / insufficient evidence” option that is excluded from direct maturity scoring and represented as uncertainty. The scoring engine combines them through {MODEL_INFO.inferenceCount} weighted mappings, applies organization-profile applicability logic for AI, OT/IoT/IoMT and software development, and calculates weighted control and domain scores on the server.
            </p>
            <p>
              Monte Carlo simulation varies uncertain interpretation, mapping strength and unresolved applicability. The resulting range communicates model uncertainty explicitly instead of presenting a fragile point estimate as exact truth.
            </p>
          </article>
          <article className="cp-card">
            <h2>What the report provides</h2>
            <ul className="cp-method-list">
              <li>Overall readiness score, interpretation band and confidence.</li>
              <li>Likely Range and Monte Carlo simulation parameters.</li>
              <li>Critical-domain gap banner and prioritized remediation sequence.</li>
              <li>24-domain readiness map, portfolio mix, strengths and gaps.</li>
              <li>Evidence table, control-level inference detail and methodology notes.</li>
              <li>Printable executive report plus JSON, CSV and copyable summary exports.</li>
            </ul>
          </article>
          <article className="cp-card">
            <h2>Privacy and security model</h2>
            <p>
              CyberPulse does not require accounts or passwords. Browser access is protected by Cloudflare Turnstile. Sessions are random bearer tokens stored server-side only as hashes, and access is time-limited.
            </p>
            <p>
              Starting fresh or explicitly ending access deletes token-owned assessment data. Expired data is also eligible for automatic purge. Client IP identifiers and session tokens are not stored in plaintext. Organization profile information, answers and results are encrypted by the application before storage so the service can resume, calculate and render the report during the access lifetime.
            </p>
          </article>
        </div>
      </section>

      <section className="cp-section cp-section--tight">
        <div className="cp-grid cp-grid--2 cp-align-start">
          <article className="cp-card">
            <h2 className="cp-heading-reset">Responsible interpretation</h2>
            <BriefDisclaimer />
            <p className="cp-note">
              CyberPulse is an independent initiative. It is not an official product of, endorsed by, approved by, sponsored by, or affiliated with the Greek National Cybersecurity Authority.
            </p>
          </article>
          <ArchitectCard />
        </div>
      </section>
    </AppShell>
  );
}
