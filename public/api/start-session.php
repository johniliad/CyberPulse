<?php

declare(strict_types=1);

require_once __DIR__ . '/server-bootstrap.php';

cp_endpoint($cpConfig, function () use ($cpConfig): mixed {
    CpHttp::requirePost($cpConfig);
    return cp_start_open_session($cpConfig, CpHttp::readJson($cpConfig));
});
