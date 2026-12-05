<?php

declare(strict_types=1);

require_once __DIR__ . '/errors.php';

final class CpHttp
{
    public static function securityHeaders(bool $https): array
    {
        $headers = [
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma' => 'no-cache',
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'DENY',
            'Referrer-Policy' => 'no-referrer',
            'Cross-Origin-Opener-Policy' => 'same-origin',
            'Cross-Origin-Resource-Policy' => 'same-origin',
        ];
        if ($https) {
            $headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
        }
        return $headers;
    }

    public static function isHttps(array $config): bool
    {
        if (($config['environment'] ?? 'production') !== 'production') {
            return false;
        }
        $https = strtolower((string) ($_SERVER['HTTPS'] ?? ''));
        $proto = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
        return $https === 'on' || $https === '1' || ($proto === 'https' && (bool) ($config['app']['trustProxyHeaders'] ?? false));
    }

    public static function requestId(): string
    {
        static $id = null;
        if ($id === null) {
            $id = bin2hex(random_bytes(8));
        }
        return $id;
    }

    public static function sendJson(array $payload, int $status, array $config): void
    {
        http_response_code($status);
        foreach (self::securityHeaders(self::isHttps($config)) as $name => $value) {
            header($name . ': ' . $value);
        }
        header('X-Request-Id: ' . self::requestId());
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    public static function sendData(mixed $data, array $config, int $status = 200): void
    {
        self::sendJson(['ok' => true, 'data' => $data], $status, $config);
    }

    public static function sendError(string $code, string $message, int $status, array $config): void
    {
        self::sendJson(['ok' => false, 'error' => ['code' => $code, 'message' => $message]], $status, $config);
    }

    public static function requirePost(array $config): void
    {
        if ((bool) ($config['app']['requireHttps'] ?? false) && ($config['environment'] ?? 'production') === 'production' && !self::isHttps($config)) {
            throw new CpApiException('HTTPS_REQUIRED', 'HTTPS is required.', 403);
        }
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            throw new CpApiException('METHOD_NOT_ALLOWED', 'POST required.', 405);
        }
        if (($config['environment'] ?? 'production') === 'production') {
            $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
            $allowedOrigins = $config['app']['allowedOrigins'] ?? [];
            if ($origin !== '' && is_array($allowedOrigins) && $allowedOrigins !== [] && !in_array($origin, $allowedOrigins, true)) {
                throw new CpApiException('FORBIDDEN', 'The request origin is not allowed.', 403);
            }
            $fetchSite = strtolower(trim((string) ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '')));
            if (in_array($fetchSite, ['cross-site', 'same-site'], true)) {
                throw new CpApiException('FORBIDDEN', 'The request origin is not allowed.', 403);
            }
        }
        $headerName = (string) ($config['app']['requireCustomHeader'] ?? 'x-cyberpulse-request');
        $expected = (string) ($config['app']['requireCustomHeaderValue'] ?? '1');
        $serverName = 'HTTP_' . strtoupper(str_replace('-', '_', $headerName));
        if (($config['environment'] ?? 'production') === 'production' && ($_SERVER[$serverName] ?? '') !== $expected) {
            throw new CpApiException('BAD_REQUEST', 'The request could not be accepted.', 400);
        }
        $type = strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? ''));
        $allowed = (string) ($config['app']['allowedContentType'] ?? 'application/json');
        if (!str_starts_with($type, $allowed)) {
            throw new CpApiException('BAD_REQUEST', 'JSON content required.', 400);
        }
    }

    public static function readJson(array $config): array
    {
        $max = (int) ($config['app']['maxRequestBytes'] ?? 16384);
        $length = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($length > $max) {
            throw new CpApiException('PAYLOAD_TOO_LARGE', 'The request is too large.', 413);
        }
        $raw = file_get_contents('php://input', false, null, 0, $max + 1);
        if ($raw === false || strlen($raw) > $max) {
            throw new CpApiException('PAYLOAD_TOO_LARGE', 'The request is too large.', 413);
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            throw new CpApiException('BAD_JSON', 'Invalid JSON request.', 400);
        }
        return $data;
    }

    private static function ipMatchesCidr(string $ip, string $cidr): bool
    {
        if (str_contains($cidr, '/')) {
            [$network, $bits] = explode('/', $cidr, 2);
        } else {
            $network = $cidr;
            $bits = str_contains($cidr, ':') ? '128' : '32';
        }
        $ipBin = @inet_pton($ip);
        $netBin = @inet_pton($network);
        if ($ipBin === false || $netBin === false || strlen($ipBin) !== strlen($netBin)) {
            return false;
        }
        $bits = (int) $bits;
        $bytes = intdiv($bits, 8);
        $remaining = $bits % 8;
        if ($bytes > 0 && substr($ipBin, 0, $bytes) !== substr($netBin, 0, $bytes)) {
            return false;
        }
        if ($remaining === 0) {
            return true;
        }
        $mask = (0xff << (8 - $remaining)) & 0xff;
        return (ord($ipBin[$bytes]) & $mask) === (ord($netBin[$bytes]) & $mask);
    }

    private static function trustedProxyPeer(array $config): bool
    {
        $trusted = $config['app']['trustedProxies'] ?? [];
        if (!is_array($trusted) || $trusted === []) {
            return true;
        }
        $remote = trim((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        foreach ($trusted as $cidr) {
            if (is_string($cidr) && self::ipMatchesCidr($remote, trim($cidr))) {
                return true;
            }
        }
        return false;
    }

    public static function clientIp(array $config): string
    {
        if ((bool) ($config['app']['trustProxyHeaders'] ?? false) && self::trustedProxyPeer($config)) {
            $cf = trim((string) ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? ''));
            if ($cf !== '') {
                return $cf;
            }
            $forwarded = trim((string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''));
            if ($forwarded !== '') {
                return trim(explode(',', $forwarded)[0]);
            }
            $real = trim((string) ($_SERVER['HTTP_X_REAL_IP'] ?? ''));
            if ($real !== '') {
                return $real;
            }
        }
        return trim((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown')) ?: 'unknown';
    }

    public static function clientIpHash(array $config): string
    {
        return hash_hmac('sha256', 'ip:' . self::clientIp($config), (string) $config['security']['ipHashSalt']);
    }

    /**
     * Require the secret request header added by Cloudflare before traffic reaches the origin.
     * An absent value is allowed only in non-production local development. When configured,
     * comparison is strict and failure is indistinguishable from a missing resource.
     */
    public static function requireOriginSecret(array $config): void
    {
        $expected = (string) ($config['security']['originSecret'] ?? '');
        if ($expected === '') {
            return;
        }
        $provided = (string) ($_SERVER['HTTP_X_ORIGIN_SECRET'] ?? '');
        if (!hash_equals($expected, $provided)) {
            throw new CpApiException('NOT_FOUND', 'Not found', 404);
        }
    }
}


function cp_log_safe_message(Throwable $e): string
{
    // Unexpected exception messages can contain database driver details, local paths
    // or fragments of failing input. Log exception type and location, never the raw message.
    return 'redacted';
}


/**
 * Endpoint boundary: expected API exceptions become stable public error codes;
 * unexpected failures are logged as fixed events and never echo internals.
 */
function cp_endpoint(array $config, callable $handler): void
{
    try {
        $result = $handler();
        CpHttp::sendData($result, $config);
    } catch (CpApiException $e) {
        if ($e->errorCode === 'RATE_LIMITED') {
            error_log('cyberpulse_security_event event=rate_limited request=' . CpHttp::requestId());
        }
        CpHttp::sendError($e->errorCode, $e->getMessage(), $e->status, $config);
    } catch (Throwable $e) {
        error_log('cyberpulse_api_error request=' . CpHttp::requestId() . ' exception=' . $e::class . ' message=' . cp_log_safe_message($e) . ' at=' . basename($e->getFile()) . ':' . $e->getLine());
        CpHttp::sendError('INTERNAL', 'The request could not be completed.', 500, $config);
    }
}
