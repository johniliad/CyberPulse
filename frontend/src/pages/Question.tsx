import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { AccessState, AppShell, errorKind, LoadingState, useDocumentTitle, type ErrorKind } from '../components/common';
import { ANSWER_OPTIONS, QUESTIONS, type CloudDependency, type EntityType, type OptionCode, type OrganizationProfile, type Tri } from '../lib/model';
import { Segmented } from './Profile';
import { getSessionToken, getToken, setAssessmentToken } from '../lib/storage';
import { hrefFor, navigate } from '../lib/router';
import { QUESTION_GUIDANCE } from '../lib/question-guidance';
import { useStoredExpiryState } from '../lib/session';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

async function withRetry<T>(operation: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await operation();
    } catch (error) {
      last = error;
      if (!(error instanceof Error && error.name === 'NetworkError')) throw error;
      if (index + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  throw last;
}

function ExpiryNotice({ state }: { state: ReturnType<typeof useStoredExpiryState> }) {
  if (!state.iso) return null;
  if (state.expired) {
    return <div className="cp-alert cp-alert--danger cp-alert--compact" role="alert"><p><strong>Access expired.</strong> Editing is disabled and saved data is eligible for automatic deletion.</p></div>;
  }
  const totalSeconds = Math.ceil(state.remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (state.finalWarning) {
    return <div className="cp-alert cp-alert--warning cp-alert--compact" role="alert"><p><strong>Final warning:</strong> access expires in {minutes} min {seconds} sec. Finish now; editing will be disabled automatically when the timer reaches zero.</p></div>;
  }
  const remaining = Math.ceil(state.remainingMs / 60000);
  return <p className="cp-note">Access expires in approximately {remaining} minute{remaining === 1 ? '' : 's'}; data is then eligible for automatic deletion.</p>;
}

function InlineProfileEditor({ initial, onCancel, onSaved }: { initial: OrganizationProfile; onCancel: () => void; onSaved: (profile: OrganizationProfile) => void }) {
  const [profile, setProfile] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof OrganizationProfile>(key: K, value: OrganizationProfile[K]) => {
    setProfile((current) => ({ ...current, [key]: value }));
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSaved(profile);
    } catch (cause) {
      setError(errorKind(cause) === 'network' ? 'Connection problem. The profile was not saved.' : 'The profile could not be saved. Review the values and try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="cp-form cp-profile-editor" onSubmit={submit} aria-label="Edit organization profile">
      <div className="cp-field">
        <label htmlFor="edit-organization-name">Organization name</label>
        <input className="cp-input" id="edit-organization-name" required maxLength={200} value={profile.name} onChange={(event) => set('name', event.target.value)} />
      </div>
      <Segmented<EntityType> name="edit-entity" label="Entity type" options={['Essential','Important','Unknown']} value={profile.entity_type} onChange={(value) => set('entity_type', value)} />
      <Segmented<Tri> name="edit-ai" label="Material use of AI systems" options={['Yes','No','Unsure']} value={profile.ai_use} onChange={(value) => set('ai_use', value)} />
      <Segmented<Tri> name="edit-ot" label="Use of OT / IoT / IoMT" options={['Yes','No','Unsure']} value={profile.ot_iot_iomt_use} onChange={(value) => set('ot_iot_iomt_use', value)} />
      <Segmented<Tri> name="edit-software" label="In-house software development" options={['Yes','No','Unsure']} value={profile.software_development} onChange={(value) => set('software_development', value)} />
      <Segmented<CloudDependency> name="edit-cloud" label="Cloud dependency" options={['Low','Medium','High']} value={profile.cloud_dependency} onChange={(value) => set('cloud_dependency', value)} />
      <p className="cp-note">Applicability changes affect the final calculation but do not erase saved answers. Entity type and cloud dependency remain context only.</p>
      {error ? <p role="alert" className="cp-error-text">{error}</p> : null}
      <div className="cp-btn-row">
        <button type="submit" className="cp-btn cp-btn--primary cp-btn--small" disabled={busy || !profile.name.trim()}>{busy ? 'Saving…' : 'Save profile'}</button>
        <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

const sharedSaveQueue: { current: Promise<unknown> } = { current: Promise.resolve() };
const pendingSaves = new Set<Promise<unknown>>();

export function QuestionPage({ id, index }: { id: string; index: number }) {
  const questionIndex = index - 1;
  const question = QUESTIONS[questionIndex];
  useDocumentTitle(`Question ${index} of ${QUESTIONS.length} — CyberPulse`);
  const [assessment, setAssessment] = useState<{ name: string; profile: OrganizationProfile | null; answers: Record<string, string> } | null>(null);
  const [fatal, setFatal] = useState<ErrorKind | 'nosession' | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [calcState, setCalcState] = useState<'idle' | 'running' | 'error'>('idle');
  const [calcMessage, setCalcMessage] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [online, setOnline] = useState(true);
  const expiryState = useStoredExpiryState();

  const token = useCallback(() => {
    const value = getToken(id) ?? getSessionToken();
    if (value && !getToken(id)) setAssessmentToken(id, value);
    return value;
  }, [id]);

  const load = useCallback(() => {
    const value = token();
    if (!value) {
      setFatal('nosession');
      return;
    }
    setFatal(null);
    withRetry(() => api.getAssessment(id, value))
      .then((result) => {
        if (result.status === 'completed') {
          navigate({ name: 'results', id });
          return;
        }
        setAssessment({ name: result.profile?.name ?? '', profile: result.profile, answers: result.answers });
      })
      .catch((error) => setFatal(errorKind(error)));
  }, [id, token]);

  useEffect(load, [load]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  useEffect(() => {
    setSaveState('idle');
    setCalcMessage(null);
  }, [questionIndex]);

  if (!question) {
    return <AccessState kind="notfound" />;
  }

  const persist = (option: OptionCode) => {
    const value = token();
    if (!value) {
      setFatal('nosession');
      return Promise.reject(new Error('no session'));
    }
    setSaveState('saving');
    const promise = sharedSaveQueue.current
      .catch(() => undefined)
      .then(() => withRetry(() => api.saveAnswer(id, value, question.code, option)))
      .then(() => setSaveState('saved'))
      .catch((error) => {
        const kind = errorKind(error);
        if (kind === 'expired' || kind === 'notfound') setFatal(kind);
        else if (kind === 'completed') navigate({ name: 'results', id });
        setSaveState('error');
        throw error;
      });
    sharedSaveQueue.current = promise;
    const tracked = promise.catch(() => undefined);
    pendingSaves.add(tracked);
    void tracked.finally(() => pendingSaves.delete(tracked));
    return promise;
  };

  useEffect(() => {
    if (!online || saveState !== 'error' || !assessment?.answers[question.code]) return;
    persist(assessment.answers[question.code] as OptionCode).catch(() => undefined);
    // The retry is intentionally triggered only by connectivity/state transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, saveState, question.code]);

  const select = (option: string) => {
    if (!assessment || expiryState.expired) return;
    setAssessment({ ...assessment, answers: { ...assessment.answers, [question.code]: option } });
    persist(option as OptionCode).catch(() => undefined);
  };

  const saveProfile = async (profile: OrganizationProfile) => {
    const value = token();
    if (!value || !assessment) return;
    const result = await api.updateProfile(id, value, profile);
    setAssessment({ ...assessment, name: result.profile.name, profile: result.profile });
    setEditingProfile(false);
  };

  const finish = async () => {
    const value = token();
    if (!value || !assessment) return;
    setCalcState('running');
    setCalcMessage(null);
    try {
      if (pendingSaves.size) await Promise.all([...pendingSaves]);
      if (saveState === 'error') await persist(assessment.answers[question.code] as OptionCode);
      await withRetry(() => api.calculate(id, value), 2);
      navigate({ name: 'results', id });
    } catch (error) {
      const kind = errorKind(error);
      if (kind === 'expired' || kind === 'notfound') {
        setFatal(kind);
        return;
      }
      if (kind === 'incomplete') {
        load();
        setCalcMessage('Some answers were not saved. Please review the questions marked unanswered.');
      } else {
        setCalcMessage(kind === 'network'
          ? 'Connection problem while calculating. Your answers are saved — try again.'
          : 'The results could not be calculated. Your answers are saved — try again.');
      }
      setCalcState('error');
    }
  };

  if (expiryState.expired) return <AccessState kind="expired" />;
  if (fatal) return <AccessState kind={fatal} onRetry={load} />;
  if (!assessment) return <LoadingState label="Loading your assessment…" />;

  const answers = assessment.answers;
  const answered = QUESTIONS.filter((item) => answers[item.code]).length;
  const firstMissing = QUESTIONS.findIndex((item) => !answers[item.code]);
  const isLast = questionIndex === QUESTIONS.length - 1;
  const busy = calcState === 'running';
  const progress = Math.round((answered / QUESTIONS.length) * 100);

  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-question-wrap">
          <div className="cp-progress" aria-label={`Question ${index} of ${QUESTIONS.length}`}>
            <div className="cp-progress-top">
              <span>{assessment.name || 'Assessment'}</span>
              <span>Question {index} of {QUESTIONS.length} · {answered} answered</span>
            </div>
            <div className="cp-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={QUESTIONS.length} aria-valuenow={answered} aria-label="Assessment progress">
              <div className={`cp-progress-fill cp-w-${progress}`} />
            </div>
          </div>
          <div className="cp-btn-row cp-flex-end cp-mb-1">
            <button type="button" className="cp-btn cp-btn--secondary cp-btn--small" onClick={() => setEditingProfile((value) => !value)} aria-expanded={editingProfile} disabled={!assessment.profile || expiryState.expired}>{editingProfile ? 'Close profile editor' : 'Edit profile'}</button>
          </div>
          {editingProfile && assessment.profile ? <InlineProfileEditor initial={assessment.profile} onCancel={() => setEditingProfile(false)} onSaved={saveProfile} /> : null}
          {!online ? (
            <div className="cp-alert cp-alert--danger cp-mb-1" role="status">
              <p>You are offline. Answers cannot be saved while offline; CyberPulse will automatically retry a failed answer when the connection returns.</p>
            </div>
          ) : null}

          <ExpiryNotice state={expiryState} />
          <a className="skip-link cp-question-skip" href="#answer-options">Skip to answer options</a>
          <details className="cp-question-jump">
            <summary>Jump to question</summary>
            <nav className="cp-question-map" aria-label="Jump to question">
              {QUESTIONS.map((item, number) => (
                <a key={item.code} href={hrefFor({ name: 'question', id, index: number + 1 })} aria-current={number + 1 === index ? 'step' : undefined} className={answers[item.code] ? 'is-answered' : ''}>{number + 1}</a>
              ))}
            </nav>
          </details>
          <section className="cp-surface cp-question-card" aria-labelledby="question-title">
            <p className="cp-eyebrow">{question.code} · {question.title}</p>
            <h1 id="question-title">{question.question}</h1>
            <details className="cp-question-guidance">
              <summary>Why this question matters and what strong looks like</summary>
              <div className="cp-question-guidance-body">
                <p>{QUESTION_GUIDANCE[question.code].why}</p>
                <p><strong>What strong looks like:</strong> {QUESTION_GUIDANCE[question.code].strong}</p>
                <p><strong>Evidence or examples to consider:</strong></p>
                <ul>{QUESTION_GUIDANCE[question.code].evidence.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            </details>
            <div className="cp-options" id="answer-options" tabIndex={-1} role="radiogroup" aria-label={`Answer options for ${question.title}`}>
              {ANSWER_OPTIONS.map((option) => (
                <label className="cp-option" key={option.code}>
                  <input
                    type="radio"
                    name={`question-${question.code}`}
                    value={option.code}
                    checked={answers[question.code] === option.code}
                    onChange={() => select(option.code)}
                    disabled={expiryState.expired}
                  />
                  <span className="cp-option-body">
                    <span className="cp-option-letter" aria-hidden>{option.code}</span>
                    <span>
                      <span className="cp-option-title">{option.label}</span>
                      <span className="cp-option-desc cp-block">{option.description}</span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="cp-save-state cp-save-state--spaced" aria-live="polite">
              {saveState === 'saving' ? 'Saving…' : null}
              {saveState === 'saved' ? 'Saved' : null}
              {saveState === 'error' ? (
                <span role="alert" className="cp-error-text">
                  Your answer could not be saved.{' '}
                  <button type="button" className="cp-btn cp-btn--ghost cp-btn--small" onClick={() => persist(answers[question.code] as OptionCode).catch(() => undefined)}>Retry</button>
                </span>
              ) : null}
            </div>
            <nav className="cp-question-nav" aria-label="Question navigation">
              {questionIndex > 0 ? (
                <a className="cp-btn cp-btn--secondary" href={hrefFor({ name: 'question', id, index: questionIndex })} aria-disabled={busy}>Back</a>
              ) : <span />}
              {isLast ? (
                <button type="button" className="cp-btn cp-btn--primary" onClick={() => navigate({ name: 'review', id })} disabled={answered < QUESTIONS.length || saveState === 'saving' || saveState === 'error' || expiryState.expired}>
                  Review answers
                </button>
              ) : (
                <button type="button" className="cp-btn cp-btn--primary" onClick={() => navigate({ name: 'question', id, index: index + 1 })} disabled={!answers[question.code] || expiryState.expired}>
                  Continue
                </button>
              )}
            </nav>
          </section>
          {busy ? <p role="status" className="cp-note cp-text-right">Calculating on the server. This takes a few seconds.</p> : null}
          {calcMessage ? <p role="alert" className="cp-error-text cp-text-right">{calcMessage}</p> : null}
          {isLast && answered < QUESTIONS.length && firstMissing >= 0 ? (
            <p className="cp-note cp-text-right">
              {QUESTIONS.length - answered} question(s) still unanswered.{' '}
              <a href={hrefFor({ name: 'question', id, index: firstMissing + 1 })}>Go to question {firstMissing + 1}</a>
            </p>
          ) : null}
        </div>
      </section>
    </AppShell>
  );
}
