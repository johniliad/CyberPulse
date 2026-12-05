<?php

declare(strict_types=1);

function fail_csp(string $message): void
{
    fwrite(STDERR, "CSP verification failed: {$message}\n");
    exit(1);
}

$index = file_get_contents(__DIR__ . '/../public/index.html');
$htaccess = file_get_contents(__DIR__ . '/../public/.htaccess');
if ($index === false || $htaccess === false) {
    fail_csp('cannot read built index.html or public/.htaccess');
}
if (preg_match_all('#<script\s+type=["\']application/ld\+json["\']>(.*?)</script>#s', $index, $matches) !== 1) {
    fail_csp('built index.html must contain exactly one application/ld+json script');
}
$jsonLd = $matches[1][0];
json_decode($jsonLd, true);
if (json_last_error() !== JSON_ERROR_NONE) {
    fail_csp('application/ld+json is not valid JSON: ' . json_last_error_msg());
}
$hash = base64_encode(hash('sha256', $jsonLd, true));
if (!str_contains($htaccess, "'sha256-{$hash}'")) {
    fail_csp('public/.htaccess CSP does not contain the exact built JSON-LD sha256 hash');
}
echo "CSP JSON-LD hash verification OK (sha256-{$hash})\n";
