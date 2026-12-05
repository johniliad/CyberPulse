import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { AccessState, AppShell, errorKind, LoadingState, useDocumentTitle, type ErrorKind } from '../components/common';
import { ExecutiveReportView, MethodologyContent } from '../components/report';
import type { AssessmentResult, OrganizationProfile } from '../lib/model';
import { QUESTIONS } from '../lib/model';
import { getSessionToken, getToken, setAssessmentToken } from '../lib/storage';
import { hrefFor } from '../lib/router';
import { useStoredExpiryState } from '../lib/session';

type ResultState =
  | { kind: 'loading' }
  | { kind: 'error'; error: ErrorKind | 'nosession' }
  | { kind: 'incomplete'; firstMissing: number }
  | { kind: 'ready'; result: AssessmentResult; profile: OrganizationProfile | null; answers: Record<string, string> };

async function retry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Error && error.name === 'NetworkError') {
      await new Promise((resolve) => setTimeout(resolve, 350));
      return operation();
    }
    throw error;
  }
}

export function useResult(id: string) {
  const [state, setState] = useState<ResultState>({ kind: 'loading' });
  const load = useCallback(() => {
    const token = getToken(id) ?? getSessionToken();
    if (!token) {
      setState({ kind: 'error', error: 'nosession' });
      return;
    }
    setAssessmentToken(id, token);
    setState({ kind: 'loading' });
    Promise.all([
      retry(() => api.getResult(id, token)),
      retry(() => api.getAssessment(id, token)),
    ]).then(([result, assessment]) => {
      if (!result) {
        const missingIndex = QUESTIONS.findIndex((question) => !assessment.answers[question.code]);
        setState({ kind: 'incomplete', firstMissing: missingIndex >= 0 ? missingIndex + 1 : QUESTIONS.length });
      } else {
        setState({ kind: 'ready', result, profile: assessment.profile, answers: assessment.answers });
      }
    }).catch((error) => setState({ kind: 'error', error: errorKind(error) }));
  }, [id]);
  useEffect(load, [load]);
  return { state, reload: load };
}

function IncompleteState({ id, firstMissing, onComplete }: { id: string; firstMissing: number; onComplete: () => void }) {
  useDocumentTitle('Assessment incomplete — CyberPulse');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const complete = firstMissing === QUESTIONS.length;
  const calculate = async () => {
    const token = getToken(id) ?? getSessionToken();
    if (!token) {
      setError('No active access token is available in this browser tab.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.calculate(id, token);
      onComplete();
    } catch (cause) {
      setError(errorKind(cause) === 'network' ? 'Connection problem while calculating. Try again.' : 'The result could not be calculated. Return to the final question and try again.');
      setBusy(false);
    }
  };
  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <p className="cp-eyebrow">Results unavailable</p>
          <h1 className="cp-title cp-title--small">{complete ? 'Ready to calculate' : 'Assessment incomplete'}</h1>
          <p className="cp-lede cp-text-103">
            {complete
              ? 'All 25 answers have been saved, but the final calculation did not complete. Your answers are preserved; calculate them now.'
              : 'Results are calculated only after all 25 answers have been saved.'}
          </p>
          {error ? <p role="alert" className="cp-error-text">{error}</p> : null}
          <div className="cp-actions">
            {complete ? <button type="button" className="cp-btn cp-btn--primary" onClick={calculate} disabled={busy}>{busy ? 'Calculating…' : 'Calculate results'}</button> : null}
            <a className="cp-btn cp-btn--secondary" href={hrefFor({ name: 'question', id, index: firstMissing })}>{complete ? 'Review final question' : `Continue at question ${firstMissing}`}</a>
          </div>
        </div>
      </section>
    </AppShell>
  );
}

export function PublicMethodologyPage() {
  useDocumentTitle('Methodology — CyberPulse');
  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <p className="cp-eyebrow">Transparency</p>
          <h1>Methodology & limitations</h1>
          <div className="cp-mt-15"><MethodologyContent /></div>
        </div>
      </section>
    </AppShell>
  );
}

export function ResultsPage({ id }: { id: string }) {
  useDocumentTitle('Results — CyberPulse');
  const { state, reload } = useResult(id);
  const expiry = useStoredExpiryState();
  if (expiry.expired) return <AccessState kind="expired" />;
  if (state.kind === 'loading') return <LoadingState label="Loading your results…" />;
  if (state.kind === 'error') return <AccessState kind={state.error} onRetry={reload} />;
  if (state.kind === 'incomplete') return <IncompleteState id={id} firstMissing={state.firstMissing} onComplete={reload} />;
  return <ExecutiveReportView id={id} result={state.result} profile={state.profile} answers={state.answers} />;
}

export function ReportPage({ id }: { id: string }) {
  useDocumentTitle('Executive report — CyberPulse');
  const { state, reload } = useResult(id);
  const expiry = useStoredExpiryState();
  if (expiry.expired) return <AccessState kind="expired" />;
  if (state.kind === 'loading') return <LoadingState label="Preparing executive report…" />;
  if (state.kind === 'error') return <AccessState kind={state.error} onRetry={reload} />;
  if (state.kind === 'incomplete') return <IncompleteState id={id} firstMissing={state.firstMissing} onComplete={reload} />;
  return <ExecutiveReportView id={id} result={state.result} profile={state.profile} answers={state.answers} printable />;
}

export function MethodologyPage({ id }: { id: string }) {
  useDocumentTitle('Methodology — CyberPulse');
  const { state, reload } = useResult(id);
  if (state.kind === 'loading') return <LoadingState label="Loading methodology…" />;
  if (state.kind === 'error') return <AccessState kind={state.error} onRetry={reload} />;
  const result = state.kind === 'ready' ? state.result : null;
  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <div className="cp-report-head cp-p0">
            <div>
              <p className="cp-eyebrow">Transparency</p>
              <h1>Methodology & limitations</h1>
              <p className="cp-report-meta">How CyberPulse turns executive answers into an indicative readiness estimate.</p>
            </div>
            <div className="cp-btn-row cp-no-print">
              <a className="cp-btn cp-btn--secondary cp-btn--small" href={hrefFor({ name: 'results', id })}>Back to results</a>
            </div>
          </div>
          <div className="cp-mt-15">
            <MethodologyContent result={result ?? undefined} />
          </div>
        </div>
      </section>
    </AppShell>
  );
}
