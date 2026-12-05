<?php
require __DIR__ . '/../../server/lib/model.php';
require __DIR__ . '/../../server/lib/scoring.php';
require __DIR__ . '/../../server/lib/montecarlo.php';
$m = cp_model_input();
function cp_test_all(array $m, string $code): array {
    $out = [];
    foreach ($m['questions'] as $q) $out[$q['code']] = $code;
    return $out;
}
function cp_test_seq(array $m): array {
    $letters = ['A','B','C','D','E'];
    $out = [];
    foreach (array_values($m['questions']) as $i => $q) $out[$q['code']] = $letters[$i % 5];
    return $out;
}
function cp_test_pack(array $m, int $seed, array $answers, array $profile): array {
    $scored = cp_score_assessment($m, $profile, $answers);
    $range = cp_simulate_likely_range($scored, $seed);
    return [
        'score' => $scored['score'],
        'confidence' => $scored['confidence'],
        'high_share' => $scored['high_share'],
        'unresolved_share' => $scored['unresolved_share'],
        'readiness_label' => $scored['readiness_label'],
        'critical_gap' => $scored['critical_gap'],
        'domain_scores' => array_map(fn($d) => $d['score'], $scored['domains']),
        'strengths' => $scored['strengths'],
        'gaps' => $scored['gaps'],
        'recommendations' => $scored['recommendations'],
        'range' => $range,
    ];
}
$yes = ['ai_use'=>'Yes','ot_iot_iomt_use'=>'Yes','software_development'=>'Yes'];
$mixedProfile = ['ai_use'=>'Unsure','ot_iot_iomt_use'=>'No','software_development'=>'Unsure'];
echo json_encode([
    'allA' => cp_test_pack($m, 12345, cp_test_all($m,'A'), $yes),
    'allE' => cp_test_pack($m, 12345, cp_test_all($m,'E'), $yes),
    'mixed' => cp_test_pack($m, cp_seed_from_string('compare-id:1.1.0'), cp_test_seq($m), $mixedProfile),
], JSON_UNESCAPED_SLASHES);
