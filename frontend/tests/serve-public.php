<?php
// Local accessibility-test router: emulates the production Apache rewrite closely enough
// by serving existing files directly and passing extensionless/public SPA paths to gate.php.
$path = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/';
if (str_starts_with($path, '/api/')) {
    return false;
}
$public = realpath(__DIR__ . '/../../public');
$target = realpath($public . $path);
if ($public !== false && $target !== false && is_file($target) && str_starts_with($target, $public)) {
    return false;
}
require $public . '/gate.php';
