import raw from '../data/nis2-model-v1_1.json';

export type Tri = 'Yes' | 'No' | 'Unsure';
export type EntityType = 'Essential' | 'Important' | 'Unknown';
export type CloudDependency = 'Low' | 'Medium' | 'High';
export type OptionCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'U';

export interface AnswerOption {
  code: OptionCode;
  label: string;
  maturity: number | null;
  description: string;
}

export interface Question {
  code: string;
  title: string;
  question: string;
  display_order: number;
}

export interface Domain {
  code: string;
  name: string;
}

export interface Control {
  control_code: string;
  domain_code: string;
  control_text_el: string;
  weight: number;
  applicability: string;
}

export interface InferenceMapping {
  control_code: string;
  question_code: string;
  influence_weight: number;
  confidence: 'high' | 'medium' | 'low';
  rationale: string;
}

export interface ApplicabilityRule {
  rule_code: string;
  description: string;
  profile_field: 'ai_use' | 'ot_iot_iomt_use' | 'software_development';
  no_action: string;
  unsure_action: string;
}

export interface ModelData {
  assessment_model: Record<string, unknown> & { version: string };
  domains: Domain[];
  questions: Question[];
  answer_options: AnswerOption[];
  controls: Control[];
  inference_mappings: InferenceMapping[];
  applicability_rules: ApplicabilityRule[];
  scoring: Record<string, unknown>;
  interpretation_catalog: {
    source?: string;
    rules?: Record<string, string>;
    critical_domains?: string[];
    domain_copy?: Record<string, Record<string, string>>;
  };
  organization_profile: Record<string, unknown>;
}

export const MODEL = raw as unknown as ModelData;

export const MODEL_INFO = {
  displayName: 'NIS2 Executive Rapid Assessment',
  modelKey: 'nis2_executive_rapid_v1_1',
  version: MODEL.assessment_model.version,
  questionCount: MODEL.questions.length,
  domainCount: MODEL.domains.length,
  controlCount: MODEL.controls.length,
  inferenceCount: MODEL.inference_mappings.length,
};

export const QUESTIONS = [...MODEL.questions].sort((a, b) => a.display_order - b.display_order);
export const ANSWER_OPTIONS = MODEL.answer_options;
export const DOMAINS = MODEL.domains;
export const CONTROL_MAP = new Map(MODEL.controls.map((control) => [control.control_code, control]));
export const CRITICAL_DOMAIN_CODES = Object.keys(MODEL.interpretation_catalog.critical_domains ?? { 10: true, 14: true, 21: true, 24: true });

export function domainCopy(domainCode: string, key: 'gap' | 'strength' | 'recommendation'): string | undefined {
  return MODEL.interpretation_catalog.domain_copy?.[domainCode]?.[key];
}

export function domainByCode(code: string): Domain | undefined {
  return DOMAINS.find((domain) => domain.code === code);
}

export function formatScore(value: number | null | undefined, digits = 1): string {
  return value == null || Number.isNaN(value) ? 'N/A' : value.toFixed(digits);
}

export function questionNumber(code: string): number {
  return Number.parseInt(code.replace(/^Q/, ''), 10);
}

export interface DomainResult {
  code: string;
  name: string;
  order: number;
  score: number | null;
  applicable: boolean;
  is_strength: boolean;
  is_gap: boolean;
  needs_recommendation: boolean;
  is_critical_gap: boolean;
}

export interface NamedDomainScore {
  domain_code: string;
  name: string;
  score: number;
  text: string;
  is_critical_domain: boolean;
}

export interface AssessmentResult {
  assessment_id: string;
  model_version: string;
  score: number;
  range_low: number;
  range_high: number;
  raw_p10: number;
  raw_p90: number;
  iterations: number;
  seed: number;
  confidence: 'High' | 'Medium' | 'Low';
  high_share: number;
  unresolved_share: number;
  readiness_label: string;
  critical_gap: boolean;
  critical_gap_summary: string | null;
  strengths: NamedDomainScore[];
  gaps: NamedDomainScore[];
  recommendations: NamedDomainScore[];
  calculated_at: string;
  domains: DomainResult[];
  controls?: ControlResult[];
}

export interface ControlResult {
  control_code: string;
  applicable: boolean;
  applicability_uncertain: boolean;
  estimate: number | null;
  insufficient_evidence?: boolean;
  unknown_evidence_ratio?: number;
}

export interface OrganizationProfile {
  name: string;
  entity_type: EntityType;
  ai_use: Tri;
  ot_iot_iomt_use: Tri;
  software_development: Tri;
  cloud_dependency: CloudDependency;
}
