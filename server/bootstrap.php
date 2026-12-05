<?php

declare(strict_types=1);

require_once __DIR__ . '/lib/config.php';
require_once __DIR__ . '/lib/service.php';

$cpConfig = cp_config();
try {
    cp_validate_config($cpConfig);
    CpHttp::requireOriginSecret($cpConfig);
} catch (CpApiException $e) {
    CpHttp::sendError($e->errorCode, $e->getMessage(), $e->status, $cpConfig);
    exit;
} catch (RuntimeException $e) {
    error_log('cyberpulse_config_error request=' . CpHttp::requestId() . ' message=' . str_replace(["\r", "\n"], ' ', $e->getMessage()));
    CpHttp::sendError('INTERNAL', 'The request could not be completed.', 500, $cpConfig);
    exit;
}
