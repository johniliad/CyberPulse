<?php

declare(strict_types=1);

require_once dirname(__DIR__, 2) . '/server/bootstrap.php';

cp_endpoint($cpConfig, function () use ($cpConfig): mixed {
    CpHttp::requirePost($cpConfig);
    return cp_calculate_assessment($cpConfig, CpHttp::readJson($cpConfig));
});
