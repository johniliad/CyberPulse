<?php

declare(strict_types=1);

/**
 * Static-file gate for shell-less cPanel hosting.
 *
 * Apache cannot compare the Cloudflare origin-secret header with a value stored
 * outside the document root. Non-API requests are therefore rewritten here;
 * bootstrap.php performs the secret check before any file is served.
 */
require_once __DIR__ . '/api/server-bootstrap.php';

function cp_gate_not_found(array $config, bool $headOnly): void
{
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-cache');
    header('Cross-Origin-Resource-Policy: same-origin');
    $file = __DIR__ . '/404.html';
    if (is_file($file)) {
        header('Content-Length: ' . filesize($file));
        if (!$headOnly) {
            readfile($file);
        }
    }
    exit;
}

function cp_gate_serve(string $target, string $relative, array $config, bool $headOnly, int $status = 200): void
{
    $types = [
        'css' => 'text/css; charset=utf-8',
        'html' => 'text/html; charset=utf-8',
        'ico' => 'image/x-icon',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'js' => 'text/javascript; charset=utf-8',
        'png' => 'image/png',
        'ttf' => 'font/ttf',
        'txt' => 'text/plain; charset=utf-8',
        'webp' => 'image/webp',
        'xml' => 'application/xml; charset=utf-8',
    ];
    $extension = strtolower(pathinfo($target, PATHINFO_EXTENSION));
    $wellKnownChallenge = str_starts_with(str_replace(DIRECTORY_SEPARATOR, '/', $relative), '.well-known/') && $extension === '';
    if (!isset($types[$extension]) && !$wellKnownChallenge) {
        cp_gate_not_found($config, $headOnly);
    }
    $contentType = $wellKnownChallenge ? 'text/plain; charset=utf-8' : $types[$extension];

    $size = filesize($target);
    $modified = filemtime($target);
    if ($size === false || $modified === false) {
        cp_gate_not_found($config, $headOnly);
    }

    http_response_code($status);
    header('Content-Type: ' . $contentType);
    header('Content-Length: ' . $size);
    header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $modified) . ' GMT');

    if (preg_match('#^assets/.+\.(?:css|js)$#', $relative) === 1) {
        header('Cache-Control: public, max-age=31536000, immutable');
    } elseif (in_array($extension, ['jpg', 'jpeg', 'png', 'webp', 'ico', 'ttf'], true)) {
        header('Cache-Control: public, max-age=2592000');
    } else {
        header('Cache-Control: no-cache');
    }

    $socialImage = in_array(basename($relative), ['cyberpulse-share.jpg', 'cyberpulse-hero.jpg'], true);
    header('Cross-Origin-Resource-Policy: ' . ($socialImage ? 'cross-origin' : 'same-origin'));

    $ifModifiedSince = strtotime((string) ($_SERVER['HTTP_IF_MODIFIED_SINCE'] ?? ''));
    if ($ifModifiedSince !== false && $ifModifiedSince >= $modified) {
        http_response_code(304);
        header_remove('Content-Length');
        exit;
    }

    if (!$headOnly) {
        readfile($target);
    }
    exit;
}

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if (!in_array($method, ['GET', 'HEAD'], true)) {
    CpHttp::sendError('METHOD_NOT_ALLOWED', 'GET required.', 405, $cpConfig);
    exit;
}
$headOnly = $method === 'HEAD';

$uri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
$path = parse_url($uri, PHP_URL_PATH);
if (!is_string($path) || $path === '' || $path === '/gate.php') {
    cp_gate_not_found($cpConfig, $headOnly);
}

$decoded = rawurldecode($path);
if (
    !str_starts_with($decoded, '/')
    || str_contains($decoded, "\0")
    || str_contains($decoded, '\\')
) {
    cp_gate_not_found($cpConfig, $headOnly);
}

$trimmed = trim($decoded, '/');
foreach (explode('/', $trimmed) as $segment) {
    if ($segment === '.well-known') {
        continue;
    }
    if ($segment === '.' || $segment === '..' || str_starts_with($segment, '.')) {
        cp_gate_not_found($cpConfig, $headOnly);
    }
}

$relative = match (true) {
    $trimmed === '', $trimmed === 'methodology', $trimmed === 'about' => 'index.html',
    default => $trimmed,
};
if (strtolower((string) pathinfo($relative, PATHINFO_EXTENSION)) === 'php') {
    cp_gate_not_found($cpConfig, $headOnly);
}

$root = realpath(__DIR__);
$target = realpath(__DIR__ . '/' . $relative);
if (
    $root === false
    || $target === false
    || !is_file($target)
    || !str_starts_with($target, $root . DIRECTORY_SEPARATOR)
) {
    cp_gate_not_found($cpConfig, $headOnly);
}

cp_gate_serve($target, str_replace(DIRECTORY_SEPARATOR, '/', $relative), $cpConfig, $headOnly);
