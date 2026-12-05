<?php

declare(strict_types=1);

/**
 * Assemble a shell-less-cPanel deployment artifact.
 *
 * Usage: php scripts/build-deployment.php [version]
 *
 * Output: build/deploy/cyberpulse-<version>/
 *   app/public/  PHP endpoints + built SPA; this becomes the subdomain document root
 *   app/server/  private PHP backend/model; upload to ~/cyberpulse-private/server
 *   database-install.sql
 *   config.example.php
 *   cron.txt / README.txt
 */

function fail_build(string $message): void
{
    fwrite(STDERR, "Deployment build failed: {$message}\n");
    exit(1);
}

function copy_tree(string $source, string $target): void
{
    if (!is_dir($source)) {
        fail_build("missing directory {$source}");
    }
    if (!is_dir($target) && !mkdir($target, 0755, true) && !is_dir($target)) {
        fail_build("cannot create {$target}");
    }
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($source, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST,
    );
    foreach ($iterator as $file) {
        $relative = substr($file->getPathname(), strlen($source) + 1);
        $destination = $target . DIRECTORY_SEPARATOR . $relative;
        if ($file->isDir()) {
            if (!is_dir($destination) && !mkdir($destination, 0755, true) && !is_dir($destination)) {
                fail_build("cannot create {$destination}");
            }
        } else {
            if (!is_dir(dirname($destination)) && !mkdir(dirname($destination), 0755, true)) {
                fail_build("cannot create " . dirname($destination));
            }
            if (!copy($file->getPathname(), $destination)) {
                fail_build("cannot copy {$relative}");
            }
        }
    }
}

function remove_tree(string $path): void
{
    if (!is_dir($path)) {
        return;
    }
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($path, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST,
    );
    foreach ($iterator as $file) {
        $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
    }
    rmdir($path);
}

$root = dirname(__DIR__);
$version = preg_replace('/[^A-Za-z0-9._-]+/', '-', (string) ($argv[1] ?? gmdate('Y.m.d-Hi')));
if (!is_file($root . '/public/index.html') || !is_dir($root . '/public/assets')) {
    fail_build('the frontend has not been built; run npm run build first');
}
if (!is_file($root . '/server/model/nis2-model-v1_1.json')) {
    fail_build('the immutable scoring model is missing');
}

// Verification gate: never package a stale CSP hash or a drifted scoring model.
// verify-csp reads the built public/index.html, so it runs after the build preflight above.
foreach (['tests/verify-model.php', 'tests/verify-csp.php'] as $verifier) {
    $verifyOutput = [];
    $verifyExit = 0;
    exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($root . '/' . $verifier) . ' 2>&1', $verifyOutput, $verifyExit);
    if ($verifyExit !== 0) {
        fwrite(STDERR, implode("
", $verifyOutput) . "
");
        fail_build("{$verifier} failed; refusing to package a deployment artifact");
    }
}

$out = $root . '/build/deploy/cyberpulse-' . $version;
remove_tree($out);
mkdir($out, 0755, true);
copy_tree($root . '/public', $out . '/app/public');
copy_tree($root . '/server', $out . '/app/server');
copy($root . '/database/install.sql', $out . '/database-install.sql');
copy($root . '/database/migrate-v1_2.sql', $out . '/database-migrate-v1_2.sql');
copy($root . '/config.example.php', $out . '/config.example.php');
if (is_file($root . '/LICENSE')) {
    copy($root . '/LICENSE', $out . '/app/server/LICENSE');
}

$cron = <<<'TXT'
# cPanel → Cron Jobs. Replace CRON_TOKEN with the random token in ~/cyberpulse-config/config.php.
# The endpoint performs the same expired-assessment purge that the application also triggers lazily.
* * * * * curl -fsS -X POST -H "X-CyberPulse-Cron: CRON_TOKEN" "https://cyberpulse.iliadis.net/api/cron-purge.php" >/dev/null 2>&1
TXT;
file_put_contents($out . '/cron.txt', $cron . "\n");

$readme = <<<'TXT'
CyberPulse cPanel deployment artifact
=====================================

1. Create or edit the cyberpulse.iliadis.net subdomain in cPanel and set its
   document root to:  /home/USER/public_html/cyberpulse
2. Upload the contents of app/public/ directly into /home/USER/public_html/cyberpulse/.
   Upload the app/server/ directory into the private directory so the host has:
      /home/USER/public_html/cyberpulse/...
      /home/USER/cyberpulse-private/server/...
   Do not put server/ inside the document root. The public API automatically
   locates the private backend in that layout; the legacy sibling layout and
   ~/cyberpulse-private/bootstrap.php are also supported.
3. Create a MySQL database and least-privilege user in cPanel, then import
   database-install.sql with phpMyAdmin. If upgrading an existing v1.1 installation,
   run database-migrate-v1_2.sql once instead of reinstalling existing tables.
4. Create /home/USER/cyberpulse-config/config.php from config.example.php.
   It must stay outside the document root. Fill in database credentials,
   Turnstile keys, the IP-hash salt, the X-Origin-Secret value, the data-encryption
   key and a long random cron token. The data-encryption key encrypts assessment
   content at rest; losing it makes existing unexpired assessment data unreadable.
5. In Cloudflare, create a request-header transform rule that SETS the static
   X-Origin-Secret header to exactly the same secret value for this hostname.
   Use SET so any client-supplied header is overwritten. Do not place the value
   in .htaccess or anywhere else in the document root. The HTML advertises
   /.well-known/search for AI agents; enable Cloudflare Search for Agents for
   this hostname/subdomain or that advertised endpoint will return 404.
6. Add the cron entry from cron.txt, substituting that token.
7. Verify:
      https://cyberpulse.iliadis.net/api/health.php
   If it returns INTERNAL, check the cPanel/PHP error log for cyberpulse_config_error;
   the log names the missing/invalid configuration keys without exposing secret values.
      https://cyberpulse.iliadis.net/

URL strategy: public informational pages are path-based (/, /about,
/methodology, /privacy.html) and are the only crawlable/sitemap URLs. The
assessment workflow intentionally uses hash-based #/assessment/... routes;
fragments are not sent in the HTTP request path and must not be added to the
sitemap.

No shell access is required on the hosting account. The API discovers the
configuration either at ~/cyberpulse-config/config.php or at the path in the
CYBERPULSE_CONFIG environment variable.
TXT;
file_put_contents($out . '/README.txt', $readme . "\n");

// Per-file integrity manifest for deployment verification. The zip-level SHA-256
// remains the outer artifact checksum; this manifest helps detect partial/corrupt uploads.
$manifest = [];
$iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($out, FilesystemIterator::SKIP_DOTS));
foreach ($iterator as $file) {
    if (!$file->isFile()) {
        continue;
    }
    $relative = str_replace(DIRECTORY_SEPARATOR, '/', substr($file->getPathname(), strlen($out) + 1));
    if ($relative === 'integrity-sha256.txt') {
        continue;
    }
    $manifest[] = hash_file('sha256', $file->getPathname()) . '  ' . $relative;
}
sort($manifest, SORT_STRING);
file_put_contents($out . '/integrity-sha256.txt', implode("
", $manifest) . "
");

echo "Deployment artifact written to {$out}\n";

$zipPath = $out . '.zip';
if (is_file($zipPath)) unlink($zipPath);
if (class_exists('ZipArchive')) {
    $zip = new ZipArchive();
    if ($zip->open($zipPath, ZipArchive::CREATE) === true) {
        $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($out, FilesystemIterator::SKIP_DOTS));
        foreach ($iterator as $file) {
            if ($file->isFile()) {
                $relative = substr($file->getPathname(), strlen($out) + 1);
                $zip->addFile($file->getPathname(), basename($out) . '/' . str_replace(DIRECTORY_SEPARATOR, '/', $relative));
            }
        }
        $zip->close();
        file_put_contents($zipPath . '.sha256', hash_file('sha256', $zipPath) . '  ' . basename($zipPath) . "\n");
        echo "Zip archive written to {$zipPath}\n";
    }
} else {
    echo "ZipArchive extension unavailable; compress the artifact directory before upload.\n";
}
