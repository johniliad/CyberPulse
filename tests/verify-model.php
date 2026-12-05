<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/server/lib/model.php';
require_once dirname(__DIR__) . '/server/lib/scoring.php';
require_once dirname(__DIR__) . '/server/lib/montecarlo.php';

$raw = cp_model_raw();
$frontendModel = dirname(__DIR__) . '/frontend/src/data/nis2-model-v1_1.json';
if (!is_file($frontendModel) || hash_file('sha256', $frontendModel) !== hash_file('sha256', dirname(__DIR__) . '/server/model/nis2-model-v1_1.json')) {
    fwrite(STDERR, "Frontend/server immutable model copies differ
");
    exit(1);
}
$model = cp_model_input();
if (count($raw['domains']) !== 24 || count($raw['questions']) !== 25 || count($raw['controls']) !== 169 || count($raw['inference_mappings']) !== 221) {
    fwrite(STDERR, "Model dimensions mismatch\n");
    exit(1);
}
$yes = ['ai_use' => 'Yes', 'ot_iot_iomt_use' => 'Yes', 'software_development' => 'Yes'];
$answers = [];
foreach ($model['questions'] as $question) {
    $answers[$question['code']] = 'C';
}
$scored = cp_score_assessment($model, $yes, $answers);
$range = cp_simulate_likely_range($scored, 12345);
if ($scored['score'] !== 50.0 || $range['iterations'] !== 5000 || !($range['range_low'] <= 50.0 && 50.0 <= $range['range_high'])) {
    fwrite(STDERR, "Model verification failed\n");
    exit(1);
}
echo "Model integrity and scoring verification OK (v{$model['version']})\n";
