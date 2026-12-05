<?php

declare(strict_types=1);

require_once __DIR__ . '/errors.php';
require_once __DIR__ . '/crypto.php';
require_once __DIR__ . '/http.php';
require_once __DIR__ . '/model.php';
require_once __DIR__ . '/montecarlo.php';
require_once __DIR__ . '/scoring.php';
require_once __DIR__ . '/store.php';
require_once __DIR__ . '/util.php';

function cp_require_object(array $input, array $allowedKeys): void
{
    foreach (array_keys($input) as $key) {
        if (!in_array($key, $allowedKeys, true)) {
            throw new CpApiException('BAD_INPUT', 'Unexpected request field.', 400);
        }
    }
}

function cp_text_length(string $value): int
{
    $count = preg_match_all('/./us', $value);
    return $count === false ? strlen($value) : $count;
}

function cp_attempt_retention(array $config): int
{
    return max(300, (int) ($config['access']['attemptWindowSeconds'] ?? 3600));
}

function cp_rate_limit(array $config, CpStoreInterface $store, string $action): void
{
    $rate = $config['rateLimits'][$action] ?? null;
    if (!is_array($rate)) {
        return;
    }
    $limit = max(1, (int) ($rate['limit'] ?? 1));
    $window = max(60, (int) ($rate['windowSeconds'] ?? 600));
    $now = time();
    $key = CpHttp::clientIpHash($config);
    if ($store->countRateEvents($key, $action, $now - $window) >= $limit) {
        throw new CpApiException('RATE_LIMITED', 'Too many requests. Try again later.', 429);
    }
    $store->recordRateEvent($key, $action, $now);
}

function cp_valid_session_token(mixed $value): string
{
    if (!is_string($value) || !preg_match('/^[0-9a-f]{64}$/', $value)) {
        throw new CpApiException('BAD_INPUT', 'Invalid session token.', 400);
    }
    return $value;
}

function cp_valid_assessment_id(mixed $value): string
{
    if (!is_string($value) || !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i', $value)) {
        throw new CpApiException('BAD_INPUT', 'Invalid assessment id.', 400);
    }
    return strtolower($value);
}

function cp_valid_access_input(array $input): array
{
    cp_require_object($input, ['id', 'token']);
    return [
        'id' => cp_valid_assessment_id($input['id'] ?? null),
        'token' => cp_valid_session_token($input['token'] ?? null),
    ];
}

function cp_valid_profile(mixed $input): array
{
    if (!is_array($input)) {
        throw new CpApiException('BAD_INPUT', 'Invalid organization profile.', 400);
    }
    cp_require_object($input, ['name', 'entity_type', 'ai_use', 'ot_iot_iomt_use', 'software_development', 'cloud_dependency']);
    $name = is_string($input['name'] ?? null) ? trim((string) $input['name']) : '';
    if ($name === '' || cp_text_length($name) > 200) {
        throw new CpApiException('BAD_INPUT', 'Organization name is required.', 400);
    }
    $tri = ['Yes', 'No', 'Unsure'];
    $entity = $input['entity_type'] ?? null;
    if (!in_array($entity, ['Essential', 'Important', 'Unknown'], true)) {
        throw new CpApiException('BAD_INPUT', 'Invalid entity type.', 400);
    }
    foreach (['ai_use', 'ot_iot_iomt_use', 'software_development'] as $field) {
        if (!in_array($input[$field] ?? null, $tri, true)) {
            throw new CpApiException('BAD_INPUT', 'Invalid applicability answer.', 400);
        }
    }
    if (!in_array($input['cloud_dependency'] ?? null, ['Low', 'Medium', 'High'], true)) {
        throw new CpApiException('BAD_INPUT', 'Invalid cloud dependency.', 400);
    }
    return [
        'name' => $name,
        'entity_type' => $entity,
        'ai_use' => $input['ai_use'],
        'ot_iot_iomt_use' => $input['ot_iot_iomt_use'],
        'software_development' => $input['software_development'],
        'cloud_dependency' => $input['cloud_dependency'],
    ];
}

function cp_access_expiry(array $config, int $now): int
{
    return $now + max(60, (int) ($config['access']['durationSeconds'] ?? 7200));
}

function cp_turnstile_config(array $config): array
{
    $development = ($config['environment'] ?? 'production') !== 'production';
    return [
        'siteKey' => (string) ($config['turnstile']['siteKey'] ?? ''),
        'bypass' => $development && (bool) ($config['turnstile']['allowBypassInDevelopment'] ?? false),
    ];
}

function cp_verify_turnstile(array $config, string $token): array
{
    $development = ($config['environment'] ?? 'production') !== 'production';
    if ($development && (bool) ($config['turnstile']['allowBypassInDevelopment'] ?? false) && $token === 'dev-bypass') {
        return ['success' => true, 'errorCodes' => []];
    }
    $secret = (string) ($config['turnstile']['secretKey'] ?? '');
    if ($secret === '') {
        return ['success' => false, 'errorCodes' => []];
    }
    $fields = [
        'secret' => $secret,
        'response' => $token,
    ];
    $remoteIp = CpHttp::clientIp($config);
    if (filter_var($remoteIp, FILTER_VALIDATE_IP)) {
        $fields['remoteip'] = $remoteIp;
    }
    $post = http_build_query($fields, '', '&');
    $url = (string) ($config['turnstile']['verifyUrl'] ?? '');
    $timeout = max(1, (int) ($config['turnstile']['timeoutSeconds'] ?? 5));
    $response = false;

    if (function_exists('curl_init')) {
        $curl = curl_init($url);
        if ($curl !== false) {
            curl_setopt_array($curl, [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => $post,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => min(3, $timeout),
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
                CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded'],
            ]);
            $result = curl_exec($curl);
            if (is_string($result)) {
                $response = $result;
            }
            curl_close($curl);
        }
    } else {
        $context = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: application/x-www-form-urlencoded

",
                'content' => $post,
                'timeout' => $timeout,
                'ignore_errors' => true,
            ],
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
            ],
        ]);
        $response = @file_get_contents($url, false, $context);
    }

    if (!is_string($response) || $response === '') {
        return ['success' => false, 'errorCodes' => []];
    }
    $decoded = json_decode($response, true);
    $errorCodes = [];
    if (is_array($decoded) && is_array($decoded['error-codes'] ?? null)) {
        $errorCodes = array_values(array_filter($decoded['error-codes'], 'is_string'));
    }
    return ['success' => is_array($decoded) && ($decoded['success'] ?? false) === true, 'errorCodes' => $errorCodes];
}

function cp_start_open_session(array $config, array $input): array
{
    cp_require_object($input, ['previousSessions', 'turnstileToken']);
    $token = $input['turnstileToken'] ?? null;
    if (!is_string($token) || strlen($token) < 1 || strlen($token) > 4096) {
        throw new CpApiException('VERIFICATION_FAILED', 'Human verification failed. Please try again.', 403);
    }
    $previous = $input['previousSessions'] ?? null;
    if (!is_array($previous) || count($previous) > 100) {
        throw new CpApiException('BAD_INPUT', 'Invalid previous session list.', 400);
    }
    $previous = array_values(array_unique(array_map('cp_valid_session_token', $previous)));
    $now = time();
    $store = cp_store($config);
    $ipHash = CpHttp::clientIpHash($config);
    $since = $now - cp_attempt_retention($config);
    if ($store->countOpenSessionAttempts($ipHash, $since) >= (int) ($config['access']['maxOpenSessionAttempts'] ?? 20)) {
        throw new CpApiException('RATE_LIMITED', 'Too many verification attempts. Try again later.', 429);
    }
    $store->recordOpenSessionAttempt($ipHash, $now);
    $verification = cp_verify_turnstile($config, $token);
    if (!($verification['success'] ?? false)) {
        $expired = in_array('timeout-or-duplicate', is_array($verification['errorCodes'] ?? null) ? $verification['errorCodes'] : [], true);
        throw new CpApiException(
            $expired ? 'VERIFICATION_EXPIRED' : 'VERIFICATION_FAILED',
            $expired ? 'Human verification expired. Please try again.' : 'Human verification failed. Please try again.',
            403,
        );
    }

    foreach ($previous as $oldToken) {
        $store->deleteSession(cp_sha256($oldToken));
    }
    $store->purgeExpired($now, cp_attempt_retention($config));
    $session = cp_random_hex();
    $expires = cp_access_expiry($config, $now);
    $store->createOpenSession(cp_sha256($session), $now, $expires);
    return ['session' => $session, 'expires_at' => cp_iso($expires)];
}

function cp_end_session(array $config, array $input): array
{
    cp_require_object($input, ['session']);
    $sessionToken = cp_valid_session_token($input['session'] ?? null);
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'sessionWrite');
    $store->deleteSession(cp_sha256($sessionToken));
    return ['ok' => true];
}

function cp_get_session(array $config, array $input): array
{
    cp_require_object($input, ['session']);
    $sessionToken = cp_valid_session_token($input['session'] ?? null);
    $now = time();
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'sessionRead');
    $session = $store->findSession(cp_sha256($sessionToken));
    if ($session === null) {
        throw new CpApiException('NOT_FOUND', 'Session not found', 404);
    }
    if ((int) $session['expires_at'] <= $now) {
        $store->purgeExpired($now, cp_attempt_retention($config));
        throw new CpApiException('ACCESS_EXPIRED', 'Access has expired', 410);
    }
    $status = null;
    if (is_string($session['assessment_id'])) {
        $assessment = $store->findAssessment($session['assessment_id']);
        $status = $assessment['status'] ?? null;
    }
    return [
        'expires_at' => cp_iso((int) $session['expires_at']),
        'assessment_id' => $session['assessment_id'],
        'status' => $status,
    ];
}

function cp_create_assessment(array $config, array $input): array
{
    cp_require_object($input, ['session', 'profile']);
    $sessionToken = cp_valid_session_token($input['session'] ?? null);
    $profile = cp_valid_profile($input['profile'] ?? null);
    cp_model_raw();
    $now = time();
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'assessmentCreate');
    $id = $store->createAssessmentForSession(cp_sha256($sessionToken), $profile, CP_MODEL_KEY, cp_model_raw()['assessment_model']['version'], $now);
    return ['id' => $id];
}

function cp_authorize(array $config, string $id, string $token): array
{
    $now = time();
    $store = cp_store($config);
    $assessment = $store->findAssessment($id);
    if ($assessment === null || !cp_safe_equal((string) $assessment['access_token_hash'], cp_sha256($token))) {
        throw new CpApiException('NOT_FOUND', 'Assessment not found', 404);
    }
    $session = $store->findSession(cp_sha256($token));
    if ($session !== null && (int) $session['expires_at'] <= $now) {
        $store->purgeExpired($now, cp_attempt_retention($config));
        throw new CpApiException('ACCESS_EXPIRED', 'Access has expired', 410);
    }
    if ($session === null || $session['assessment_id'] !== $id) {
        throw new CpApiException('ACCESS_EXPIRED', 'Access has expired', 410);
    }
    return $assessment;
}

function cp_profile_public(?array $profile): ?array
{
    if ($profile === null) {
        return null;
    }
    return [
        'name' => $profile['name'],
        'entity_type' => $profile['entity_type'],
        'ai_use' => $profile['ai_use'],
        'ot_iot_iomt_use' => $profile['ot_iot_iomt_use'],
        'software_development' => $profile['software_development'],
        'cloud_dependency' => $profile['cloud_dependency'],
    ];
}

function cp_get_assessment(array $config, array $input): array
{
    $access = cp_valid_access_input($input);
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'assessmentRead');
    $assessment = cp_authorize($config, $access['id'], $access['token']);
    return [
        'id' => $assessment['id'],
        'status' => $assessment['status'],
        'profile' => cp_profile_public($store->findProfile((string) $assessment['organization_id'])),
        'answers' => $store->getAnswers($access['id']),
    ];
}

function cp_update_profile(array $config, array $input): array
{
    cp_require_object($input, ['id', 'token', 'profile']);
    $access = cp_valid_access_input(['id' => $input['id'] ?? null, 'token' => $input['token'] ?? null]);
    $profile = cp_valid_profile($input['profile'] ?? null);
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'assessmentWrite');
    $assessment = cp_authorize($config, $access['id'], $access['token']);
    if ($assessment['status'] === 'completed') {
        throw new CpApiException('ALREADY_COMPLETED', 'This assessment is already complete.', 409);
    }
    $store->updateProfile((string) $assessment['organization_id'], $profile, time());
    return ['profile' => $profile];
}


function cp_save_answer(array $config, array $input): array
{
    cp_require_object($input, ['id', 'token', 'question', 'option']);
    $access = cp_valid_access_input(['id' => $input['id'] ?? null, 'token' => $input['token'] ?? null]);
    $question = $input['question'] ?? null;
    $option = $input['option'] ?? null;
    if (!is_string($question) || !preg_match('/^Q\d{2}$/', $question) || !is_string($option) || !preg_match('/^[A-Z]$/', $option)) {
        throw new CpApiException('BAD_INPUT', 'Invalid answer', 400);
    }
    $model = cp_model_input();
    $validQuestions = array_fill_keys(array_column($model['questions'], 'code'), true);
    $validOptions = array_fill_keys(array_column($model['answer_options'], 'code'), true);
    if (!isset($validQuestions[$question], $validOptions[$option])) {
        throw new CpApiException('BAD_INPUT', 'Invalid answer', 400);
    }
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'assessmentWrite');
    $assessment = cp_authorize($config, $access['id'], $access['token']);
    if ($assessment['status'] === 'completed') {
        throw new CpApiException('ALREADY_COMPLETED', 'This assessment is already complete.', 409);
    }
    $store->saveAnswer($access['id'], $question, $option, time());
    return ['ok' => true];
}

function cp_rounded_items(array $items): array
{
    return array_map(static function (array $item): array {
        $item['score'] = cp_r2((float) $item['score']);
        return $item;
    }, $items);
}

function cp_result_for_store(string $assessmentId, array $scored, array $range, int $now): array
{
    return [
        'assessment_id' => $assessmentId,
        'model_version' => $scored['model_version'],
        'score' => cp_r2((float) $scored['score']),
        'range_low' => cp_r2((float) $range['range_low']),
        'range_high' => cp_r2((float) $range['range_high']),
        'raw_p10' => cp_r2((float) $range['raw_p10']),
        'raw_p90' => cp_r2((float) $range['raw_p90']),
        'iterations' => (int) $range['iterations'],
        'seed' => (int) $range['seed'],
        'confidence' => $scored['confidence'],
        'high_share' => round((float) $scored['high_share'], 5),
        'unresolved_share' => round((float) $scored['unresolved_share'], 5),
        'readiness_label' => $scored['readiness_label'],
        'critical_gap' => (bool) $scored['critical_gap'],
        'critical_gap_summary' => $scored['critical_gaps'] !== []
            ? implode('; ', array_map(fn(array $g): string => (string) $g['name'], $scored['critical_gaps']))
            : null,
        'strengths' => cp_rounded_items($scored['strengths']),
        'gaps' => cp_rounded_items($scored['gaps']),
        'recommendations' => cp_rounded_items($scored['recommendations']),
        'calculated_at' => $now,
    ];
}

function cp_domain_rows_for_store(array $scored): array
{
    $rows = [];
    foreach (array_values($scored['domains']) as $i => $d) {
        $rows[] = [
            'code' => (string) $d['domain_code'],
            'name' => (string) $d['name'],
            'order' => $i + 1,
            'score' => $d['score'] === null ? null : cp_r2((float) $d['score']),
            'applicable' => (bool) $d['applicable'],
            'is_strength' => (bool) $d['is_strength'],
            'is_gap' => (bool) $d['is_gap'],
            'needs_recommendation' => (bool) $d['needs_recommendation'],
            'is_critical_gap' => (bool) $d['is_critical_gap'],
        ];
    }
    return $rows;
}

function cp_control_rows_for_store(array $scored): array
{
    return array_map(static function (array $c): array {
        return [
            'control_code' => (string) $c['control_code'],
            'applicable' => (bool) $c['applicable'],
            'applicability_uncertain' => (bool) $c['applicability_uncertain'],
            'insufficient_evidence' => (bool) ($c['insufficient_evidence'] ?? false),
            'unknown_evidence_ratio' => round((float) ($c['unknown_evidence_ratio'] ?? 0), 5),
            'estimate' => $c['estimate'] === null ? null : cp_r2((float) $c['estimate']),
        ];
    }, $scored['controls']);
}

function cp_present_result(?array $row): ?array
{
    if ($row === null) {
        return null;
    }
    $domainMeta = [];
    foreach (cp_model_raw()['domains'] as $i => $domain) {
        $domainMeta[(string) $domain['code']] = ['name' => $domain['name'], 'order' => $i + 1];
    }
    $domains = [];
    foreach (($row['domains'] ?? []) as $domain) {
        $code = (string) ($domain['code'] ?? $domain['domain_code'] ?? '');
        if ($code === '' || !isset($domainMeta[$code])) {
            continue;
        }
        $domains[] = [
            'code' => $code,
            'name' => $domainMeta[$code]['name'],
            'order' => $domainMeta[$code]['order'],
            'score' => $domain['score'] === null ? null : (float) $domain['score'],
            'applicable' => (bool) $domain['applicable'],
            'is_strength' => (bool) $domain['is_strength'],
            'is_gap' => (bool) $domain['is_gap'],
            'needs_recommendation' => (bool) $domain['needs_recommendation'],
            'is_critical_gap' => (bool) $domain['is_critical_gap'],
        ];
    }
    usort($domains, fn(array $a, array $b): int => $a['order'] <=> $b['order']);
    $row['domains'] = $domains;
    foreach (['score', 'range_low', 'range_high', 'raw_p10', 'raw_p90', 'high_share', 'unresolved_share'] as $key) {
        $row[$key] = (float) $row[$key];
    }
    foreach (['strengths', 'gaps', 'recommendations'] as $key) {
        $row[$key] = is_array($row[$key] ?? null) ? $row[$key] : [];
    }
    $row['controls'] = is_array($row['controls'] ?? null) ? $row['controls'] : [];
    $row['critical_gap'] = (bool) $row['critical_gap'];
    $row['calculated_at'] = cp_iso((int) $row['calculated_at']);
    return $row;
}

function cp_calculate_assessment(array $config, array $input): array
{
    $access = cp_valid_access_input($input);
    $storeForRate = cp_store($config);
    cp_rate_limit($config, $storeForRate, 'calculate');
    $assessment = cp_authorize($config, $access['id'], $access['token']);
    $store = cp_store($config);
    if (($assessment['status'] ?? null) === 'completed') {
        $existing = cp_present_result($store->loadResult($access['id']));
        if ($existing !== null) {
            return $existing;
        }
    }
    $profile = $store->findProfile((string) $assessment['organization_id']);
    if ($profile === null) {
        throw new CpApiException('NOT_FOUND', 'Assessment not found', 404);
    }
    $model = cp_model_input();
    $answers = $store->getAnswers($access['id']);
    $missing = [];
    foreach ($model['questions'] as $question) {
        if (!isset($answers[$question['code']])) {
            $missing[] = $question['code'];
        }
    }
    if ($missing !== []) {
        throw new CpApiException('INCOMPLETE', 'Assessment incomplete: ' . count($missing) . ' unanswered question(s)', 409);
    }

    try {
        $scored = cp_score_assessment($model, $profile, $answers);
    } catch (CpScoringException $e) {
        throw new CpApiException('SCORING_FAILED', 'Scoring failed: ' . $e->scoringCode, 500);
    }
    $seed = cp_seed_from_string($access['id'] . ':' . $model['version']);
    $range = cp_simulate_likely_range($scored, $seed);
    $now = time();
    $result = cp_result_for_store($access['id'], $scored, $range, $now);
    $domains = cp_domain_rows_for_store($scored);
    $controls = cp_control_rows_for_store($scored);
    $persisted = $store->persistResult($access['id'], $result, $domains, $controls, $now);
    $stored = cp_present_result($store->loadResult($access['id']));
    if ($stored === null) {
        if ($persisted) {
            throw new CpApiException('INTERNAL', 'The scoring result could not be persisted.', 500);
        }
        throw new CpApiException('SCORING_FAILED', 'The scoring result could not be confirmed after persistence.', 500);
    }
    return $stored;
}

function cp_get_result(array $config, array $input): ?array
{
    $access = cp_valid_access_input($input);
    $store = cp_store($config);
    cp_rate_limit($config, $store, 'assessmentRead');
    cp_authorize($config, $access['id'], $access['token']);
    return cp_present_result($store->loadResult($access['id']));
}

function cp_purge_expired(array $config): array
{
    cp_store($config)->purgeExpired(time(), cp_attempt_retention($config));
    return ['purged' => true, 'at' => cp_iso(time())];
}
