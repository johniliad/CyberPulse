<?php

declare(strict_types=1);

/**
 * Deployment template. Copy OUTSIDE the public document root as
 * ~/cyberpulse-config/config.php (or point CYBERPULSE_CONFIG at it), then edit.
 * Never commit real credentials.
 */
return [
    'environment' => 'production',
    'app' => [
        'trustProxyHeaders' => true, // enable only when Apache sits behind Cloudflare/another controlled proxy
        // Current Cloudflare proxy ranges; verify against https://www.cloudflare.com/ips/ periodically.
        'trustedProxies' => [
            '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
            '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
            '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
            '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
            '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32',
            '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
        ],
    ],
    'security' => [
        'ipHashSalt' => 'REPLACE_WITH_A_LONG_RANDOM_VALUE',
        // Must exactly match the static X-Origin-Secret value added by the Cloudflare request-header rule.
        'originSecret' => 'REPLACE_WITH_ANOTHER_LONG_RANDOM_VALUE',
        // Encrypts organization profiles, answers and results before they are stored.
        // Losing or rotating this key makes existing unexpired assessment data unreadable.
        'dataEncryptionKey' => 'REPLACE_WITH_A_LONG_RANDOM_ENCRYPTION_KEY',
    ],
    'store' => [
        // Use MySQL in production when available. If no DSN is configured the
        // atomic file store outside the document root is used instead.
        'driver' => 'auto',
        'filePath' => '/home/USER/cyberpulse-private/state/cyberpulse-state.json',
    ],
    'db' => [
        'dsn' => 'mysql:host=localhost;dbname=iliadis_cyberpulse;charset=utf8mb4',
        'user' => 'iliadis_cyberpulse',
        'pass' => 'REPLACE_ME',
    ],
    'turnstile' => [
        'siteKey' => 'REPLACE_WITH_CLOUDFLARE_TURNSTILE_SITE_KEY',
        'secretKey' => 'REPLACE_WITH_CLOUDFLARE_TURNSTILE_SECRET_KEY',
    ],
    'cron' => [
        'token' => 'REPLACE_WITH_A_LONG_RANDOM_CRON_TOKEN',
    ],
];
