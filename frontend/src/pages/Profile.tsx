import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { AccessState, AppShell, errorKind, LoadingState, TurnstileBox, useDocumentTitle, type ErrorKind } from '../components/common';
import type { CloudDependency, EntityType, OrganizationProfile, Tri } from '../lib/model';
import { clearAuthStorage, getSessionToken, listKnownTokens, setAssessmentToken, setSessionExpiry, setSessionToken } from '../lib/storage';
import { navigate } from '../lib/router';
import { useStoredExpiryState } from '../lib/session';

export function Segmented<T extends string>({
  name,
  label,
  hint,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  hint?: string;
  options: readonly T[];
  value: T | '';
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="cp-fieldset">
      <legend>{label}</legend>
      {hint ? <p className="cp-help cp-m0">{hint}</p> : null}
      <div className="cp-choice-row">
        {options.map((option) => (
          <label className="cp-choice" key={option}>
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function VerificationGate({ onToken, resetKey, recovery }: { onToken: (token: string) => void; resetKey: number; recovery: 'expired' | 'failed' | null }) {
  useDocumentTitle('Verify access — CyberPulse');
  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel cp-narrow-panel">
          <p className="cp-eyebrow">Open access</p>
          <h1 className="cp-title cp-title--small">Verify to start a new assessment</h1>
          <p className="cp-lede cp-text-103">
            CyberPulse is free to use without sign-up. Complete this one-time human verification to start a fresh assessment in this browser tab.
          </p>
          <div className="cp-mt-15">
            <TurnstileBox onToken={onToken} resetKey={resetKey} recovery={recovery} />
          </div>
          <p className="cp-note">If prior token-owned assessment data exists in this browser, successful verification deletes it.</p>
        </div>
      </section>
    </AppShell>
  );
}

type ProfileDraft = Omit<OrganizationProfile, 'entity_type' | 'ai_use' | 'ot_iot_iomt_use' | 'software_development' | 'cloud_dependency'> & {
  entity_type: EntityType | '';
  ai_use: Tri | '';
  ot_iot_iomt_use: Tri | '';
  software_development: Tri | '';
  cloud_dependency: CloudDependency | '';
};

export function ProfilePage({ fresh = false }: { fresh?: boolean }) {
  useDocumentTitle('Organization profile — CyberPulse');
  const [profile, setProfile] = useState<ProfileDraft>({
    name: '',
    entity_type: '',
    ai_use: '',
    ot_iot_iomt_use: '',
    software_development: '',
    cloud_dependency: '',
  });
  const [gate, setGate] = useState<'verify' | 'loading' | 'ok' | ErrorKind>(fresh ? 'verify' : 'loading');
  const [verificationRecovery, setVerificationRecovery] = useState<{ key: number; kind: 'expired' | 'failed' | null }>({ key: 0, kind: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const expiryState = useStoredExpiryState();

  const set = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
    setProfile((current) => ({ ...current, [key]: value }));
  };

  const resumeExisting = useCallback(() => {
    if (fresh) {
      setGate('verify');
      return;
    }
    const session = getSessionToken();
    if (!session) {
      setGate('verify');
      return;
    }
    setGate('loading');
    api.getSession(session)
      .then((result) => {
        setSessionExpiry(result.expires_at);
        if (result.assessment_id) {
          setAssessmentToken(result.assessment_id, session);
          navigate(result.status === 'completed'
            ? { name: 'results', id: result.assessment_id }
            : { name: 'question', id: result.assessment_id, index: 1 });
          return;
        }
        setGate('ok');
      })
      .catch((err) => {
        const kind = errorKind(err);
        if (kind === 'expired' || kind === 'notfound') {
          clearAuthStorage();
          setGate('verify');
        } else {
          setGate(kind);
        }
      });
  }, [fresh]);

  useEffect(resumeExisting, [resumeExisting]);

  const start = useCallback((turnstileToken: string) => {
    if (!turnstileToken) return;
    setGate('loading');
    api.startOpenSession(listKnownTokens(), turnstileToken)
      .then((result) => {
        clearAuthStorage();
        setSessionToken(result.session);
        setSessionExpiry(result.expires_at);
        setBusy(false);
        setGate('ok');
      })
      .catch((err) => {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'VERIFICATION_EXPIRED' || code === 'VERIFICATION_FAILED') {
          setVerificationRecovery((current) => ({ key: current.key + 1, kind: code === 'VERIFICATION_EXPIRED' ? 'expired' : 'failed' }));
          setGate('verify');
          return;
        }
        setGate(errorKind(err));
      });
  }, []);

  const retry = () => {
    if (!fresh && getSessionToken()) resumeExisting();
    else setGate('verify');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = getSessionToken();
      if (!session) {
        setGate('nosession');
        return;
      }
      if (!profile.entity_type || !profile.ai_use || !profile.ot_iot_iomt_use || !profile.software_development || !profile.cloud_dependency) {
        setError('Please answer every profile question before continuing.');
        setBusy(false);
        return;
      }
      const result = await api.createAssessment(session, profile as OrganizationProfile);
      setAssessmentToken(result.id, session);
      navigate({ name: 'question', id: result.id, index: 1 });
    } catch (err) {
      const kind = errorKind(err);
      if (kind === 'expired' || kind === 'notfound') {
        clearAuthStorage();
        retry();
        return;
      }
      setError(kind === 'network' ? 'Connection problem. Check your connection and try again.' : 'The assessment could not be created. Please try again.');
      setBusy(false);
    }
  };

  if (expiryState.expired) return <AccessState kind="expired" onRetry={retry} />;
  if (gate === 'verify') return <VerificationGate onToken={start} resetKey={verificationRecovery.key} recovery={verificationRecovery.kind} />;
  if (gate === 'loading') return <LoadingState label="Checking access…" />;
  if (gate !== 'ok') return <AccessState kind={gate} onRetry={retry} />;

  return (
    <AppShell>
      <section className="cp-section">
        <div className="cp-surface cp-panel">
          <p className="cp-eyebrow">Step 1 of 2</p>
          <h1 className="cp-title cp-title--small">Organization profile</h1>
          <p className="cp-lede cp-text-102">
            This is a fresh assessment. Access lasts up to 2 hours by default in this tab. Saved answers and results are removed when you start fresh and become eligible for automatic cleanup after expiry.
          </p>
          <form className="cp-form cp-mt-2" onSubmit={submit}>
            <div className="cp-field">
              <label htmlFor="organization-name">Organization name</label>
              <input
                className="cp-input"
                id="organization-name"
                required
                maxLength={200}
                value={profile.name}
                onChange={(event) => set('name', event.target.value)}
                autoComplete="organization"
              />
            </div>

            <section className="cp-form cp-border-top cp-pt-15" aria-label="Applicability profile">
              <Segmented<EntityType>
                name="entity"
                label="Entity type"
                hint="Self-declared. This is not a legal classification."
                options={['Essential', 'Important', 'Unknown']}
                value={profile.entity_type}
                onChange={(value) => set('entity_type', value)}
              />
              <Segmented<Tri>
                name="ai"
                label="Material use of AI systems"
                options={['Yes', 'No', 'Unsure']}
                value={profile.ai_use}
                onChange={(value) => set('ai_use', value)}
              />
              <Segmented<Tri>
                name="ot"
                label="Use of OT / IoT / IoMT"
                options={['Yes', 'No', 'Unsure']}
                value={profile.ot_iot_iomt_use}
                onChange={(value) => set('ot_iot_iomt_use', value)}
              />
              <Segmented<Tri>
                name="software"
                label="In-house software development"
                options={['Yes', 'No', 'Unsure']}
                value={profile.software_development}
                onChange={(value) => set('software_development', value)}
              />
              <Segmented<CloudDependency>
                name="cloud"
                label="Cloud dependency"
                options={['Low', 'Medium', 'High']}
                value={profile.cloud_dependency}
                onChange={(value) => set('cloud_dependency', value)}
              />
              <p className="cp-note">
                Select an answer for every profile question. “Unsure” is an explicit uncertainty choice: it keeps controls in scope and widens the Likely Range. Entity type and cloud dependency are context only and do not alter the score.
              </p>
            </section>

            <div className="cp-btn-row cp-flex-end cp-border-top cp-pt-14">
              {error ? <p role="alert" className="cp-error-text cp-m0 cp-mr-auto">{error}</p> : null}
              <button className="cp-btn cp-btn--primary" type="submit" disabled={busy || profile.name.trim().length === 0 || !profile.entity_type || !profile.ai_use || !profile.ot_iot_iomt_use || !profile.software_development || !profile.cloud_dependency}>
                {busy ? 'Creating…' : 'Continue to questions'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </AppShell>
  );
}
