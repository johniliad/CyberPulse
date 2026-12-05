<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/server/lib/config.php';
require_once dirname(__DIR__) . '/server/lib/service.php';

function test_ok(bool $condition, string $label): void
{
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$label}\n");
        exit(1);
    }
    echo "ok - {$label}\n";
}
function test_error(string $code, callable $operation, string $label): void
{
    try {
        $operation();
        test_ok(false, $label);
    } catch (CpApiException $e) {
        test_ok($e->errorCode === $code, $label);
    }
}

$state = dirname(__DIR__) . '/state/test-run-state.json';
foreach ([$state, $state . '.lock'] as $file) if (is_file($file)) unlink($file);
$config = cp_config();
$config['environment'] = 'development';
$config['app']['requireHttps'] = false;
$config['turnstile']['allowBypassInDevelopment'] = true;
$config['store']['driver'] = 'file';
$config['store']['filePath'] = $state;

$model = cp_model_input();
test_ok(count($model['questions']) === 25 && count($model['controls']) === 169 && count($model['inference_mappings']) === 221 && count($model['answer_options']) === 6, 'model dimensions');
$yes = ['ai_use' => 'Yes', 'ot_iot_iomt_use' => 'Yes', 'software_development' => 'Yes'];
$allA = []; $allE = [];
foreach ($model['questions'] as $question) { $allA[$question['code']] = 'A'; $allE[$question['code']] = 'E'; }
$scoreA = cp_score_assessment($model, $yes, $allA);
$scoreE = cp_score_assessment($model, $yes, $allE);
test_ok($scoreA['score'] === 0.0 && $scoreA['readiness_label'] === 'Critical Gap', 'all-A scoring boundary');
test_ok($scoreE['score'] === 100.0 && $scoreE['readiness_label'] === 'Advanced Readiness', 'all-E scoring boundary');
$rangeA = cp_simulate_likely_range($scoreA, 12345);
$rangeE = cp_simulate_likely_range($scoreE, 12345);
test_ok($rangeA['range_low'] === 0.0 && $rangeA['range_high'] > 0 && $rangeA['range_high'] < 15, 'all-A Monte Carlo boundary');
test_ok($rangeE['range_high'] === 100.0 && $rangeE['range_low'] < 100 && $rangeE['range_low'] > 85, 'all-E Monte Carlo boundary');

$mostlyUnknown = [];
foreach ($model['questions'] as $question) { $mostlyUnknown[$question['code']] = 'U'; }
$mostlyUnknown['Q01'] = 'C';
$unknownScored = cp_score_assessment($model, $yes, $mostlyUnknown);
$unknownRange = cp_simulate_likely_range($unknownScored, 12345);
test_ok($unknownScored['unresolved_share'] > 0.8 && $unknownScored['confidence'] === 'Low', 'insufficient-evidence confidence downgrade');
test_ok($unknownRange['range_low'] <= $unknownScored['score'] && $unknownScored['score'] <= $unknownRange['range_high'], 'insufficient-evidence Monte Carlo invariant');

$letters = ['A', 'B', 'C', 'D', 'E']; $tris = ['Yes', 'No', 'Unsure']; $rand = cp_mulberry32(2026);
for ($i = 0; $i < 20; $i++) {
    $answers = [];
    foreach ($model['questions'] as $question) $answers[$question['code']] = $letters[(int) floor($rand() * 5)];
    $applicability = ['ai_use' => $tris[(int) floor($rand() * 3)], 'ot_iot_iomt_use' => $tris[(int) floor($rand() * 3)], 'software_development' => $tris[(int) floor($rand() * 3)]];
    $scored = cp_score_assessment($model, $applicability, $answers);
    $cfg = CP_LIKELY_RANGE_CONFIG; $cfg['iterations'] = 250;
    $range = cp_simulate_likely_range($scored, $i + 1, $cfg);
    test_ok(0 <= $range['range_low'] && $range['range_low'] <= $scored['score'] && $scored['score'] <= $range['range_high'] && $range['range_high'] <= 100, "Monte Carlo invariant {$i}");
}

$session = cp_start_open_session($config, ['previousSessions' => [], 'turnstileToken' => 'dev-bypass']);
test_ok(preg_match('/^[0-9a-f]{64}$/', $session['session']) === 1, 'open session issuance');
$profile = ['name' => 'Test Organization', 'entity_type' => 'Unknown', 'ai_use' => 'Unsure', 'ot_iot_iomt_use' => 'No', 'software_development' => 'Unsure', 'cloud_dependency' => 'Medium'];
$unicodeProfile = $profile;
$unicodeProfile['name'] = str_repeat('α', 200);
test_ok(cp_valid_profile($unicodeProfile)['name'] === $unicodeProfile['name'], 'Unicode organization-name validation');
$unicodeProfile['name'] = str_repeat('α', 201);
test_error('BAD_INPUT', fn() => cp_valid_profile($unicodeProfile), 'Unicode organization-name overlength rejection');

$created = cp_create_assessment($config, ['session' => $session['session'], 'profile' => $profile]);
test_ok(preg_match('/^[0-9a-f-]{36}$/', $created['id']) === 1, 'assessment creation');
$profileUpdate = $profile; $profileUpdate['name'] = 'Updated Test Organization';
$updated = cp_update_profile($config, ['id' => $created['id'], 'token' => $session['session'], 'profile' => $profileUpdate]);
test_ok($updated['profile']['name'] === 'Updated Test Organization', 'pre-completion profile update');
test_error('INCOMPLETE', fn() => cp_calculate_assessment($config, ['id' => $created['id'], 'token' => $session['session']]), 'incomplete assessment rejection');

foreach (array_values($model['questions']) as $i => $question) {
    cp_save_answer($config, ['id' => $created['id'], 'token' => $session['session'], 'question' => $question['code'], 'option' => $letters[$i % 5]]);
}
cp_save_answer($config, ['id' => $created['id'], 'token' => $session['session'], 'question' => 'Q25', 'option' => 'U']);
$snapshot = cp_get_assessment($config, ['id' => $created['id'], 'token' => $session['session']]);
test_ok(count($snapshot['answers']) === 25 && $snapshot['answers']['Q25'] === 'U' && $snapshot['profile']['name'] === 'Updated Test Organization', 'answer autosave and profile retrieval');
$stateJson = (string) file_get_contents($state);
test_ok(!str_contains($stateJson, 'Updated Test Organization') && !str_contains($stateJson, '"option_code"'), 'sensitive state encryption at rest');
$result = cp_calculate_assessment($config, ['id' => $created['id'], 'token' => $session['session']]);
test_ok(is_float($result['score']) && $result['score'] >= 0 && $result['score'] <= 100 && count($result['domains']) === 24, 'server calculation and domain dimensions');
test_ok($result['range_low'] <= $result['score'] && $result['score'] <= $result['range_high'], 'persisted range invariant');
$loaded = cp_get_result($config, ['id' => $created['id'], 'token' => $session['session']]);
test_ok($loaded === $result, 'result persistence round-trip');
test_ok(cp_calculate_assessment($config, ['id' => $created['id'], 'token' => $session['session']]) === $result, 'idempotent repeated calculation');
test_ok(isset($loaded['controls']) && count($loaded['controls']) > 100, 'control-level result persistence');
test_error('ALREADY_COMPLETED', fn() => cp_save_answer($config, ['id' => $created['id'], 'token' => $session['session'], 'question' => 'Q01', 'option' => 'A']), 'completed assessment immutability');
test_error('ALREADY_COMPLETED', fn() => cp_update_profile($config, ['id' => $created['id'], 'token' => $session['session'], 'profile' => $profileUpdate]), 'post-completion profile immutability');

// Fresh start deletes token-owned assessment data before issuing the next session.
$oldSession = cp_start_open_session($config, ['previousSessions' => [], 'turnstileToken' => 'dev-bypass']);
$oldAssessment = cp_create_assessment($config, ['session' => $oldSession['session'], 'profile' => $profile]);
cp_start_open_session($config, ['previousSessions' => [$oldSession['session']], 'turnstileToken' => 'dev-bypass']);
test_error('NOT_FOUND', fn() => cp_get_assessment($config, ['id' => $oldAssessment['id'], 'token' => $oldSession['session']]), 'fresh-start data deletion');

// Explicit end-session deletes owned data immediately.
$endSession = cp_start_open_session($config, ['previousSessions' => [], 'turnstileToken' => 'dev-bypass']);
$endAssessment = cp_create_assessment($config, ['session' => $endSession['session'], 'profile' => $profile]);
cp_end_session($config, ['session' => $endSession['session']]);
test_error('NOT_FOUND', fn() => cp_get_assessment($config, ['id' => $endAssessment['id'], 'token' => $endSession['session']]), 'explicit end-session deletion');

// A deliberately low test limit throttles repeated open-session creation per client IP.
$config['access']['maxOpenSessionAttempts'] = 1;
test_error('RATE_LIMITED', fn() => cp_start_open_session($config, ['previousSessions' => [], 'turnstileToken' => 'dev-bypass']), 'open-session abuse throttling');
$config['access']['maxOpenSessionAttempts'] = 20;

// Expire the session in the file store; the next access must fail and purge the data.
$decoded = json_decode((string) file_get_contents($state), true);
foreach ($decoded['sessions'] as &$row) {
    if (($row['assessment_id'] ?? null) === $created['id']) $row['expires_at'] = time() - 1;
}
unset($row);
file_put_contents($state, json_encode($decoded));
test_error('ACCESS_EXPIRED', fn() => cp_get_assessment($config, ['id' => $created['id'], 'token' => $session['session']]), 'expired access rejection');
$decoded = json_decode((string) file_get_contents($state), true);
test_ok(!isset($decoded['assessments'][$created['id']]), 'expired assessment purge');

// Origin-secret validation is strict, constant-time and fail-closed when configured.
$originConfig = $config;
$originConfig['security']['originSecret'] = str_repeat('o', 64);
unset($_SERVER['HTTP_X_ORIGIN_SECRET']);
test_error('NOT_FOUND', fn() => CpHttp::requireOriginSecret($originConfig), 'origin-secret missing-header rejection');
$_SERVER['HTTP_X_ORIGIN_SECRET'] = str_repeat('x', 64);
test_error('NOT_FOUND', fn() => CpHttp::requireOriginSecret($originConfig), 'origin-secret wrong-header rejection');
$_SERVER['HTTP_X_ORIGIN_SECRET'] = str_repeat('o', 64);
CpHttp::requireOriginSecret($originConfig);
test_ok(true, 'origin-secret correct-header acceptance');
unset($_SERVER['HTTP_X_ORIGIN_SECRET']);


$postConfig = $config;
$postConfig['environment'] = 'production';
$postConfig['app']['allowedOrigins'] = ['https://cyberpulse.test'];
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['HTTP_X_CYBERPULSE_REQUEST'] = '1';
$_SERVER['HTTP_ORIGIN'] = 'https://evil.example';
test_error('FORBIDDEN', fn() => CpHttp::requirePost($postConfig), 'cross-origin custom-request rejection');
$_SERVER['HTTP_ORIGIN'] = 'https://cyberpulse.test';
$_SERVER['HTTP_SEC_FETCH_SITE'] = 'cross-site';
test_error('FORBIDDEN', fn() => CpHttp::requirePost($postConfig), 'cross-site fetch-metadata rejection');
$_SERVER['HTTP_SEC_FETCH_SITE'] = 'same-origin';
$_SERVER['CONTENT_TYPE'] = 'application/json';
CpHttp::requirePost($postConfig);
test_ok(true, 'same-origin fetch-metadata acceptance');
unset($_SERVER['HTTP_ORIGIN'], $_SERVER['HTTP_SEC_FETCH_SITE'], $_SERVER['CONTENT_TYPE']);
echo "All CyberPulse PHP tests passed.\n";
