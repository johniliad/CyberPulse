import { MODEL_V1_1 as M } from '@/lib/scoring/model-input';
import { scoreAssessment, type Answers, type ProfileInput } from '@/lib/scoring/engine';
import { seedFromString, simulateLikelyRange } from '@/lib/scoring/montecarlo';

function all(code: string): Answers {
  return Object.fromEntries(M.questions.map((q) => [q.code, code]));
}
function sequence(): Answers {
  return Object.fromEntries(M.questions.map((q, i) => [q.code, 'ABCDE'[i % 5]]));
}
function pack(seed: number, answers: Answers, profile: ProfileInput) {
  const scored = scoreAssessment(M, profile, answers);
  const range = simulateLikelyRange(scored, seed);
  return {
    score: scored.score,
    confidence: scored.confidence,
    high_share: scored.high_share,
    unresolved_share: scored.unresolved_share,
    readiness_label: scored.readiness_label,
    critical_gap: scored.critical_gap,
    domain_scores: scored.domains.map((d) => d.score),
    strengths: scored.strengths,
    gaps: scored.gaps,
    recommendations: scored.recommendations,
    range,
  };
}
const yes: ProfileInput = { ai_use: 'Yes', ot_iot_iomt_use: 'Yes', software_development: 'Yes' };
const mixedProfile: ProfileInput = { ai_use: 'Unsure', ot_iot_iomt_use: 'No', software_development: 'Unsure' };
const output = {
  allA: pack(12345, all('A'), yes),
  allE: pack(12345, all('E'), yes),
  mixed: pack(seedFromString('compare-id:1.1.0'), sequence(), mixedProfile),
};
console.log(JSON.stringify(output));
