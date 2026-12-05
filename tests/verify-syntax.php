<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$dirs = ['server', 'public/api', 'scripts', 'tests'];
$files = [];
foreach ($dirs as $dir) {
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . DIRECTORY_SEPARATOR . $dir, FilesystemIterator::SKIP_DOTS));
    foreach ($iterator as $file) {
        if ($file->isFile() && strtolower($file->getExtension()) === 'php') {
            $files[] = $file->getPathname();
        }
    }
}
sort($files);
$failed = false;
foreach ($files as $file) {
    $command = escapeshellarg(PHP_BINARY) . ' -l ' . escapeshellarg($file) . ' 2>&1';
    $output = [];
    $code = 0;
    exec($command, $output, $code);
    if ($code !== 0) {
        $failed = true;
        fwrite(STDERR, implode("\n", $output) . "\n");
    }
}
if ($failed) {
    exit(1);
}
echo 'PHP syntax OK (' . count($files) . " files)\n";
