<?php

declare(strict_types=1);

require_once __DIR__ . '/server-bootstrap.php';

cp_endpoint($cpConfig, function () use ($cpConfig): mixed {
    CpHttp::requirePost($cpConfig);
    return cp_save_answer($cpConfig, CpHttp::readJson($cpConfig));
});
