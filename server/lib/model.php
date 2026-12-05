<?php

declare(strict_types=1);

require_once __DIR__ . '/errors.php';

const CP_MODEL_KEY = 'nis2_executive_rapid_v1_1';
const CP_MODEL_SHA256 = 'c993c3945ed34e09aa7605df1bd19a22d3087021fbcea452ac77c2846030704c';

/** Load the immutable bundled model and fail closed if it has drifted. */
function cp_model_raw(): array
{
    static $model = null;
    if ($model !== null) {
        return $model;
    }
    $path = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'model' . DIRECTORY_SEPARATOR . 'nis2-model-v1_1.json';
    if (!is_file($path)) {
        throw new CpApiException('MODEL_UNAVAILABLE', 'The assessment model is unavailable.', 503);
    }
    if (!hash_equals(CP_MODEL_SHA256, hash_file('sha256', $path))) {
        throw new CpApiException('MODEL_INTEGRITY', 'The assessment model failed integrity verification.', 503);
    }
    $json = file_get_contents($path);
    $decoded = is_string($json) ? json_decode($json, true) : null;
    if (!is_array($decoded)) {
        throw new CpApiException('MODEL_UNAVAILABLE', 'The assessment model could not be read.', 503);
    }
    cp_validate_model_file($decoded);
    $model = $decoded;
    return $model;
}

function cp_validate_model_file(array $m): void
{
    $meta = $m['assessment_model'] ?? [];
    $problems = [];
    if (($meta['model_key'] ?? '') !== CP_MODEL_KEY) {
        $problems[] = 'model_key';
    }
    if (($meta['version'] ?? '') !== '1.2.0') {
        $problems[] = 'version';
    }
    $expected = [
        'domains' => 24,
        'questions' => 25,
        'answer_options' => 6,
        'controls' => 169,
        'inference_mappings' => 221,
    ];
    foreach ($expected as $key => $count) {
        if (!isset($m[$key]) || !is_array($m[$key]) || count($m[$key]) !== $count) {
            $problems[] = $key;
        }
    }
    $controlCodes = [];
    foreach (($m['controls'] ?? []) as $control) {
        if (!is_array($control) || isset($controlCodes[$control['control_code'] ?? ''])) {
            $problems[] = 'duplicate_control';
            break;
        }
        $controlCodes[$control['control_code']] = true;
    }
    if ($problems !== []) {
        throw new CpApiException('MODEL_INTEGRITY', 'The assessment model failed integrity verification.', 503);
    }
}

/** Shape the immutable JSON into the input consumed by the pure scoring engine. */
function cp_model_input(): array
{
    $raw = cp_model_raw();
    return [
        'version' => $raw['assessment_model']['version'],
        'domains' => $raw['domains'],
        'questions' => $raw['questions'],
        'answer_options' => $raw['answer_options'],
        'controls' => $raw['controls'],
        'inference_mappings' => $raw['inference_mappings'],
        'scoring' => $raw['scoring'],
        'interpretation_catalog' => $raw['interpretation_catalog'],
    ];
}

function cp_questions_sorted(): array
{
    $questions = cp_model_raw()['questions'];
    usort($questions, fn(array $a, array $b): int => ((int) $a['display_order']) <=> ((int) $b['display_order']));
    return $questions;
}
