<?php

declare(strict_types=1);

function cp_uuid(): string
{
    $b = random_bytes(16);
    $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
    $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
    $hex = bin2hex($b);
    return substr($hex, 0, 8) . '-' . substr($hex, 8, 4) . '-' . substr($hex, 12, 4) . '-' . substr($hex, 16, 4) . '-' . substr($hex, 20);
}

function cp_random_hex(int $bytes = 32): string
{
    return bin2hex(random_bytes($bytes));
}

function cp_sha256(string $value): string
{
    return hash('sha256', $value);
}

function cp_safe_equal(string $a, string $b): bool
{
    return hash_equals($a, $b);
}

function cp_iso(?int $timestamp): ?string
{
    if ($timestamp === null) {
        return null;
    }
    return gmdate('Y-m-d\TH:i:s\Z', $timestamp);
}

function cp_r2(float $value): float
{
    return round($value, 2);
}
