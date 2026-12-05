<?php

declare(strict_types=1);

/**
 * Deterministic CyberPulse/NIS2 scoring engine: pure PHP, no I/O, no AI.
 * This is a faithful port of the v1.1 TypeScript engine in the supplied source.
 */

final class CpScoringException extends Exception
{
    /** @param string[] $details */
    public function __construct(public readonly string $scoringCode, public readonly array $details)
    {
        parent::__construct($scoringCode . ': ' . implode('; ', array_slice($details, 0, 5)));
    }
}

const CP_APPLICABILITY_FIELD = [
    'ai_use' => 'ai_use',
    'ot_iot_iomt_use' => 'ot_iot_iomt_use',
    'software_development' => 'software_development',
];

const CP_CONFIDENCE_DOWNGRADE = [
    'high' => 'medium',
    'medium' => 'low',
    'low' => 'low',
];

function cp_clamp100(float $value): float
{
    return min(100.0, max(0.0, $value));
}

function cp_validate_scoring_model(array $m): void
{
    $errs = [];
    $domainCodes = array_fill_keys(array_column($m['domains'], 'code'), true);
    $questionCodes = array_fill_keys(array_column($m['questions'], 'code'), true);
    $seen = [];
    foreach ($m['controls'] as $c) {
        $code = (string) $c['control_code'];
        if (isset($seen[$code])) {
            $errs[] = "duplicate control {$code}";
        }
        $seen[$code] = true;
        if (!isset($domainCodes[$c['domain_code']])) {
            $errs[] = "control {$code} has unknown domain {$c['domain_code']}";
        }
        if (!is_numeric($c['weight']) || (float) $c['weight'] <= 0) {
            $errs[] = "control {$code} has invalid weight";
        }
        if ($c['applicability'] !== 'all' && !isset(CP_APPLICABILITY_FIELD[$c['applicability']])) {
            $errs[] = "control {$code} has unknown applicability {$c['applicability']}";
        }
    }
    $mapped = [];
    foreach ($m['inference_mappings'] as $mp) {
        $control = (string) $mp['control_code'];
        $question = (string) $mp['question_code'];
        if (!isset($seen[$control])) {
            $errs[] = "mapping references missing control {$control}";
        }
        if (!isset($questionCodes[$question])) {
            $errs[] = "mapping references missing question {$question}";
        }
        if (!is_numeric($mp['influence_weight']) || (float) $mp['influence_weight'] <= 0 || (float) $mp['influence_weight'] > 1) {
            $errs[] = "mapping {$control}/{$question} has invalid influence weight";
        }
        if (!in_array($mp['confidence'], ['high', 'medium', 'low'], true)) {
            $errs[] = "mapping {$control}/{$question} has invalid confidence";
        }
        $mapped[$control] = true;
    }
    foreach ($m['controls'] as $c) {
        if (!isset($mapped[$c['control_code']])) {
            $errs[] = "control {$c['control_code']} has no mappings";
        }
    }
    $optionCodes = [];
    foreach ($m['answer_options'] as $o) {
        if (isset($optionCodes[$o['code']])) {
            $errs[] = "duplicate answer option {$o['code']}";
        }
        $optionCodes[$o['code']] = true;
        if ($o['maturity'] !== null && (!is_numeric($o['maturity']) || (float) $o['maturity'] < 0 || (float) $o['maturity'] > 100)) {
            $errs[] = "answer option {$o['code']} maturity out of range";
        }
    }
    if ($errs !== []) {
        throw new CpScoringException('INVALID_MODEL', $errs);
    }
}

function cp_validate_scoring_answers(array $m, array $answers): void
{
    $errs = [];
    $options = array_fill_keys(array_column($m['answer_options'], 'code'), true);
    $questions = array_fill_keys(array_column($m['questions'], 'code'), true);
    foreach ($m['questions'] as $q) {
        $code = (string) $q['code'];
        if (!array_key_exists($code, $answers)) {
            $errs[] = "missing answer for {$code}";
        } elseif (!isset($options[$answers[$code]])) {
            $errs[] = "invalid answer {$answers[$code]} for {$code}";
        }
    }
    foreach (array_keys($answers) as $code) {
        if (!isset($questions[$code])) {
            $errs[] = "answer for unknown question {$code}";
        }
    }
    if ($errs !== []) {
        throw new CpScoringException('INVALID_ANSWERS', $errs);
    }
}

function cp_readiness_band(array $m, float $score): string
{
    $bands = $m['scoring']['readiness_bands'];
    usort($bands, fn(array $a, array $b): int => ((float) $a['min']) <=> ((float) $b['min']));
    $label = (string) ($bands[0]['label'] ?? '');
    foreach ($bands as $band) {
        if ($score >= (float) $band['min']) {
            $label = (string) $band['label'];
        }
    }
    return $label;
}

function cp_classify_confidence(float $highShare, float $unresolvedShare): string
{
    if ($highShare > 0.8 && $unresolvedShare < 0.05) {
        return 'High';
    }
    if ($highShare >= 0.6 && $unresolvedShare < 0.15) {
        return 'Medium';
    }
    return 'Low';
}

/**
 * @param array $m       immutable model input
 * @param array $profile ai_use / ot_iot_iomt_use / software_development tri-state values
 * @param array $answers question code => answer option code
 */
function cp_score_assessment(array $m, array $profile, array $answers, ?float $criticalGapThreshold = null): array
{
    cp_validate_scoring_model($m);
    cp_validate_scoring_answers($m, $answers);

    $th = $m['scoring']['interpretation_thresholds'];
    $criticalThreshold = $criticalGapThreshold ?? (float) $th['critical_gap_domain_score_max_exclusive'];
    $maturity = [];
    foreach ($m['answer_options'] as $o) {
        $maturity[$o['code']] = $o['maturity'] === null ? null : (float) $o['maturity'];
    }
    $byControl = [];
    foreach ($m['inference_mappings'] as $mp) {
        $byControl[$mp['control_code']][] = $mp;
    }

    $highNum = 0.0;
    $confDen = 0.0;
    $unresolvedW = 0.0;
    $potentialW = 0.0;
    $totalW = 0.0;
    $overallNum = 0.0;
    $effects = [];
    $controls = [];

    foreach ($m['controls'] as $c) {
        $applicability = (string) $c['applicability'];
        $field = CP_APPLICABILITY_FIELD[$applicability] ?? null;
        $value = $field !== null ? (string) ($profile[$field] ?? 'Unsure') : 'Yes';
        $isApplicable = $value !== 'No';
        $uncertain = $value === 'Unsure';
        if ($field !== null) {
            if (!isset($effects[$field])) {
                $effects[$field] = [
                    'field' => $field,
                    'value' => $value,
                    'effect' => !$isApplicable ? 'not_applicable' : ($uncertain ? 'applicable_with_uncertainty' : 'applicable'),
                    'controls' => [],
                ];
            }
            $effects[$field]['controls'][] = (string) $c['control_code'];
        }

        $downgrade = $uncertain && $field === 'software_development';
        $mappings = [];
        foreach (($byControl[$c['control_code']] ?? []) as $mp) {
            $answerCode = (string) $answers[$mp['question_code']];
            $mappings[] = [
                'question_code' => (string) $mp['question_code'],
                'answer_code' => $answerCode,
                'maturity' => $maturity[$answerCode],
                'influence_weight' => (float) $mp['influence_weight'],
                'base_confidence' => (string) $mp['confidence'],
                'effective_confidence' => $downgrade ? CP_CONFIDENCE_DOWNGRADE[$mp['confidence']] : (string) $mp['confidence'],
                'unknown' => $maturity[$answerCode] === null,
            ];
        }

        $totalMappingWeight = 0.0;
        $unknownMappingWeight = 0.0;
        foreach ($mappings as $x) {
            $weight = (float) $x['influence_weight'];
            $totalMappingWeight += $weight;
            if ((bool) $x['unknown']) {
                $unknownMappingWeight += $weight;
            }
        }
        $unknownEvidenceRatio = $totalMappingWeight > 0 ? $unknownMappingWeight / $totalMappingWeight : 0.0;

        if (!$isApplicable) {
            $controls[] = [
                'control_code' => (string) $c['control_code'],
                'domain_code' => (string) $c['domain_code'],
                'weight' => (float) $c['weight'],
                'applicable' => false,
                'profile_applicable' => false,
                'applicability_uncertain' => false,
                'insufficient_evidence' => false,
                'unknown_evidence_ratio' => 0.0,
                'estimate' => null,
                'mappings' => $mappings,
            ];
            continue;
        }

        $den = 0.0;
        foreach ($mappings as $x) {
            if (!(bool) $x['unknown']) {
                $den += (float) $x['influence_weight'];
            }
        }
        $estimate = null;
        if ($den > 0) {
            $num = 0.0;
            foreach ($mappings as $x) {
                if (!(bool) $x['unknown']) {
                    $num += ((float) $x['maturity']) * ((float) $x['influence_weight']);
                }
            }
            $estimate = cp_clamp100($num / $den);
        }

        $weight = (float) $c['weight'];
        $potentialW += $weight;
        $controlUnresolved = 1.0 - (1.0 - ($uncertain ? 1.0 : 0.0)) * (1.0 - $unknownEvidenceRatio);
        $unresolvedW += $weight * $controlUnresolved;
        if ($estimate !== null) {
            $totalW += $weight;
            $overallNum += $estimate * $weight;
        }
        foreach ($mappings as $x) {
            $confDen += $weight * (float) $x['influence_weight'];
            if (!(bool) $x['unknown'] && $x['effective_confidence'] === 'high') {
                $highNum += $weight * (float) $x['influence_weight'];
            }
        }

        $controls[] = [
            'control_code' => (string) $c['control_code'],
            'domain_code' => (string) $c['domain_code'],
            'weight' => (float) $c['weight'],
            'applicable' => $estimate !== null,
            'profile_applicable' => true,
            'applicability_uncertain' => $uncertain,
            'insufficient_evidence' => $estimate === null,
            'unknown_evidence_ratio' => $unknownEvidenceRatio,
            'estimate' => $estimate,
            'mappings' => $mappings,
        ];
    }

    if ($totalW <= 0) {
        throw new CpScoringException('NO_APPLICABLE_CONTROLS', ['no applicable controls; score undefined']);
    }

    $score = cp_clamp100($overallNum / $totalW);
    $highShare = $confDen > 0 ? $highNum / $confDen : 0.0;
    $unresolvedShare = $potentialW > 0 ? min(1.0, $unresolvedW / $potentialW) : 0.0;
    $au = $m['scoring']['confidence']['applicability_uncertainty'];
    $critical = $m['interpretation_catalog']['critical_domains'];
    $copy = $m['interpretation_catalog']['domain_copy'] ?? [];
    $domains = [];

    foreach ($m['domains'] as $d) {
        $num = 0.0;
        $den = 0.0;
        foreach ($controls as $c) {
            if ($c['domain_code'] === $d['code'] && $c['applicable'] && $c['estimate'] !== null) {
                $num += ((float) $c['estimate']) * ((float) $c['weight']);
                $den += (float) $c['weight'];
            }
        }
        $domainScore = $den > 0 ? cp_clamp100($num / $den) : null;
        $isCritical = array_key_exists((string) $d['code'], $critical);
        $domains[] = [
            'domain_code' => (string) $d['code'],
            'name' => (string) $d['name'],
            'applicable' => $domainScore !== null,
            'score' => $domainScore,
            'applicable_weight' => $den,
            'is_strength' => $domainScore !== null && $domainScore >= (float) $th['strength_domain_score_min'],
            'is_gap' => $domainScore !== null && $domainScore < (float) $th['gap_domain_score_max_exclusive'],
            'needs_recommendation' => $domainScore !== null && $domainScore < (float) $th['recommendation_domain_score_max_exclusive'],
            'is_critical_domain' => $isCritical,
            'is_critical_gap' => $isCritical && $domainScore !== null && $domainScore < $criticalThreshold,
        ];
    }

    $order = [];
    foreach (array_values($m['domains']) as $i => $d) {
        $order[(string) $d['code']] = $i;
    }
    $makeItem = static function (array $d, string $kind) use ($copy): array {
        return [
            'domain_code' => (string) $d['domain_code'],
            'name' => (string) $d['name'],
            'score' => (float) $d['score'],
            'is_critical_domain' => (bool) $d['is_critical_domain'],
            'text' => (string) ($copy[$d['domain_code']][$kind] ?? $d['name']),
        ];
    };
    $asc = static function (array $a, array $b) use ($order): int {
        $scoreCmp = ((float) $a['score']) <=> ((float) $b['score']);
        if ($scoreCmp !== 0) {
            return $scoreCmp;
        }
        return ((int) $order[$a['domain_code']]) <=> ((int) $order[$b['domain_code']]);
    };

    $strengthDomains = array_values(array_filter($domains, fn(array $d): bool => (bool) $d['is_strength']));
    usort($strengthDomains, static function (array $a, array $b) use ($order): int {
        $scoreCmp = ((float) $b['score']) <=> ((float) $a['score']);
        if ($scoreCmp !== 0) {
            return $scoreCmp;
        }
        return ((int) $order[$a['domain_code']]) <=> ((int) $order[$b['domain_code']]);
    });
    $strengths = array_map(fn(array $d): array => $makeItem($d, 'strength'), $strengthDomains);

    $gapDomains = array_values(array_filter($domains, fn(array $d): bool => (bool) $d['is_gap']));
    usort($gapDomains, $asc);
    $gaps = array_map(fn(array $d): array => $makeItem($d, 'gap'), $gapDomains);

    $recs = array_values(array_filter($domains, fn(array $d): bool => (bool) $d['needs_recommendation']));
    $criticalRecs = array_values(array_filter($recs, fn(array $d): bool => (bool) $d['is_critical_domain']));
    $normalRecs = array_values(array_filter($recs, fn(array $d): bool => !(bool) $d['is_critical_domain']));
    usort($criticalRecs, $asc);
    usort($normalRecs, $asc);
    $recommendations = array_map(
        fn(array $d): array => $makeItem($d, 'recommendation'),
        array_merge($criticalRecs, $normalRecs),
    );

    $criticalGapDomains = array_values(array_filter($domains, fn(array $d): bool => (bool) $d['is_critical_gap']));
    usort($criticalGapDomains, $asc);
    $criticalGaps = array_map(fn(array $d): array => $makeItem($d, 'gap'), $criticalGapDomains);

    return [
        'model_version' => (string) $m['version'],
        'score' => $score,
        'readiness_label' => cp_readiness_band($m, $score),
        'confidence' => cp_classify_confidence($highShare, $unresolvedShare),
        'high_share' => $highShare,
        'unresolved_share' => $unresolvedShare,
        'applicability_signal' => $unresolvedShare >= (float) $au['substantial_threshold']
            ? 'substantial'
            : ($unresolvedShare >= (float) $au['meaningful_threshold'] ? 'meaningful' : 'resolved'),
        'critical_gap' => $criticalGaps !== [],
        'critical_gap_threshold' => $criticalThreshold,
        'critical_gaps' => $criticalGaps,
        'strengths' => $strengths,
        'gaps' => $gaps,
        'recommendations' => $recommendations,
        'domains' => $domains,
        'controls' => $controls,
        'explainability' => [
            'applicable_controls' => count(array_filter($controls, fn(array $c): bool => (bool) $c['applicable'])),
            'na_controls' => count(array_filter($controls, fn(array $c): bool => !(bool) $c['applicable'])),
            'uncertain_controls' => count(array_filter($controls, fn(array $c): bool => (bool) $c['applicability_uncertain'])),
            'insufficient_evidence_controls' => count(array_filter($controls, fn(array $c): bool => (bool) ($c['insufficient_evidence'] ?? false))),
            'total_applicable_weight' => $totalW,
            'profile_effects' => array_values($effects),
        ],
    ];
}
