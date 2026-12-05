<?php

declare(strict_types=1);

return [
    'environment' => 'development',
    'app' => ['requireHttps' => false],
    'store' => [
        'driver' => 'file',
        'filePath' => dirname(__DIR__) . '/state/cyberpulse-state.json',
    ],
    'turnstile' => [
        'allowBypassInDevelopment' => true,
    ],
    'cron' => ['token' => 'dev-cron-token'],
];
