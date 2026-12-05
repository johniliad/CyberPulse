<?php

declare(strict_types=1);

require_once __DIR__ . '/errors.php';

function cp_b64url_encode(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function cp_b64url_decode(string $value): ?string
{
    $padding = strlen($value) % 4;
    if ($padding !== 0) {
        $value .= str_repeat('=', 4 - $padding);
    }
    $decoded = base64_decode(strtr($value, '-_', '+/'), true);
    return is_string($decoded) ? $decoded : null;
}

/**
 * Key for application-layer encryption of assessment content at rest.
 * Production deployments must configure a long random dataEncryptionKey outside
 * the document root. Development uses a fixed non-secret key so local state remains readable.
 */
function cp_data_encryption_key(array $config): string
{
    $configured = (string) ($config['security']['dataEncryptionKey'] ?? '');
    if ($configured === '') {
        $configured = 'development-only-cyberpulse-data-encryption-key';
    }
    return hash_hkdf('sha256', $configured, 32, 'cyberpulse-sensitive-storage-v1', '');
}


function cp_fallback_keys(array $config): array
{
    $base = cp_data_encryption_key($config);
    return [
        hash_hkdf('sha256', $base, 32, 'cyberpulse-sensitive-fallback-enc', ''),
        hash_hkdf('sha256', $base, 32, 'cyberpulse-sensitive-fallback-mac', ''),
    ];
}

/**
 * Authenticated encryption fallback for minimal PHP builds without OpenSSL/Sodium.
 * Uses HMAC-SHA256 as a counter-mode pseudorandom function and encrypt-then-MAC
 * with independent HKDF keys. OpenSSL AES-256-GCM remains preferred when available.
 */
function cp_encrypt_sensitive_fallback(array $config, string $json): string
{
    [$encKey, $macKey] = cp_fallback_keys($config);
    $nonce = random_bytes(16);
    $length = strlen($json);
    $stream = '';
    $counter = 1;
    while (strlen($stream) < $length) {
        $stream .= hash_hmac('sha256', $nonce . pack('N', $counter), $encKey, true);
        $counter++;
    }
    $ciphertext = $json ^ substr($stream, 0, $length);
    $mac = hash_hmac('sha256', 'cyberpulse-sensitive-v2' . $nonce . $ciphertext, $macKey, true);
    return 'v2.' . cp_b64url_encode($nonce) . '.' . cp_b64url_encode($mac) . '.' . cp_b64url_encode($ciphertext);
}

function cp_decrypt_sensitive_fallback(array $config, string $nonce64, string $mac64, string $cipher64): mixed
{
    [$encKey, $macKey] = cp_fallback_keys($config);
    $nonce = cp_b64url_decode($nonce64);
    $expectedMac = cp_b64url_decode($mac64);
    $ciphertext = cp_b64url_decode($cipher64);
    if ($nonce === null || $expectedMac === null || $ciphertext === null) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive data could not be read.', 503);
    }
    $actualMac = hash_hmac('sha256', 'cyberpulse-sensitive-v2' . $nonce . $ciphertext, $macKey, true);
    if (!hash_equals($expectedMac, $actualMac)) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive data could not be decrypted.', 503);
    }
    $length = strlen($ciphertext);
    $stream = '';
    $counter = 1;
    while (strlen($stream) < $length) {
        $stream .= hash_hmac('sha256', $nonce . pack('N', $counter), $encKey, true);
        $counter++;
    }
    return json_decode($ciphertext ^ substr($stream, 0, $length), true);
}

function cp_encrypt_sensitive(array $config, mixed $value): string
{
    $json = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($json)) {
        throw new CpApiException('INTERNAL', 'Sensitive data could not be encoded.', 500);
    }
    if (!function_exists('openssl_encrypt')) {
        return cp_encrypt_sensitive_fallback($config, $json);
    }
    $iv = random_bytes(12);
    $tag = '';
    $ciphertext = openssl_encrypt($json, 'aes-256-gcm', cp_data_encryption_key($config), OPENSSL_RAW_DATA, $iv, $tag, 'cyberpulse-sensitive-v1', 16);
    if (!is_string($ciphertext)) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive data could not be encrypted.', 503);
    }
    return 'v1.' . cp_b64url_encode($iv) . '.' . cp_b64url_encode($tag) . '.' . cp_b64url_encode($ciphertext);
}

function cp_decrypt_sensitive(array $config, string $payload): mixed
{
    $parts = explode('.', $payload, 4);
    if (count($parts) !== 4 || !in_array($parts[0], ['v1', 'v2'], true)) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive data could not be read.', 503);
    }
    if ($parts[0] === 'v2') {
        return cp_decrypt_sensitive_fallback($config, $parts[1], $parts[2], $parts[3]);
    }
    if (!function_exists('openssl_decrypt')) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive-data encryption is unavailable.', 503);
    }
    $iv = cp_b64url_decode($parts[1]);
    $tag = cp_b64url_decode($parts[2]);
    $ciphertext = cp_b64url_decode($parts[3]);
    if ($iv === null || $tag === null || $ciphertext === null) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive data could not be read.', 503);
    }
    $json = openssl_decrypt($ciphertext, 'aes-256-gcm', cp_data_encryption_key($config), OPENSSL_RAW_DATA, $iv, $tag, 'cyberpulse-sensitive-v1');
    if (!is_string($json)) {
        throw new CpApiException('STORE_UNAVAILABLE', 'Sensitive data could not be decrypted.', 503);
    }
    return json_decode($json, true);
}
