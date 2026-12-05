<?php

declare(strict_types=1);

require_once dirname(__DIR__, 2) . '/server/bootstrap.php';

cp_endpoint($cpConfig, function () use ($cpConfig): array {
    cp_model_raw();
    $configured = (string) ($cpConfig['cron']['token'] ?? '');
    $provided = (string) ($_SERVER['HTTP_X_CYBERPULSE_CRON'] ?? '');
    $detailed = $configured !== '' && hash_equals($configured, $provided);
    $response = [
        'status' => 'ok',
        'service' => 'cyberpulse-api',
        'time' => cp_iso(time()),
    ];
    if (!$detailed) {
        return $response;
    }

    $driver = (string) ($cpConfig['store']['driver'] ?? 'auto');
    if ($driver === 'auto') {
        $driver = (string) ($cpConfig['db']['dsn'] ?? '') !== '' ? 'mysql' : 'file';
    }
    cp_store($cpConfig)->findSession(str_repeat('0', 64));
    return array_merge($response, [
        'php_version' => PHP_VERSION,
        'storage' => $driver,
        'model_version' => cp_model_raw()['assessment_model']['version'],
        'model_verified' => true,
        'turnstile_transport' => function_exists('curl_init') ? 'curl' : 'php-stream',
        'last_purge_at' => cp_store($cpConfig)->lastPurgeAt() === null ? null : cp_iso((int) cp_store($cpConfig)->lastPurgeAt()),
        'purge_stale' => cp_store($cpConfig)->lastPurgeAt() === null || time() - (int) cp_store($cpConfig)->lastPurgeAt() > 180,
        'detailed' => true,
    ]);
});
