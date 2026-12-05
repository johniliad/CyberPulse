import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { AccessState, AppShell, errorKind, LoadingState, useDocumentTitle, type ErrorKind } from '../components/common';
import { ANSWER_OPTIONS, QUESTIONS, type OrganizationProfile } from '../lib/model';
import { getSessionToken, getToken, setAssessmentToken } from '../lib/storage';
import { hrefFor, navigate } from '../lib/router';
import { useStoredExpiryState } from '../lib/session';
import { drainSaves } from '../lib/save-queue';

type ReviewState =
  | { kind: 'loading' }
  | { kind: 'error'; error: ErrorKind | 'nosession' }
  | { kind: 'ready'; profile: OrganizationProfile | null; answers: Record<string, string> };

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

export function ReviewPage({ id }: { id: string }) {
  useDocumentTitle('Review answers — CyberPulse');
  const [state, setState] = useState<ReviewState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const expiryState = useStoredExpiryState();

  const token = useCallback(() => {
    const value = getToken(id) ?? getSessionToken();
    if (value && !getToken(id)) setAssessmentToken(id, value);
    return value;
  }, [id]);

  const load = useCallback(() => {
    const value = token();
    if (!value) {
      setState({ kind: 'error', error: 'nosession' });
      return;
    }
    setState({ kind: 'loading' });
    drainSaves()
      .then(() => retry(() => api.getAssessment(id, value)))
      .then((assessment) => {
        if (assessment.status === 'completed') {
          navigate({ name: 'results', id });
          return;
        }
        setState({ kind: 'ready', profile: assessment.profile, answers: assessment.answers });
      })
      .catch((error) => setState({ kind: 'error', error: errorKind(error) }));
  }, [id, token]);

  useEffect(load, [load]);

  if (expiryState.expired) return <AccessState kind="expired" />;
  if (state.kind === 'error') return <AccessState kind={state.error} onRetry={load} />;
  if (state.kind === 'loading') return <LoadingState label="Preparing your answer review…" />;

  const rows = QUESTIONS.map((question, index) => {
    const answer = state.answers[question.code];
    const option = ANSWER_OPTIONS.find((item) => item.code === answer);
    return { question, index: index + 1, answer, option };
  });
  const missing = rows.filter((row) => !row.answer);
  const unknown = rows.filter((row) => row.answer === 'U');
  const scored = rows.filter((row) => row.answer && row.answer !== 'U');
  const complete = missing.length === 0;
  const noDirectEvidence = complete && scored.length === 0;

  const calculate = async () => {
    const value = token();
    if (!value || busy || !complete || noDirectEvidence) return;
    setBusy(true);
    setMessage(null);
    try {
      await drainSaves();
      await retry(() => api.calculate(id, value));
      navigate({ name: 'results', id });
    } catch (error) {
      const kind = errorKind(error);
      if (kind === 'expired' || kind === 'notfound') {
        setState({ kind: 'error', error: kind });
        return;
      }
      setMessage(kind === 'network'
        ? 'Connection problem while calculating. Your answers are saved — try again.'
        : kind === 'incomplete'
          ? 'Some answers were not saved. Review the rows marked unanswered below.'
          : 'The results could not be calculated. Your answers are saved — try again.');
      setBusy(false);
      load();
    }
  };

  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel cp-review-panel">
          <p className="cp-eyebrow">Final review</p>
          <h1>Review your answers before calculation</h1>
          <p className="cp-lede cp-text-103">
            Calculation is irreversible. After it succeeds, the organization profile and all answers become immutable.
            Use this final review to correct mistakes or replace uncertain guesses with <strong>Don’t know / insufficient evidence</strong>.
          </p>
          <div className="cp-review-summary" role="status">
            <span className="cp-badge cp-badge--muted">{scored.length} evidence-based answers</span>
            <span className="cp-badge cp-badge--medium">{unknown.length} insufficient-evidence answers</span>
            <span className="cp-badge cp-badge--muted">{missing.length} unanswered</span>
          </div>
          {unknown.length ? (
            <div className="cp-alert cp-alert--warning cp-alert--compact">
              <p><strong>Uncertainty will be represented explicitly.</strong> Insufficient-evidence answers are excluded from direct maturity scoring and widen the Likely Range. They also reduce model confidence.</p>
            </div>
          ) : null}
          {noDirectEvidence ? (
            <div className="cp-alert cp-alert--danger" role="alert">
              <p><strong>Calculation is not meaningful yet.</strong> Every answer is marked insufficient evidence, so there is no direct answer evidence from which to calculate a readiness estimate. Answer at least one question from evidence, or do not use the result.</p>
            </div>
          ) : null}
          <div className="cp-review-list">
            {rows.map((row) => (
              <article key={row.question.code} className={`cp-review-row ${!row.answer ? 'is-missing' : ''} ${row.answer === 'U' ? 'is-unknown' : ''}`}>
                <div>
                  <p className="cp-review-question"><strong>{row.index}. {row.question.title}</strong></p>
                  <p className="cp-review-text">{row.question.question}</p>
                  <p className="cp-review-answer">
                    {row.option ? <><strong>{row.option.label}</strong> — {row.option.description}</> : <strong>Unanswered</strong>}
                  </p>
                </div>
                <a className="cp-btn cp-btn--secondary cp-btn--small" href={hrefFor({ name: 'question', id, index: row.index })}>Edit</a>
              </article>
            ))}
          </div>
          {message ? <p role="alert" className="cp-error-text">{message}</p> : null}
          <div className="cp-actions cp-review-actions">
            <a className="cp-btn cp-btn--secondary" href={hrefFor({ name: 'question', id, index: QUESTIONS.length })}>Back to question {QUESTIONS.length}</a>
            <button type="button" className="cp-btn cp-btn--primary" onClick={calculate} disabled={busy || !complete || noDirectEvidence || expiryState.expired}>
              {busy ? 'Calculating results…' : 'Confirm and calculate irreversibly'}
            </button>
          </div>
          {!complete ? <p className="cp-note cp-text-right">{missing.length} question(s) remain unanswered.</p> : null}
          {busy ? <p role="status" className="cp-note cp-text-right">Calculating on the server. This can take several seconds on shared hosting.</p> : null}
        </div>
      </section>
    </AppShell>
  );
}
