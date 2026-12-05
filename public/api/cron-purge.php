<?php

declare(strict_types=1);

require_once dirname(__DIR__, 2) . '/server/bootstrap.php';

cp_endpoint($cpConfig, function () use ($cpConfig): array {
    $configured = (string) ($cpConfig['cron']['token'] ?? '');
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        throw new CpApiException('METHOD_NOT_ALLOWED', 'POST required.', 405);
    }
    $provided = (string) ($_SERVER['HTTP_X_CYBERPULSE_CRON'] ?? '');
    if ($configured === '' || !hash_equals($configured, $provided)) {
        throw new CpApiException('NOT_FOUND', 'Not found', 404);
    }
    return cp_purge_expired($cpConfig);
});
