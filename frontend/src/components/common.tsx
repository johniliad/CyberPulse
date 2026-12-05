import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { fetchTurnstileConfig } from '../lib/api';
import { hrefFor, navigate } from '../lib/router';
import { continueRouteFor, formatSessionExpiry, startWouldDestroyData, useNow, useSessionState } from '../lib/session';

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; 'expired-callback'?: () => void; 'error-callback'?: () => void }) => string;
      reset?: (widgetId?: string) => void;
    };
  }
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
    return () => {
      document.title = 'CyberPulse | Executive Cybersecurity Posture Assessment';
    };
  }, [title]);
}

export function SkipLink() {
  const skip = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const main = document.getElementById('main-content');
    if (main instanceof HTMLElement) {
      main.focus({ preventScroll: true });
      main.scrollIntoView({ block: 'start' });
    }
  };
  return <a className="skip-link" href="#main-content" onClick={skip}>Skip to main content</a>;
}

export function SiteHeader({ authenticated = false }: { authenticated?: boolean }) {
  return (
    <header className="cp-header cp-no-print">
      <div className="cp-container cp-header-inner">
        <a className="cp-brand" href="/" aria-label="CyberPulse home">
          <span className="cp-brand-mark" aria-hidden>CP</span>
          <span>CyberPulse</span>
        </a>
        <nav aria-label="Primary navigation">
          <a href="/methodology">Methodology</a>
          <a href="/about">About</a>
          <StartAssessmentControls />
          <a href="https://www.iliadis.net" target="_blank" rel="noopener noreferrer external">iliadis.net<span className="visually-hidden"> (opens in a new tab)</span></a>
        </nav>
      </div>
    </header>
  );
}

export function ConfirmActionModal({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  secondaryLabel,
  onSecondary,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  secondaryLabel?: string;
  onSecondary?: () => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const modalRef = useRef<HTMLElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => cancelRef.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
      if (event.key === 'Tab') {
        const items = modalRef.current
          ? [...modalRef.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled'))
          : [];
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      previousFocus?.focus();
    };
  }, [open, busy, onClose]);
  if (!open) return null;
  return (
    <div className="cp-modal-backdrop" role="presentation" onMouseDown={(event) => !busy && event.target === event.currentTarget && onClose()}>
      <section className="cp-modal cp-modal--confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-action-title" ref={modalRef}>
        <div className="cp-modal-head">
          <h2 id="confirm-action-title">{title}</h2>
          <button type="button" className="cp-modal-close" onClick={onClose} aria-label="Close confirmation" disabled={busy}>×</button>
        </div>
        <div className="cp-modal-body">{children}</div>
        <div className="cp-panel cp-no-print cp-modal-footer cp-btn-row cp-flex-end">
          <button type="button" className="cp-btn cp-btn--secondary" onClick={onClose} disabled={busy} ref={cancelRef}>{cancelLabel}</button>
          {secondaryLabel && onSecondary ? <button type="button" className="cp-btn cp-btn--primary" onClick={onSecondary} disabled={busy}>{secondaryLabel}</button> : null}
          <button type="button" className={`cp-btn ${danger ? 'cp-btn--danger-solid' : 'cp-btn--primary'}`} onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}

export function StartAssessmentControls({ hero = false }: { hero?: boolean }) {
  const session = useSessionState();
  const now = useNow();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const destructive = startWouldDestroyData(session);
  const hasAssessment = session.kind === 'active' && session.assessmentId !== null;
  const continueLabel = session.kind === 'active' && session.assessmentStatus === 'completed' ? 'View results' : 'Continue assessment';
  const continueRoute = continueRouteFor(session);
  const normalProfile = hrefFor({ name: 'profile' });
  const freshProfile = hrefFor({ name: 'profile', fresh: true });
  const openConfirm = (event: ReactMouseEvent<HTMLAnchorElement> | ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setConfirmOpen(true);
  };
  const confirmFresh = () => {
    setConfirmOpen(false);
    navigate({ name: 'profile', fresh: true });
  };
  let sessionNotice: ReactNode = null;
  if (hero && session.kind === 'active') {
    const expiry = formatSessionExpiry(session.expiresAt, now);
    const completed = session.assessmentStatus === 'completed';
    const status = session.assessmentId
      ? completed ? 'Completed assessment available' : 'Assessment in progress'
      : 'Verified access active';
    const availability = session.assessmentId
      ? completed
        ? 'The stored result remains available in this browser tab.'
        : 'Saved answers remain available in this browser tab.'
      : 'No organization profile or answers have been created yet.';
    sessionNotice = (
      <div className={`cp-session-status ${hasAssessment ? completed ? 'cp-session-status--success' : 'cp-session-status--info' : ''}`} role="status">
        <strong>{status}</strong>
        <span>
          {availability}{' '}
          {expiry.expired
            ? 'Access has expired.'
            : <>Access expires {expiry.relative} at <time dateTime={session.expiresAt}>{expiry.exact}</time>.</>}
        </span>
        {hasAssessment && (
          <span className="cp-session-warning">
            Starting a new assessment permanently deletes {completed ? 'the stored result and answers' : 'the saved answers and profile'} after verification succeeds.
          </span>
        )}
      </div>
    );
  } else if (hero && session.kind === 'error') {
    sessionNotice = (
      <div className="cp-session-status cp-session-status--warning" role="status">
        <strong>Existing session could not be verified</strong>
        <span>Assessment data may still exist. Starting again is treated as potentially destructive, so CyberPulse will ask for confirmation first.</span>
      </div>
    );
  }

  const modal = (
    <ConfirmActionModal
      open={confirmOpen}
      title="Start a new assessment?"
      confirmLabel="Delete and start fresh"
      danger
      secondaryLabel={hasAssessment ? continueLabel : undefined}
      onSecondary={hasAssessment ? () => { setConfirmOpen(false); navigate(continueRoute); } : undefined}
      onConfirm={confirmFresh}
      onClose={() => setConfirmOpen(false)}
    >
      <p>
        {hasAssessment
          ? session.kind === 'active' && session.assessmentStatus === 'completed'
            ? 'A completed assessment is associated with this browser tab. Starting a new assessment permanently deletes that assessment, its answers and its stored result.'
            : 'An in-progress assessment is associated with this browser tab. Starting a new assessment permanently deletes its saved answers and organization profile.'
          : 'CyberPulse could not verify whether this browser still has assessment data. Continuing is treated as a destructive fresh start as a precaution.'}
      </p>
      <p>This action cannot be undone. Existing data is deleted only after the new access verification succeeds.</p>
    </ConfirmActionModal>
  );

  if (hero) {
    if (session.kind === 'loading') {
      return <button type="button" className="cp-btn cp-btn--primary" disabled>Checking access…</button>;
    }
    if (hasAssessment) {
      return (
        <>
          <a className="cp-btn cp-btn--primary" href={hrefFor(continueRoute)}>{continueLabel}</a>
          <button type="button" className="cp-btn cp-btn--danger" onClick={openConfirm}>Start new assessment</button>
          {modal}
          {sessionNotice}
        </>
      );
    }
    if (destructive) {
      return (
        <>
          <button type="button" className="cp-btn cp-btn--primary" onClick={openConfirm}>Start assessment</button>
          {modal}
          {sessionNotice}
        </>
      );
    }
    return (
      <>
        <a className="cp-btn cp-btn--primary" href={normalProfile}>Start assessment</a>
        {sessionNotice}
      </>
    );
  }

  if (session.kind === 'loading') {
    return <span className="cp-nav-pending" role="status">Checking…</span>;
  }
  if (hasAssessment) {
    return (
      <>
        <a className="cp-nav-cta" href={hrefFor(continueRoute)}>{continueLabel}</a>
        <a className="cp-nav-danger" href={freshProfile} onClick={openConfirm} aria-label="Start new assessment">Start new</a>
        {modal}
      </>
    );
  }
  if (destructive) {
    return (
      <>
        <a className="cp-nav-cta" href={freshProfile} onClick={openConfirm}>Start assessment</a>
        {modal}
      </>
    );
  }
  return <a className="cp-nav-cta" href={normalProfile}>Start assessment</a>;
}

export function ArchitectLinks() {
  return (
    <div className="cp-architect-links">
      <a href="https://www.iliadis.net/ExecutiveProfile/" target="_blank" rel="noopener noreferrer">
        Executive profile<span className="visually-hidden"> (opens in a new tab)</span>
      </a>
      <a href="https://www.linkedin.com/in/johniliadis/" target="_blank" rel="noopener noreferrer">
        LinkedIn<span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    </div>
  );
}

export function ArchitectCard() {
  return (
    <aside className="cp-architect" aria-labelledby="architect-card-name">
      <span className="cp-architect-seal" aria-hidden>JI</span>
      <div>
        <p className="cp-eyebrow cp-mb-03">Architected by</p>
        <h2 id="architect-card-name">Dr. John Iliadis</h2>
        <p>CISSP · CISM · CRISC · C|CISO</p>
        <p>Assessment model, scoring architecture and methodology behind CyberPulse.</p>
        <ArchitectLinks />
      </div>
    </aside>
  );
}

export function ArchitectFooter() {
  return (
    <div className="cp-footer cp-no-print">
      <div className="cp-container cp-footer-inner">
        <p>
          Built by{' '}
          <a href="https://www.iliadis.net/#john-iliadis" target="_blank" rel="noopener noreferrer external">
            Dr. John ILIADIS<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
          {' '}· Cybersecurity Posture Assessment · <a href="/about">About this product</a>
        </p>
        <a href="/privacy.html">Privacy & data retention</a>
      </div>
    </div>
  );
}

export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="cp-shell">
      <SkipLink />
      <SiteHeader />
      <main id="main-content" className="cp-main" tabIndex={-1}>
        <div className={wide ? 'cp-container' : 'cp-reading'}>{children}</div>
      </main>
      <ArchitectFooter />
    </div>
  );
}

export const DISCLAIMER_PARAGRAPHS = [
  'CyberPulse is an informational, indicative, and inference-based cybersecurity posture estimation tool. It is designed to provide a high-level indication of an organization’s cybersecurity posture and to help identify areas that may warrant further investigation, assessment, or improvement.',
  'CyberPulse does not constitute a cybersecurity audit, risk assessment, compliance assessment, certification, legal opinion, professional advice, or assurance of any kind. Its results must not be treated as definitive, exhaustive, or authoritative representations of an organization’s actual cybersecurity posture, risk exposure, regulatory compliance, or security effectiveness.',
  'CyberPulse estimates cybersecurity posture from 25 high-level questions using a statistical inference model derived from the structure and control areas of an extensive cybersecurity assessment framework associated with the Greek National Cybersecurity Authority (Εθνική Αρχή Κυβερνοασφάλειας). The underlying framework is substantially broader than the 25 questions presented by CyberPulse; therefore, the results are necessarily an estimate based on inferred relationships between the answers provided and the underlying controls. The model uses weighted mappings, applicability assumptions, and probabilistic/Monte Carlo methods to represent uncertainty in that inference.',
  'Accordingly, no user, organization, executive, board, cybersecurity professional, or other decision-maker should rely solely or implicitly on a CyberPulse result to determine cybersecurity strategy, security investments, risk acceptance, remediation priorities, regulatory compliance, incident preparedness, or other material cybersecurity decisions.',
  'CyberPulse should be used only as a general directional signal and starting point for further analysis. Any material cybersecurity decision should be supported by appropriate professional judgment, detailed control-level assessment, organizational context, technical evidence, threat and risk analysis, and, where appropriate, independent cybersecurity, legal, regulatory, or audit advice.',
  'A favorable CyberPulse result does not mean that an organization is secure, free from material vulnerabilities or risks, compliant with applicable laws or regulations, or adequately protected against cyber threats. Conversely, a lower result does not by itself establish that the organization is non-compliant or materially exposed to a specific threat.',
  'CyberPulse does not replace the underlying assessment framework, a detailed control-by-control assessment, a formal risk assessment, penetration testing, vulnerability assessment, security audit, regulatory assessment, or professional cybersecurity advice.',
  'Use of CyberPulse constitutes acknowledgment that its results are estimates intended to provide general direction only and that responsibility for interpreting the results and making any resulting decisions remains entirely with the user and the organization.',
  'CyberPulse is not an official tool of, endorsed by, approved by, sponsored by, or affiliated with the Greek National Cybersecurity Authority. It is an independent initiative and is not intended to represent, reproduce, or replace any tool, methodology, guidance, or assessment issued by the Authority.',
];

export function DisclaimerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const modal = document.querySelector('.cp-modal');
        const items = modal ? [...modal.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled')) : [];
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previousFocus?.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="cp-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="cp-modal" role="dialog" aria-modal="true" aria-labelledby="disclaimer-title">
        <div className="cp-modal-head">
          <div>
            <h2 id="disclaimer-title">Important Disclaimer</h2>
            <p className="cp-note cp-modal-note">IMPORTANT DISCLAIMER — PLEASE READ BEFORE USING CYBERPULSE</p>
          </div>
          <button type="button" className="cp-modal-close" onClick={onClose} aria-label="Close disclaimer">×</button>
        </div>
        <div className="cp-modal-body" tabIndex={0} ref={(element) => open && element?.focus()}>
          {DISCLAIMER_PARAGRAPHS.map((paragraph) => <p key={paragraph.slice(0, 32)}>{paragraph}</p>)}
        </div>
        <div className="cp-panel cp-no-print cp-modal-footer">
          <button type="button" className="cp-btn cp-btn--primary" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}

export function DisclaimerNotice() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="cp-alert cp-alert--info cp-alert--compact cp-mt-12">
        <span aria-hidden className="cp-color-accent cp-fw800">i</span>
        <div>
          <strong>Important</strong>
          <p>
            CyberPulse provides an indicative cybersecurity posture estimate based on 25 questions and must not be relied upon as a standalone basis for cybersecurity, risk, compliance, or business decisions.{' '}
            <button type="button" className="cp-btn cp-btn--ghost cp-btn--small cp-inline-disclaimer-button" onClick={() => setOpen(true)}>
              Read the full disclaimer
            </button>
          </p>
        </div>
      </div>
      <DisclaimerModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function BriefDisclaimer() {
  return (
    <p className="cp-note">
      <strong>Disclaimer:</strong> CyberPulse provides an indicative, inference-based estimate only. It is not an audit, certification, compliance determination, or professional advice, and must not be relied on as a standalone basis for material decisions.
    </p>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <AppShell>
      <div className="cp-loading" role="status" aria-live="polite">
        <div className="cp-grid-center">
          <span className="cp-spinner" aria-hidden />
          <span>{label}</span>
        </div>
      </div>
    </AppShell>
  );
}

export type ErrorKind = 'expired' | 'notfound' | 'nosession' | 'network' | 'other' | 'incomplete' | 'completed';

export function errorKind(error: unknown): ErrorKind {
  if (error instanceof Error && error.name === 'NetworkError') return 'network';
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
  if (code === 'ACCESS_EXPIRED') return 'expired';
  if (code === 'NOT_FOUND') return 'notfound';
  if (code === 'INCOMPLETE') return 'incomplete';
  if (code === 'ALREADY_COMPLETED') return 'completed';
  return 'other';
}

export function AccessState({ kind, onRetry }: { kind: ErrorKind; onRetry?: () => void }) {
  const copy: Record<string, { title: string; description: string }> = {
    expired: { title: 'Access has expired', description: 'Access is time-limited and has now ended. Expired answers and results are removed when automatic cleanup runs. Start a new assessment to continue.' },
    notfound: { title: 'Assessment not available', description: 'This assessment cannot be opened in this browser. Use the browser where you started it, or start a new assessment.' },
    nosession: { title: 'No active assessment', description: 'Start a new assessment to continue.' },
    network: { title: 'Connection problem', description: 'We could not reach the server. Check your connection and try again.' },
    incomplete: { title: 'Assessment incomplete', description: 'One or more answers are missing. Return to the assessment and answer every question before calculating results.' },
    completed: { title: 'Assessment already complete', description: 'This assessment has already been calculated and can no longer be edited.' },
    other: { title: 'Something went wrong', description: 'The request could not be completed. Please try again.' },
  };
  const item = copy[kind] ?? copy.other;
  const retryable = kind === 'network' || kind === 'other';
  useDocumentTitle(`${item.title} | CyberPulse`);
  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <p className="cp-eyebrow">Access status</p>
          <h1 className="cp-title cp-title--small">{item.title}</h1>
          <p className="cp-lede cp-text-105">{item.description}</p>
          <div className="cp-actions">
            {retryable && onRetry ? <button type="button" className="cp-btn cp-btn--primary" onClick={onRetry}>Try again</button> : null}
            {!retryable ? <a className="cp-btn cp-btn--primary" href={hrefFor({ name: 'profile' })}>Start new assessment</a> : null}
            <a className="cp-btn cp-btn--secondary" href="/">Return to CyberPulse</a>
          </div>
        </div>
      </section>
    </AppShell>
  );
}

export function TurnstileBox({ onToken, resetKey = 0, recovery = null }: { onToken: (token: string) => void; resetKey?: number; recovery?: 'expired' | 'failed' | null }) {
  const [config, setConfig] = useState<{ siteKey: string; bypass: boolean } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [scriptRetry, setScriptRetry] = useState(0);
  const [status, setStatus] = useState<'idle' | 'expired' | 'server-failed' | 'widget-error'>('idle');
  const container = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchTurnstileConfig().then((value) => !cancelled && setConfig(value));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!config || config.bypass || !config.siteKey || !container.current) return;
    let cancelled = false;
    const resetWidget = () => {
      if (widgetId.current && window.turnstile?.reset) window.turnstile.reset(widgetId.current);
    };
    const render = () => {
      if (cancelled || !container.current || !window.turnstile) return;
      container.current.innerHTML = '';
      widgetId.current = window.turnstile.render(container.current, {
        sitekey: config.siteKey,
        callback: (token) => {
          setStatus('idle');
          onToken(token);
        },
        'expired-callback': () => {
          setStatus('expired');
          onToken('');
          window.setTimeout(resetWidget, 0);
        },
        'error-callback': () => {
          setStatus('widget-error');
          onToken('');
          window.setTimeout(resetWidget, 0);
        },
      });
    };
    if (window.turnstile) {
      render();
      return;
    }
    setLoadError(false);
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.cyberpulseTurnstile = 'true';
    script.onload = render;
    script.onerror = () => setLoadError(true);
    const timeout = window.setTimeout(() => {
      if (!window.turnstile) setLoadError(true);
    }, 8000);
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [config, onToken, scriptRetry]);

  useEffect(() => {
    if (!resetKey) return;
    setStatus(recovery === 'failed' ? 'server-failed' : 'expired');
    if (widgetId.current && window.turnstile?.reset) window.turnstile.reset(widgetId.current);
  }, [resetKey, recovery]);

  if (loadError) {
    return (
      <div className="cp-turnstile cp-turnstile--message" role="alert">
        <strong>Cloudflare verification could not be loaded.</strong>
        <span>Check your connection. If Cloudflare is blocked by a browser extension, firewall or privacy tool, allow it for this site.</span>
        <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={() => { setLoadError(false); setScriptRetry((value) => value + 1); }}>Try verification again</button>
      </div>
    );
  }
  if (!config) return <div className="cp-turnstile">Loading human verification…</div>;
  if (config.bypass) {
    return (
      <div className="cp-turnstile">
        <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={() => onToken('dev-bypass')}>
          Development verification bypass
        </button>
      </div>
    );
  }
  if (!config.siteKey) return <div className="cp-turnstile">Human verification is not configured.</div>;
  return (
    <>
      <div className="cp-turnstile" ref={container} aria-label="Human verification" />
      {status === 'expired' ? <p className="cp-turnstile-status" role="alert"><strong>Verification expired — try again.</strong> A fresh challenge has been reset automatically; complete it without reloading the page.</p> : null}
      {status === 'server-failed' ? <p className="cp-turnstile-status" role="alert"><strong>Verification could not be validated — try again.</strong> The challenge has been reset automatically.</p> : null}
      {status === 'widget-error' ? <p className="cp-turnstile-status" role="alert"><strong>Cloudflare verification could not be completed.</strong> A fresh challenge has been reset. If this keeps happening, check whether a browser extension, firewall or privacy tool is blocking Cloudflare.</p> : null}
    </>
  );
}
