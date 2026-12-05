<?php

declare(strict_types=1);

/**
 * Monte Carlo "Likely Range" engine: pure, seeded and deterministic.
 * Ported from the supplied TypeScript implementation. It never changes the
 * deterministic score and is not a statistical confidence interval.
 */

const CP_LIKELY_RANGE_CONFIG = [
    'iterations' => 5000,
    'question_sd' => 7.5,
    'unknown_question_sd' => 35.0,
    'mapping_sd' => ['high' => 3.0, 'medium' => 7.5, 'low' => 12.5],
    'applicability_sd' => 7.5,
    'p_low' => 0.1,
    'p_high' => 0.9,
];

function cp_u32(int $value): int
{
    return $value & 0xffffffff;
}

/** Low 32 bits of a 32×32 multiplication, matching JavaScript Math.imul bit-for-bit. */
function cp_imul32(int $a, int $b): int
{
    $a0 = $a & 0xffff;
    $a1 = ($a >> 16) & 0xffff;
    $b0 = $b & 0xffff;
    $b1 = ($b >> 16) & 0xffff;
    $low = $a0 * $b0;
    $middle = ($a1 * $b0 + $a0 * $b1) & 0xffff;
    return ($low + ($middle << 16)) & 0xffffffff;
}

/** Seeded PRNG (mulberry32), uniform in [0,1). Returns a closure. */
function cp_mulberry32(int $seed): callable
{
    $a = cp_u32($seed);
    return static function () use (&$a): float {
        $a = cp_u32($a + 0x6d2b79f5);
        $t = $a;
        $t = cp_imul32(cp_u32($t ^ ($t >> 15)), cp_u32($t | 1));
        $addend = cp_imul32(cp_u32($t ^ ($t >> 7)), cp_u32($t | 61));
        $t = cp_u32($t ^ cp_u32($t + $addend));
        return cp_u32($t ^ ($t >> 14)) / 4294967296;
    };
}

/** Standard normal via Box–Muller on the seeded PRNG. */
function cp_normal_sampler(callable $rand): callable
{
    $spare = null;
    return static function () use (&$spare, $rand): float {
        if ($spare !== null) {
            $value = $spare;
            $spare = null;
            return $value;
        }
        $u = 0.0;
        while ($u <= 2.220446049250313e-16) {
            $u = $rand();
        }
        $v = $rand();
        $r = sqrt(-2.0 * log($u));
        $spare = $r * sin(2.0 * M_PI * $v);
        return $r * cos(2.0 * M_PI * $v);
    };
}

/** Deterministic 32-bit seed from a string (FNV-1a). */
function cp_seed_from_string(string $value): int
{
    $h = 0x811c9dc5;
    $length = strlen($value);
    for ($i = 0; $i < $length; $i++) {
        $h = cp_u32($h ^ ord($value[$i]));
        $h = cp_imul32($h, 0x01000193);
    }
    return cp_u32($h);
}

/** Linear-interpolated percentile (R type 7 / Excel PERCENTILE.INC). */
function cp_percentile(array $values, float $p): float
{
    if ($values === []) {
        throw new InvalidArgumentException('percentile of empty set');
    }
    if ($p < 0 || $p > 1) {
        throw new InvalidArgumentException('p must be in [0,1]');
    }
    sort($values, SORT_NUMERIC);
    $h = (count($values) - 1) * $p;
    $lo = (int) floor($h);
    $hi = min($lo + 1, count($values) - 1);
    return (float) $values[$lo] + ($h - $lo) * (((float) $values[$hi]) - ((float) $values[$lo]));
}

function cp_mc_clamp(float $x): float
{
    return $x < 0 ? 0.0 : ($x > 100 ? 100.0 : $x);
}

/** Run the simulation for an already-scored assessment. Uses applicable controls only. */
function cp_simulate_likely_range(array $result, int $seed, array $cfg = CP_LIKELY_RANGE_CONFIG): array
{
    $iterations = (int) $cfg['iterations'];
    if ($iterations < 1) {
        throw new InvalidArgumentException('iterations must be a positive integer');
    }
    $controls = array_values(array_filter(
        $result['controls'],
        fn(array $c): bool => (bool) ($c['profile_applicable'] ?? $c['applicable']),
    ));
    if ($controls === []) {
        throw new InvalidArgumentException('no applicable controls');
    }

    $qIndex = [];
    $qMaturity = [];
    $qUnknown = [];
    foreach ($controls as $control) {
        foreach ($control['mappings'] as $mapping) {
            $q = (string) $mapping['question_code'];
            if (!array_key_exists($q, $qIndex)) {
                $qIndex[$q] = count($qMaturity);
                $unknown = (bool) ($mapping['unknown'] ?? false) || $mapping['maturity'] === null;
                $qMaturity[] = $unknown ? 50.0 : (float) $mapping['maturity'];
                $qUnknown[] = $unknown;
            }
        }
    }
    $qOrder = array_keys($qIndex);
    usort($qOrder, 'strcmp');

    $prepared = [];
    foreach ($controls as $control) {
        $maps = [];
        $wsum = 0.0;
        foreach ($control['mappings'] as $mapping) {
            $w = (float) $mapping['influence_weight'];
            $maps[] = [
                'q' => $qIndex[$mapping['question_code']],
                'w' => $w,
                'sd' => (float) $cfg['mapping_sd'][$mapping['effective_confidence']],
            ];
            $wsum += $w;
        }
        $prepared[] = [
            'weight' => (float) $control['weight'],
            'uncertain' => (bool) $control['applicability_uncertain'],
            'maps' => $maps,
            'wsum' => $wsum,
        ];
    }
    $totalW = 0.0;
    foreach ($prepared as $control) {
        $totalW += (float) $control['weight'];
    }

    $rand = cp_mulberry32($seed);
    $z = cp_normal_sampler($rand);
    $scores = [];
    for ($it = 0; $it < $iterations; $it++) {
        $sampledQ = array_fill(0, count($qMaturity), 0.0);
        foreach ($qOrder as $qCode) {
            $idx = $qIndex[$qCode];
            $questionSd = (bool) ($qUnknown[$idx] ?? false) ? (float) ($cfg['unknown_question_sd'] ?? 35.0) : (float) $cfg['question_sd'];
            $sampledQ[$idx] = cp_mc_clamp($qMaturity[$idx] + $questionSd * $z());
        }
        $num = 0.0;
        foreach ($prepared as $control) {
            $cn = 0.0;
            foreach ($control['maps'] as $mapping) {
                $cn += cp_mc_clamp($sampledQ[$mapping['q']] + ((float) $mapping['sd']) * $z()) * ((float) $mapping['w']);
            }
            $est = $cn / (float) $control['wsum'];
            if ($control['uncertain']) {
                $est = cp_mc_clamp($est + ((float) $cfg['applicability_sd']) * $z());
            }
            $num += $est * (float) $control['weight'];
        }
        $scores[] = cp_mc_clamp($num / $totalW);
    }

    $rawP10 = cp_percentile($scores, (float) $cfg['p_low']);
    $rawP90 = cp_percentile($scores, (float) $cfg['p_high']);
    return cp_enforce_likely_range((float) $result['score'], $rawP10, $rawP90, $iterations, $seed);
}

/** range_low=min(P10,score), range_high=max(P90,score), clamped to 0–100. */
function cp_enforce_likely_range(float $score, float $rawP10, float $rawP90, int $iterations, int $seed): array
{
    $s = cp_mc_clamp($score);
    $rangeLow = cp_mc_clamp(min($rawP10, $s));
    $rangeHigh = cp_mc_clamp(max($rawP90, $s));
    if (!(0 <= $rangeLow && $rangeLow <= $s && $s <= $rangeHigh && $rangeHigh <= 100)) {
        throw new RuntimeException('Likely Range invariant violated');
    }
    return [
        'range_low' => $rangeLow,
        'range_high' => $rangeHigh,
        'raw_p10' => $rawP10,
        'raw_p90' => $rawP90,
        'iterations' => $iterations,
        'seed' => $seed,
    ];
}
