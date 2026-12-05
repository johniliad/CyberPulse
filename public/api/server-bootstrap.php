<?php

declare(strict_types=1);

/**
 * Locates the private backend without requiring generated host-specific paths.
 * Supported layouts:
 *   - legacy sibling layout: <app>/public and <app>/server
 *   - cPanel private layout: ~/cyberpulse-private/server/bootstrap.php
 *   - private contents layout: ~/cyberpulse-private/bootstrap.php
 * CYBERPULSE_SERVER_PATH may point either at the server directory itself or at
 * the private directory containing a server/ subdirectory.
 */
function cp_home_directory_candidates(): array
{
    $homes = [];
    foreach ([getenv('HOME'), $_SERVER['HOME'] ?? null] as $home) {
        if (is_string($home) && $home !== '') {
            $homes[] = $home;
        }
    }
    if (function_exists('posix_geteuid') && function_exists('posix_getpwuid')) {
        $info = posix_getpwuid(posix_geteuid());
        if (is_array($info) && is_string($info['dir'] ?? null) && $info['dir'] !== '') {
            $homes[] = $info['dir'];
        }
    }
    $infer = static function (?string $path): ?string {
        if (!is_string($path) || $path === '') {
            return null;
        }
        $normalized = str_replace('\\', '/', $path);
        if (preg_match('#^/(home\d*)/([^/]+)#', $normalized, $match) === 1) {
            return '/' . $match[1] . '/' . $match[2];
        }
        return null;
    };
    foreach ([$_SERVER['DOCUMENT_ROOT'] ?? null, __DIR__] as $path) {
        $home = $infer(is_string($path) ? $path : null);
        if ($home !== null) {
            $homes[] = $home;
        }
    }
    return array_values(array_unique($homes));
}

function cp_server_bootstrap_candidates(): array
{
    $candidates = [];
    $configured = getenv('CYBERPULSE_SERVER_PATH');
    if (is_string($configured) && $configured !== '') {
        $base = rtrim($configured, '/');
        $candidates[] = $base . DIRECTORY_SEPARATOR . 'bootstrap.php';
        $candidates[] = $base . DIRECTORY_SEPARATOR . 'server' . DIRECTORY_SEPARATOR . 'bootstrap.php';
    }
    // Current source/legacy artifact layout: public/api/../../server/bootstrap.php.
    $candidates[] = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'server' . DIRECTORY_SEPARATOR . 'bootstrap.php';
    foreach (cp_home_directory_candidates() as $home) {
        $base = rtrim($home, '/') . DIRECTORY_SEPARATOR . 'cyberpulse-private';
        $candidates[] = $base . DIRECTORY_SEPARATOR . 'server' . DIRECTORY_SEPARATOR . 'bootstrap.php';
        $candidates[] = $base . DIRECTORY_SEPARATOR . 'app' . DIRECTORY_SEPARATOR . 'server' . DIRECTORY_SEPARATOR . 'bootstrap.php';
        $candidates[] = $base . DIRECTORY_SEPARATOR . 'bootstrap.php';
    }
    return array_values(array_unique($candidates));
}

$cpServerBootstrap = null;
foreach (cp_server_bootstrap_candidates() as $candidate) {
    if (is_file($candidate)) {
        $cpServerBootstrap = $candidate;
        break;
    }
}
if ($cpServerBootstrap === null) {
    error_log('cyberpulse_server_bootstrap_missing');
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['ok' => false, 'error' => ['code' => 'INTERNAL', 'message' => 'The request could not be completed.']], JSON_UNESCAPED_SLASHES);
    exit;
}
require_once $cpServerBootstrap;
