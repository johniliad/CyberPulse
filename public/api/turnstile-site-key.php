<?php

declare(strict_types=1);

require_once dirname(__DIR__, 2) . '/server/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    cp_endpoint($cpConfig, fn(): mixed => throw new CpApiException('METHOD_NOT_ALLOWED', 'GET required.', 405));
    return;
}
cp_endpoint($cpConfig, fn(): array => cp_turnstile_config($cpConfig));
