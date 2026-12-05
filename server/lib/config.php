<?php

declare(strict_types=1);

/**
 * CyberPulse configuration loader.
 *
 * Safe defaults are committed here. Deployment values must be supplied outside
 * the public document root, either in ~/cyberpulse-config/config.php or in a
 * file pointed to by CYBERPULSE_CONFIG. The override is merged recursively.
 */
function cp_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }

    // Layout root is the private/application directory containing the backend.
    // Normal layout: <root>/server/lib/config.php. Direct-copy layout:
    // <root>/lib/config.php. Both must resolve the same state/config locations.
    $serverDir = dirname(__DIR__);
    $root = basename($serverDir) === 'server' ? dirname($serverDir) : $serverDir;
    $defaults = [
        'environment' => 'production',
        'app' => [
            'name' => 'CyberPulse',
            'allowedOrigins' => [
                'https://cyberpulse.iliadis.net',
            ],
            'requireHttps' => true,
            'trustProxyHeaders' => false,
            'trustedProxies' => [],
            'maxRequestBytes' => 16384,
            'allowedContentType' => 'application/json',
            'requireCustomHeader' => 'x-cyberpulse-request',
            'requireCustomHeaderValue' => '1',
        ],
        'access' => [
            'durationSeconds' => 7200,
            'maxOpenSessionAttempts' => 20,
            'attemptWindowSeconds' => 3600,
        ],
        'rateLimits' => [
            // Conservative per-client-IP windows for bearer-token API operations.
            'sessionRead' => ['limit' => 120, 'windowSeconds' => 600],
            'sessionWrite' => ['limit' => 30, 'windowSeconds' => 600],
            'assessmentCreate' => ['limit' => 20, 'windowSeconds' => 3600],
            'assessmentRead' => ['limit' => 240, 'windowSeconds' => 600],
            'assessmentWrite' => ['limit' => 180, 'windowSeconds' => 600],
            'calculate' => ['limit' => 20, 'windowSeconds' => 600],
        ],
        'security' => [
            // Override in deployment. Raw IP addresses are never stored.
            'ipHashSalt' => 'change-this-deployment-salt',
            // Long random value injected into origin requests by Cloudflare. Never commit the real value.
            'originSecret' => '',
            // Long random key for application-layer encryption of assessment content at rest.
            'dataEncryptionKey' => '',
        ],
        'store' => [
            // auto uses MySQL when a DSN is configured, otherwise the atomic file store.
            'driver' => 'auto',
            'filePath' => $root . DIRECTORY_SEPARATOR . 'state' . DIRECTORY_SEPARATOR . 'cyberpulse-state.json',
        ],
        'db' => [
            'dsn' => '',
            'user' => '',
            'pass' => '',
        ],
        'turnstile' => [
            'siteKey' => '',
            'secretKey' => '',
            'verifyUrl' => 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
            'timeoutSeconds' => 5,
            // Never enable this outside local development. Production fails closed.
            'allowBypassInDevelopment' => false,
        ],
        'cron' => [
            'token' => '',
        ],
    ];

    $overrideFile = getenv('CYBERPULSE_CONFIG');
    if (!is_string($overrideFile) || $overrideFile === '') {
        $candidates = [
            dirname($root) . DIRECTORY_SEPARATOR . 'cyberpulse-config' . DIRECTORY_SEPARATOR . 'config.php',
            $root . DIRECTORY_SEPARATOR . 'config.local.php',
        ];
        foreach ($candidates as $candidate) {
            if (is_file($candidate)) {
                $overrideFile = $candidate;
                break;
            }
        }
    }

    if (is_string($overrideFile) && $overrideFile !== '' && is_file($overrideFile)) {
        $override = require $overrideFile;
        if (is_array($override)) {
            $defaults = array_replace_recursive($defaults, $override);
        }
    }

    $envMap = [
        'CP_APP_ENV' => ['environment'],
        'CP_DB_DSN' => ['db', 'dsn'],
        'CP_DB_USER' => ['db', 'user'],
        'CP_DB_PASS' => ['db', 'pass'],
        'CP_STORE_DRIVER' => ['store', 'driver'],
        'CP_STATE_PATH' => ['store', 'filePath'],
        'CP_TURNSTILE_SITE_KEY' => ['turnstile', 'siteKey'],
        'CP_TURNSTILE_SECRET_KEY' => ['turnstile', 'secretKey'],
        'CP_CRON_TOKEN' => ['cron', 'token'],
        'CP_IP_HASH_SALT' => ['security', 'ipHashSalt'],
        'CP_ORIGIN_SECRET' => ['security', 'originSecret'],
        'CP_DATA_ENCRYPTION_KEY' => ['security', 'dataEncryptionKey'],
    ];
    foreach ($envMap as $env => $path) {
        $value = getenv($env);
        if (!is_string($value) || $value === '') {
            continue;
        }
        if (count($path) === 1) {
            $defaults[$path[0]] = $value;
        } else {
            $defaults[$path[0]][$path[1]] = $value;
        }
    }

    $config = $defaults;
    return $config;
}

function cp_placeholder_secret(string $value): bool
{
    return $value === '' || str_starts_with($value, 'REPLACE_WITH') || str_starts_with($value, 'change-this-');
}

/** Fail closed for unsafe or undeployable production configuration. */
function cp_validate_config(array $config): void
{
    if (PHP_VERSION_ID < 80200) {
        throw new RuntimeException('CyberPulse requires PHP 8.2 or newer.');
    }
    if (($config['environment'] ?? 'production') !== 'production') {
        return;
    }
    $problems = [];
    $salt = (string) ($config['security']['ipHashSalt'] ?? '');
    if (cp_placeholder_secret($salt) || strlen($salt) < 32) {
        $problems[] = 'security.ipHashSalt';
    }
    if (strlen((string) ($config['cron']['token'] ?? '')) < 32 || cp_placeholder_secret((string) ($config['cron']['token'] ?? ''))) {
        $problems[] = 'cron.token';
    }
    if (cp_placeholder_secret((string) ($config['turnstile']['siteKey'] ?? '')) || cp_placeholder_secret((string) ($config['turnstile']['secretKey'] ?? ''))) {
        $problems[] = 'turnstile keys';
    }
    if (strlen((string) ($config['security']['originSecret'] ?? '')) < 32 || cp_placeholder_secret((string) ($config['security']['originSecret'] ?? ''))) {
        $problems[] = 'security.originSecret';
    }
    if (strlen((string) ($config['security']['dataEncryptionKey'] ?? '')) < 32 || cp_placeholder_secret((string) ($config['security']['dataEncryptionKey'] ?? ''))) {
        $problems[] = 'security.dataEncryptionKey';
    }
    if (($config['store']['driver'] ?? 'auto') === 'mysql' && (string) ($config['db']['dsn'] ?? '') === '') {
        $problems[] = 'db.dsn';
    }
    if ((bool) ($config['app']['trustProxyHeaders'] ?? false)) {
        $trusted = $config['app']['trustedProxies'] ?? [];
        if (!is_array($trusted) || $trusted === []) {
            $problems[] = 'app.trustedProxies when trustProxyHeaders is enabled';
        }
    }
    if (!function_exists('curl_init') && !filter_var(ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOLEAN)) {
        $problems[] = 'outbound HTTP transport (curl or allow_url_fopen)';
    }
    if (!in_array($config['store']['driver'] ?? 'auto', ['auto', 'mysql', 'file'], true)) {
        $problems[] = 'store.driver';
    }
    if ($problems !== []) {
        throw new RuntimeException('Unsafe or incomplete production configuration: ' . implode(', ', $problems));
    }
}
