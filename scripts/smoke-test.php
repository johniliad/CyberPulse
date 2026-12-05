<?php
// Post-deployment smoke test: php scripts/smoke-test.php https://cyberpulse.iliadis.net
$base = rtrim((string)($argv[1] ?? ''), '/');
if (!filter_var($base, FILTER_VALIDATE_URL)) { fwrite(STDERR, "Usage: php scripts/smoke-test.php https://host [CRON_TOKEN]\n"); exit(1); }
function fetch_url(string $url, string $method = 'GET', array $headers = []): array {
    $context = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $headers), 'ignore_errors' => true, 'timeout' => 10], 'ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
    $body = @file_get_contents($url, false, $context);
    return [$body === false ? '' : $body, $http_response_header ?? []];
}
function check(bool $condition, string $label): void { echo ($condition ? 'ok - ' : 'FAIL - '), $label, "\n"; if (!$condition) exit(1); }
[$health] = fetch_url($base . '/api/health.php');
$payload = json_decode($health, true);
$data = is_array($payload) && is_array($payload['data'] ?? null) ? $payload['data'] : [];
check(is_array($payload) && ($payload['ok'] ?? false) === true && ($data['status'] ?? '') === 'ok', 'minimal public health endpoint');
check(!isset($data['php_version']) && !isset($data['storage']), 'public health avoids detailed disclosure');
$cronToken = (string)($argv[2] ?? '');
if ($cronToken !== '') {
    [$detail] = fetch_url($base . '/api/health.php', 'GET', ['X-CyberPulse-Cron: ' . $cronToken]);
    $detailPayload = json_decode($detail, true);
    $detailData = is_array($detailPayload) && is_array($detailPayload['data'] ?? null) ? $detailPayload['data'] : [];
    check(($detailData['model_verified'] ?? false) === true && in_array($detailData['storage'] ?? '', ['mysql', 'file'], true), 'detailed health, storage and model integrity');
    check(array_key_exists('purge_stale', $detailData), 'purge freshness telemetry present');
}
[$home, $headers] = fetch_url($base . '/');
check(str_contains($home, 'CyberPulse'), 'landing page renders');
[$securityTxt] = fetch_url($base . '/.well-known/security.txt');
check(str_contains($securityTxt, 'Contact: mailto:john@iliadis.net'), 'security.txt responsible-disclosure contact');
$joined = strtolower(implode("\n", $headers));
check(str_contains($joined, 'content-security-policy:') && str_contains($joined, 'x-content-type-options:'), 'security headers present');
[$bad] = fetch_url($base . '/api/calculate.php');
$json = json_decode($bad, true);
check(is_array($json) && ($json['ok'] ?? true) === false && isset($json['error']['code']), 'wrong-method API failure remains JSON');
echo "Smoke test passed.\n";
