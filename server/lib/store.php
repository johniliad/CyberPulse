<?php

declare(strict_types=1);

require_once __DIR__ . '/crypto.php';
require_once __DIR__ . '/util.php';
require_once __DIR__ . '/errors.php';

interface CpStoreInterface
{
    public function purgeExpired(int $now, int $attemptRetentionSeconds = 3600): void;
    public function lastPurgeAt(): ?int;
    public function countOpenSessionAttempts(string $ipHash, int $since): int;
    public function recordOpenSessionAttempt(string $ipHash, int $now): void;
    /** Atomically counts matching events since $since and records a new event only when fewer than $limit exist; returns true when recorded. */
    public function checkAndRecordRateEvent(string $rateKey, string $action, int $since, int $now, int $limit): bool;
    public function createOpenSession(string $sessionHash, int $now, int $expiresAt): void;
    public function findSession(string $sessionHash): ?array;
    public function deleteSession(string $sessionHash): void;
    /** Creates or returns the single assessment owned by a session. */
    public function createAssessmentForSession(string $sessionHash, array $profile, string $modelKey, string $modelVersion, int $now): string;
    public function findAssessment(string $assessmentId): ?array;
    public function findProfile(string $organizationId): ?array;
    public function updateProfile(string $organizationId, array $profile, int $now): void;
    /** Returns question code => answer option code. */
    public function getAnswers(string $assessmentId): array;
    public function saveAnswer(string $assessmentId, string $questionCode, string $optionCode, int $now): void;
    /** Returns false without overwriting when the assessment was already completed. */
    public function persistResult(string $assessmentId, array $result, array $domains, array $controls, int $now): bool;
    public function loadResult(string $assessmentId): ?array;
}

function cp_store(array $config): CpStoreInterface
{
    static $store = null;
    if ($store !== null) {
        return $store;
    }
    $driver = (string) ($config['store']['driver'] ?? 'auto');
    $dsn = (string) ($config['db']['dsn'] ?? '');
    if ($driver === 'auto') {
        $driver = $dsn !== '' ? 'mysql' : 'file';
    }
    if ($driver === 'mysql') {
        $store = new CpMySqlStore($dsn, (string) ($config['db']['user'] ?? ''), (string) ($config['db']['pass'] ?? ''), $config);
        return $store;
    }
    if ($driver !== 'file') {
        throw new CpApiException('STORE_UNAVAILABLE', 'The configured persistence driver is not supported.', 503);
    }
    $store = new CpFileStore((string) ($config['store']['filePath'] ?? ''), $config);
    return $store;
}

final class CpFileStore implements CpStoreInterface
{
    public function __construct(private readonly string $path, private readonly array $config = [])
    {
        if ($path === '') {
            throw new CpApiException('STORE_UNAVAILABLE', 'The state path is not configured.', 503);
        }
    }

    private function initialState(): array
    {
        return [
            'sessions' => [],
            'open_attempts' => [],
            'rate_events' => [],
            'organizations' => [],
            'assessments' => [],
            'answers' => [],
            'results' => [],
        ];
    }

    /** Read under a shared lock without rewriting the state file. */
    private function read(callable $fn): mixed
    {
        if (!is_file($this->path)) {
            return $fn($this->initialState());
        }
        $lockPath = $this->path . '.lock';
        $lock = fopen($lockPath, 'c');
        if ($lock === false || !flock($lock, LOCK_SH)) {
            throw new CpApiException('STORE_UNAVAILABLE', 'The state store is locked.', 503);
        }
        try {
            $json = file_get_contents($this->path);
            $decoded = is_string($json) && $json !== '' ? json_decode($json, true) : null;
            if (!is_array($decoded)) {
                throw new CpApiException('STORE_UNAVAILABLE', 'The state store could not be read.', 503);
            }
            return $fn(array_replace($this->initialState(), $decoded));
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    /** Serialize every mutation behind an exclusive file lock and atomically replace the state file. */
    private function transact(callable $fn): mixed
    {
        $dir = dirname($this->path);
        if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new CpApiException('STORE_UNAVAILABLE', 'The state directory is not writable.', 503);
        }
        $lockPath = $this->path . '.lock';
        $lock = fopen($lockPath, 'c');
        if ($lock === false || !flock($lock, LOCK_EX)) {
            throw new CpApiException('STORE_UNAVAILABLE', 'The state store is locked.', 503);
        }
        try {
            clearstatcache(true, $this->path);
            $state = $this->initialState();
            if (is_file($this->path)) {
                $json = file_get_contents($this->path);
                $decoded = is_string($json) && $json !== '' ? json_decode($json, true) : null;
                if (!is_array($decoded)) {
                    throw new CpApiException('STORE_UNAVAILABLE', 'The state store could not be read.', 503);
                }
                $state = array_replace($state, $decoded);
            }
            $result = $fn($state);
            $tmp = $this->path . '.tmp.' . bin2hex(random_bytes(6));
            $written = file_put_contents($tmp, json_encode($state, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), LOCK_EX);
            if ($written === false) {
                throw new CpApiException('STORE_UNAVAILABLE', 'The state store could not be written.', 503);
            }
            @chmod($tmp, 0600);
            if (!@rename($tmp, $this->path)) {
                if (!@copy($tmp, $this->path)) {
                    @unlink($tmp);
                    throw new CpApiException('STORE_UNAVAILABLE', 'The state store could not be replaced.', 503);
                }
                @unlink($tmp);
                @chmod($this->path, 0600);
            }
            return $result;
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    public function purgeExpired(int $now, int $attemptRetentionSeconds = 3600): void
    {
        $this->transact(function (array &$state) use ($now, $attemptRetentionSeconds): null {
            foreach ($state['sessions'] as $sessionId => $session) {
                $expired = (int) ($session['expires_at'] ?? 0) <= $now;
                if (!$expired) {
                    continue;
                }
                $assessmentId = $session['assessment_id'] ?? null;
                if (is_string($assessmentId) && isset($state['assessments'][$assessmentId])) {
                    $orgId = $state['assessments'][$assessmentId]['organization_id'];
                    unset($state['organizations'][$orgId]);
                }
                if (is_string($assessmentId)) {
                    unset($state['assessments'][$assessmentId], $state['answers'][$assessmentId], $state['results'][$assessmentId]);
                }
                unset($state['sessions'][$sessionId]);
            }
            // Defense-in-depth: remove orphaned assessments older than 24 hours even if their owning session row was lost.
            $linked = [];
            foreach ($state['sessions'] as $session) {
                if (is_string($session['assessment_id'] ?? null)) {
                    $linked[$session['assessment_id']] = true;
                }
            }
            foreach ($state['assessments'] as $assessmentId => $assessment) {
                if (isset($linked[$assessmentId]) || (int) ($assessment['created_at'] ?? 0) >= $now - 86400) {
                    continue;
                }
                $orgId = $assessment['organization_id'] ?? null;
                if (is_string($orgId)) {
                    unset($state['organizations'][$orgId]);
                }
                unset($state['assessments'][$assessmentId], $state['answers'][$assessmentId], $state['results'][$assessmentId]);
            }
            // Attempt rows are only needed for the abuse-prevention window.
            $state['open_attempts'] = array_values(array_filter(
                $state['open_attempts'] ?? [],
                fn(array $row): bool => (int) $row['attempted_at'] >= $now - $attemptRetentionSeconds,
            ));
            $state['rate_events'] = array_values(array_filter(
                $state['rate_events'] ?? [],
                fn(array $row): bool => (int) $row['attempted_at'] >= $now - $attemptRetentionSeconds,
            ));
            $state['last_purge_at'] = $now;
            return null;
        });
    }

    public function lastPurgeAt(): ?int
    {
        return $this->read(fn(array $state): ?int => isset($state['last_purge_at']) ? (int) $state['last_purge_at'] : null);
    }

    public function countOpenSessionAttempts(string $ipHash, int $since): int
    {
        return $this->read(function (array $state) use ($ipHash, $since): int {
            $count = 0;
            foreach (($state['open_attempts'] ?? []) as $row) {
                if ($row['ip_hash'] === $ipHash && (int) $row['attempted_at'] >= $since) {
                    $count++;
                }
            }
            return $count;
        });
    }

    public function recordOpenSessionAttempt(string $ipHash, int $now): void
    {
        $this->transact(function (array &$state) use ($ipHash, $now): null {
            $state['open_attempts'][] = ['id' => cp_uuid(), 'ip_hash' => $ipHash, 'attempted_at' => $now];
            return null;
        });
    }

    public function checkAndRecordRateEvent(string $rateKey, string $action, int $since, int $now, int $limit): bool
    {
        return $this->transact(function (array &$state) use ($rateKey, $action, $since, $now, $limit): bool {
            $count = 0;
            foreach (($state['rate_events'] ?? []) as $row) {
                if (($row['rate_key'] ?? null) === $rateKey && ($row['action'] ?? null) === $action && (int) ($row['attempted_at'] ?? 0) >= $since) {
                    $count++;
                }
            }
            if ($count >= $limit) {
                return false;
            }
            $state['rate_events'][] = ['id' => cp_uuid(), 'rate_key' => $rateKey, 'action' => $action, 'attempted_at' => $now];
            return true;
        });
    }

    public function createOpenSession(string $sessionHash, int $now, int $expiresAt): void
    {
        $this->transact(function (array &$state) use ($sessionHash, $now, $expiresAt): null {
            $id = cp_uuid();
            $state['sessions'][$id] = [
                'id' => $id,
                'expires_at' => $expiresAt,
                'session_hash' => $sessionHash,
                'assessment_id' => null,
                'created_at' => $now,
            ];
            return null;
        });
    }

    public function findSession(string $sessionHash): ?array
    {
        return $this->read(function (array $state) use ($sessionHash): ?array {
            foreach ($state['sessions'] as $session) {
                if (($session['session_hash'] ?? null) === $sessionHash) {
                    return $session;
                }
            }
            return null;
        });
    }

    public function deleteSession(string $sessionHash): void
    {
        $this->transact(function (array &$state) use ($sessionHash): null {
            foreach ($state['sessions'] as $sessionId => $session) {
                if (($session['session_hash'] ?? null) !== $sessionHash) {
                    continue;
                }
                $assessmentId = $session['assessment_id'] ?? null;
                if (is_string($assessmentId) && isset($state['assessments'][$assessmentId])) {
                    $orgId = $state['assessments'][$assessmentId]['organization_id'];
                    unset($state['organizations'][$orgId]);
                    unset($state['assessments'][$assessmentId], $state['answers'][$assessmentId], $state['results'][$assessmentId]);
                }
                unset($state['sessions'][$sessionId]);
            }
            return null;
        });
    }

    public function createAssessmentForSession(string $sessionHash, array $profile, string $modelKey, string $modelVersion, int $now): string
    {
        return $this->transact(function (array &$state) use ($sessionHash, $profile, $modelKey, $modelVersion, $now): string {
            $sessionKey = null;
            $session = null;
            foreach ($state['sessions'] as $id => $row) {
                if (($row['session_hash'] ?? null) === $sessionHash) {
                    $sessionKey = $id;
                    $session = $row;
                    break;
                }
            }
            if ($session === null || $sessionKey === null) {
                throw new CpApiException('NOT_FOUND', 'Session not found', 404);
            }
            if ((int) $session['expires_at'] <= $now) {
                throw new CpApiException('ACCESS_EXPIRED', 'Access has expired', 410);
            }
            if (is_string($session['assessment_id'])) {
                return $session['assessment_id'];
            }
            $orgId = cp_uuid();
            $assessmentId = cp_uuid();
            $state['organizations'][$orgId] = [
                'id' => $orgId,
                'payload' => cp_encrypt_sensitive($this->config, $profile),
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $state['assessments'][$assessmentId] = [
                'id' => $assessmentId,
                'organization_id' => $orgId,
                'model_key' => $modelKey,
                'model_version' => $modelVersion,
                'access_token_hash' => $sessionHash,
                'status' => 'draft',
                'started_at' => $now,
                'completed_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $state['answers'][$assessmentId] = [];
            $state['sessions'][$sessionKey]['assessment_id'] = $assessmentId;
            return $assessmentId;
        });
    }

    public function findAssessment(string $assessmentId): ?array
    {
        return $this->read(function (array $state) use ($assessmentId): ?array {
            return $state['assessments'][$assessmentId] ?? null;
        });
    }

    public function findProfile(string $organizationId): ?array
    {
        return $this->read(function (array $state) use ($organizationId): ?array {
            $row = $state['organizations'][$organizationId] ?? null;
            if (!is_array($row)) {
                return null;
            }
            if (is_string($row['payload'] ?? null)) {
                $decoded = cp_decrypt_sensitive($this->config, (string) $row['payload']);
                if (!is_array($decoded)) {
                    throw new CpApiException('STORE_UNAVAILABLE', 'The organization profile could not be read.', 503);
                }
                return array_merge($decoded, [
                    'id' => $row['id'] ?? $organizationId,
                    'created_at' => $row['created_at'] ?? null,
                    'updated_at' => $row['updated_at'] ?? null,
                ]);
            }
            return $row;
        });
    }

    public function updateProfile(string $organizationId, array $profile, int $now): void
    {
        $this->transact(function (array &$state) use ($organizationId, $profile, $now): null {
            if (!isset($state['organizations'][$organizationId])) {
                throw new CpApiException('NOT_FOUND', 'Organization profile not found', 404);
            }
            $state['organizations'][$organizationId] = array_merge($state['organizations'][$organizationId], [
                'payload' => cp_encrypt_sensitive($this->config, $profile),
                'updated_at' => $now,
            ]);
            foreach (['name', 'entity_type', 'ai_use', 'ot_iot_iomt_use', 'software_development', 'cloud_dependency'] as $legacyField) {
                unset($state['organizations'][$organizationId][$legacyField]);
            }
            return null;
        });
    }

    public function getAnswers(string $assessmentId): array
    {
        return $this->read(function (array $state) use ($assessmentId): array {
            $out = [];
            foreach (($state['answers'][$assessmentId] ?? []) as $question => $row) {
                if (is_string($row['option_payload'] ?? null)) {
                    $decoded = cp_decrypt_sensitive($this->config, (string) $row['option_payload']);
                    if (!is_string($decoded)) {
                        throw new CpApiException('STORE_UNAVAILABLE', 'A saved answer could not be read.', 503);
                    }
                    $out[$question] = $decoded;
                } else {
                    $out[$question] = $row['option_code'];
                }
            }
            return $out;
        });
    }

    public function saveAnswer(string $assessmentId, string $questionCode, string $optionCode, int $now): void
    {
        $this->transact(function (array &$state) use ($assessmentId, $questionCode, $optionCode, $now): null {
            foreach (($state['answers'][$assessmentId] ?? []) as $existingQuestion => $existingRow) {
                if (isset($existingRow['option_code']) && !isset($existingRow['option_payload'])) {
                    $state['answers'][$assessmentId][$existingQuestion] = [
                        'option_payload' => cp_encrypt_sensitive($this->config, (string) $existingRow['option_code']),
                        'answered_at' => $existingRow['answered_at'] ?? $now,
                    ];
                }
            }
            $state['answers'][$assessmentId][$questionCode] = [
                'option_payload' => cp_encrypt_sensitive($this->config, $optionCode),
                'answered_at' => $now,
            ];
            if (isset($state['assessments'][$assessmentId])) {
                $state['assessments'][$assessmentId]['updated_at'] = $now;
            }
            return null;
        });
    }

    public function persistResult(string $assessmentId, array $result, array $domains, array $controls, int $now): bool
    {
        return $this->transact(function (array &$state) use ($assessmentId, $result, $domains, $controls, $now): bool {
            if (($state['assessments'][$assessmentId]['status'] ?? null) === 'completed') {
                return false;
            }
            $state['results'][$assessmentId] = [
                'payload' => cp_encrypt_sensitive($this->config, [
                    'result' => $result,
                    'domains' => array_values($domains),
                    'controls' => array_values($controls),
                ]),
            ];
            if (isset($state['assessments'][$assessmentId])) {
                $state['assessments'][$assessmentId]['status'] = 'completed';
                $state['assessments'][$assessmentId]['completed_at'] = $now;
                $state['assessments'][$assessmentId]['updated_at'] = $now;
            }
            return true;
        });
    }

    public function loadResult(string $assessmentId): ?array
    {
        return $this->read(function (array $state) use ($assessmentId): ?array {
            $stored = $state['results'][$assessmentId] ?? null;
            if (!is_array($stored)) {
                return null;
            }
            if (is_string($stored['payload'] ?? null)) {
                $decoded = cp_decrypt_sensitive($this->config, (string) $stored['payload']);
                if (!is_array($decoded)) {
                    throw new CpApiException('STORE_UNAVAILABLE', 'The stored result could not be read.', 503);
                }
                $stored = $decoded;
            }
            $result = $stored['result'];
            $domains = $stored['domains'];
            usort($domains, fn(array $a, array $b): int => ((int) $a['order']) <=> ((int) $b['order']));
            $result['domains'] = $domains;
            $result['controls'] = array_values($stored['controls'] ?? []);
            return $result;
        });
    }
}

final class CpMySqlStore implements CpStoreInterface
{
    private PDO $pdo;

    public function __construct(string $dsn, string $user, string $pass, private readonly array $config = [])
    {
        if ($dsn === '') {
            throw new CpApiException('STORE_UNAVAILABLE', 'The database is not configured.', 503);
        }
        $this->pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }

    private function dt(int $timestamp): string
    {
        return gmdate('Y-m-d H:i:s', $timestamp);
    }

    private function ts(mixed $value): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }
        return strtotime((string) $value . ' UTC') ?: null;
    }

    private function sessionRow(?array $row): ?array
    {
        if ($row === null) {
            return null;
        }
        foreach (['expires_at', 'created_at'] as $key) {
            $row[$key] = $this->ts($row[$key] ?? null);
        }
        return $row;
    }

    private function assessmentRow(?array $row): ?array
    {
        if ($row === null) {
            return null;
        }
        foreach (['started_at', 'completed_at', 'created_at', 'updated_at'] as $key) {
            $row[$key] = $this->ts($row[$key] ?? null);
        }
        return $row;
    }


    private function decodePayload(?string $encoded): ?array
    {
        if ($encoded === null || $encoded === '') {
            return null;
        }
        $decoded = cp_decrypt_sensitive($this->config, $encoded);
        return is_array($decoded) ? $decoded : null;
    }

    private function encodePayload(array $payload): string
    {
        $payload['version'] = 1;
        return cp_encrypt_sensitive($this->config, $payload);
    }

    private function payloadSelect(string $sql, array $params): ?array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $row = $stmt->fetch();
        return is_array($row) ? $row : null;
    }

    private function payloadByAssessment(string $assessmentId, bool $forUpdate = false): ?array
    {
        $row = $this->payloadSelect(
            'SELECT id, organization_id, sensitive_payload FROM cp_assessments WHERE id = :id LIMIT 1' . ($forUpdate ? ' FOR UPDATE' : ''),
            ['id' => $assessmentId],
        );
        if ($row === null) {
            return null;
        }
        return ['row' => $row, 'payload' => $this->decodePayload($row['sensitive_payload'] ?? null)];
    }

    private function payloadByOrganization(string $organizationId): ?array
    {
        $row = $this->payloadSelect('SELECT id, organization_id, sensitive_payload FROM cp_assessments WHERE organization_id = :id ORDER BY created_at DESC LIMIT 1', ['id' => $organizationId]);
        if ($row === null) {
            return null;
        }
        return ['row' => $row, 'payload' => $this->decodePayload($row['sensitive_payload'] ?? null)];
    }

    private function legacyProfile(string $organizationId): ?array
    {
        $stmt = $this->pdo->prepare('SELECT * FROM cp_organizations WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $organizationId]);
        $row = $stmt->fetch();
        if (!is_array($row)) {
            return null;
        }
        foreach (['created_at', 'updated_at'] as $key) {
            $row[$key] = $this->ts($row[$key] ?? null);
        }
        return $row;
    }

    private function legacyAnswers(string $assessmentId): array
    {
        $stmt = $this->pdo->prepare('SELECT question_code, option_code, answered_at FROM cp_assessment_answers WHERE assessment_id = :id');
        $stmt->execute(['id' => $assessmentId]);
        $out = [];
        foreach ($stmt->fetchAll() as $row) {
            $out[(string) $row['question_code']] = [
                'option_code' => (string) $row['option_code'],
                'answered_at' => $this->ts($row['answered_at'] ?? null),
            ];
        }
        return $out;
    }

    private function scrubLegacyPlaintext(string $assessmentId, string $organizationId): void
    {
        $scrubOrg = $this->pdo->prepare("UPDATE cp_organizations SET name = '[encrypted]', entity_type = 'Unknown', ai_use = 'Unsure', ot_iot_iomt_use = 'Unsure', software_development = 'Unsure', cloud_dependency = 'Medium' WHERE id = :id");
        $scrubOrg->execute(['id' => $organizationId]);
        foreach (['cp_assessment_answers', 'cp_assessment_control_results', 'cp_assessment_domain_results', 'cp_assessment_results'] as $table) {
            $delete = $this->pdo->prepare("DELETE FROM {$table} WHERE assessment_id = :id");
            $delete->execute(['id' => $assessmentId]);
        }
    }

    private function buildPayload(string $assessmentId, string $organizationId, ?array $existing = null): ?array
    {
        if ($existing !== null) {
            return $existing;
        }
        $profile = $this->legacyProfile($organizationId);
        if ($profile === null) {
            return null;
        }
        return [
            'version' => 1,
            'profile' => [
                'name' => $profile['name'],
                'entity_type' => $profile['entity_type'],
                'ai_use' => $profile['ai_use'],
                'ot_iot_iomt_use' => $profile['ot_iot_iomt_use'],
                'software_development' => $profile['software_development'],
                'cloud_dependency' => $profile['cloud_dependency'],
            ],
            'answers' => $this->legacyAnswers($assessmentId),
            'result' => null,
        ];
    }

    private function savePayload(string $assessmentId, array $payload): void
    {
        $stmt = $this->pdo->prepare('UPDATE cp_assessments SET sensitive_payload = :payload WHERE id = :id');
        $stmt->execute(['payload' => $this->encodePayload($payload), 'id' => $assessmentId]);
    }

    public function purgeExpired(int $now, int $attemptRetentionSeconds = 3600): void
    {
        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('SELECT c.id AS session_id, a.id AS assessment_id, a.organization_id FROM cp_sessions c LEFT JOIN cp_assessments a ON a.id = c.assessment_id WHERE c.expires_at <= :now FOR UPDATE');
            $stmt->execute(['now' => $this->dt($now)]);
            $rows = $stmt->fetchAll();
            $deleteOrg = $this->pdo->prepare('DELETE FROM cp_organizations WHERE id = :id');
            $deleteSession = $this->pdo->prepare('DELETE FROM cp_sessions WHERE id = :id');
            foreach ($rows as $row) {
                if (!empty($row['organization_id'])) {
                    $deleteOrg->execute(['id' => $row['organization_id']]);
                }
                $deleteSession->execute(['id' => $row['session_id']]);
            }
            $orphans = $this->pdo->prepare('SELECT a.id AS assessment_id, a.organization_id FROM cp_assessments a LEFT JOIN cp_sessions s ON s.assessment_id = a.id WHERE s.id IS NULL AND a.created_at < :cutoff');
            $orphans->execute(['cutoff' => $this->dt($now - 86400)]);
            $deleteOrg = $this->pdo->prepare('DELETE FROM cp_organizations WHERE id = :id');
            foreach ($orphans->fetchAll() as $orphan) {
                if (!empty($orphan['organization_id'])) {
                    $deleteOrg->execute(['id' => $orphan['organization_id']]);
                }
            }
            $cleanupOpen = $this->pdo->prepare('DELETE FROM cp_open_attempts WHERE attempted_at < :cutoff');
            $cleanupOpen->execute(['cutoff' => $this->dt($now - $attemptRetentionSeconds)]);
            $cleanupRate = $this->pdo->prepare('DELETE FROM cp_rate_events WHERE attempted_at < :cutoff');
            $cleanupRate->execute(['cutoff' => $this->dt($now - $attemptRetentionSeconds)]);
            $meta = $this->pdo->prepare("INSERT INTO cp_meta (meta_key, meta_value) VALUES ('last_purge_at', :value) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)");
            $meta->execute(['value' => (string) $now]);
            $this->pdo->commit();
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function lastPurgeAt(): ?int
    {
        $stmt = $this->pdo->prepare("SELECT meta_value FROM cp_meta WHERE meta_key = 'last_purge_at' LIMIT 1");
        $stmt->execute();
        $value = $stmt->fetchColumn();
        return $value === false || $value === null || $value === '' ? null : (int) $value;
    }

    public function countOpenSessionAttempts(string $ipHash, int $since): int
    {
        $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM cp_open_attempts WHERE ip_hash = :hash AND attempted_at >= :since');
        $stmt->execute(['hash' => $ipHash, 'since' => $this->dt($since)]);
        return (int) $stmt->fetchColumn();
    }

    public function recordOpenSessionAttempt(string $ipHash, int $now): void
    {
        $stmt = $this->pdo->prepare('INSERT INTO cp_open_attempts (id, ip_hash, attempted_at) VALUES (:id, :hash, :at)');
        $stmt->execute(['id' => cp_uuid(), 'hash' => $ipHash, 'at' => $this->dt($now)]);
    }

    public function checkAndRecordRateEvent(string $rateKey, string $action, int $since, int $now, int $limit): bool
    {
        $this->pdo->beginTransaction();
        try {
            $count = $this->pdo->prepare('SELECT COUNT(*) FROM cp_rate_events WHERE rate_key = :key AND action = :action AND attempted_at >= :since FOR UPDATE');
            $count->execute(['key' => $rateKey, 'action' => $action, 'since' => $this->dt($since)]);
            if ((int) $count->fetchColumn() >= $limit) {
                $this->pdo->commit();
                return false;
            }
            $insert = $this->pdo->prepare('INSERT INTO cp_rate_events (id, rate_key, action, attempted_at) VALUES (:id, :key, :action, :at)');
            $insert->execute(['id' => cp_uuid(), 'key' => $rateKey, 'action' => $action, 'at' => $this->dt($now)]);
            $this->pdo->commit();
            return true;
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function createOpenSession(string $sessionHash, int $now, int $expiresAt): void
    {
        $stmt = $this->pdo->prepare('INSERT INTO cp_sessions (id, session_hash, expires_at, assessment_id, created_at) VALUES (:id, :session, :expires, NULL, :created)');
        $stmt->execute([
            'id' => cp_uuid(),
            'expires' => $this->dt($expiresAt),
            'session' => $sessionHash,
            'created' => $this->dt($now),
        ]);
    }

    public function findSession(string $sessionHash): ?array
    {
        $stmt = $this->pdo->prepare('SELECT * FROM cp_sessions WHERE session_hash = :hash LIMIT 1');
        $stmt->execute(['hash' => $sessionHash]);
        $row = $stmt->fetch();
        return $this->sessionRow(is_array($row) ? $row : null);
    }

    public function deleteSession(string $sessionHash): void
    {
        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('SELECT c.id AS session_id, a.organization_id FROM cp_sessions c LEFT JOIN cp_assessments a ON a.id = c.assessment_id WHERE c.session_hash = :hash FOR UPDATE');
            $stmt->execute(['hash' => $sessionHash]);
            $row = $stmt->fetch();
            if (is_array($row)) {
                if (!empty($row['organization_id'])) {
                    $deleteOrg = $this->pdo->prepare('DELETE FROM cp_organizations WHERE id = :id');
                    $deleteOrg->execute(['id' => $row['organization_id']]);
                }
                $delete = $this->pdo->prepare('DELETE FROM cp_sessions WHERE id = :id');
                $delete->execute(['id' => $row['session_id']]);
            }
            $this->pdo->commit();
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function createAssessmentForSession(string $sessionHash, array $profile, string $modelKey, string $modelVersion, int $now): string
    {
        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('SELECT * FROM cp_sessions WHERE session_hash = :hash LIMIT 1 FOR UPDATE');
            $stmt->execute(['hash' => $sessionHash]);
            $session = $this->sessionRow($stmt->fetch() ?: null);
            if ($session === null) {
                throw new CpApiException('NOT_FOUND', 'Session not found', 404);
            }
            if ((int) $session['expires_at'] <= $now) {
                throw new CpApiException('ACCESS_EXPIRED', 'Access has expired', 410);
            }
            if (is_string($session['assessment_id'])) {
                $this->pdo->commit();
                return $session['assessment_id'];
            }

            $orgId = cp_uuid();
            $assessmentId = cp_uuid();
            $org = $this->pdo->prepare('INSERT INTO cp_organizations (id, name, entity_type, ai_use, ot_iot_iomt_use, software_development, cloud_dependency, created_at, updated_at) VALUES (:id, :name, :entity_type, :ai_use, :ot_iot_iomt_use, :software_development, :cloud_dependency, :created, :updated)');
            $org->execute([
                'id' => $orgId,
                'name' => '[encrypted]',
                'entity_type' => 'Unknown',
                'ai_use' => 'Unsure',
                'ot_iot_iomt_use' => 'Unsure',
                'software_development' => 'Unsure',
                'cloud_dependency' => 'Medium',
                'created' => $this->dt($now),
                'updated' => $this->dt($now),
            ]);
            $payload = ['version' => 1, 'profile' => $profile, 'answers' => [], 'result' => null];
            $assessment = $this->pdo->prepare('INSERT INTO cp_assessments (id, organization_id, model_key, model_version, access_token_hash, sensitive_payload, status, started_at, completed_at, created_at, updated_at) VALUES (:id, :org, :model_key, :model_version, :token_hash, :payload, :status, :started, NULL, :created, :updated)');
            $assessment->execute([
                'id' => $assessmentId,
                'org' => $orgId,
                'model_key' => $modelKey,
                'model_version' => $modelVersion,
                'token_hash' => $sessionHash,
                'payload' => $this->encodePayload($payload),
                'status' => 'draft',
                'started' => $this->dt($now),
                'created' => $this->dt($now),
                'updated' => $this->dt($now),
            ]);
            $link = $this->pdo->prepare('UPDATE cp_sessions SET assessment_id = :assessment WHERE id = :id AND assessment_id IS NULL');
            $link->execute(['assessment' => $assessmentId, 'id' => $session['id']]);
            if ($link->rowCount() !== 1) {
                throw new RuntimeException('assessment link race');
            }
            $this->pdo->commit();
            return $assessmentId;
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function findAssessment(string $assessmentId): ?array
    {
        $stmt = $this->pdo->prepare('SELECT * FROM cp_assessments WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $assessmentId]);
        return $this->assessmentRow($stmt->fetch() ?: null);
    }

    public function findProfile(string $organizationId): ?array
    {
        $stored = $this->payloadByOrganization($organizationId);
        if (is_array($stored['payload']['profile'] ?? null)) {
            return $stored['payload']['profile'];
        }
        return $this->legacyProfile($organizationId);
    }

    public function updateProfile(string $organizationId, array $profile, int $now): void
    {
        $stored = $this->payloadByOrganization($organizationId);
        if ($stored === null) {
            throw new CpApiException('NOT_FOUND', 'Organization profile not found', 404);
        }
        $assessmentId = (string) $stored['row']['id'];
        $this->pdo->beginTransaction();
        try {
            $locked = $this->payloadByAssessment($assessmentId, true);
            $migratingLegacy = ($locked['payload'] ?? null) === null;
            $payload = $this->buildPayload($assessmentId, $organizationId, $locked['payload'] ?? null);
            if ($payload === null) {
                throw new CpApiException('NOT_FOUND', 'Organization profile not found', 404);
            }
            $payload['profile'] = $profile;
            $this->savePayload($assessmentId, $payload);
            if ($migratingLegacy) {
                $this->scrubLegacyPlaintext($assessmentId, $organizationId);
            }
            $touch = $this->pdo->prepare('UPDATE cp_assessments SET updated_at = :now WHERE id = :id');
            $touch->execute(['now' => $this->dt($now), 'id' => $assessmentId]);
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function getAnswers(string $assessmentId): array
    {
        $stored = $this->payloadByAssessment($assessmentId);
        if (is_array($stored['payload']['answers'] ?? null)) {
            $out = [];
            foreach ($stored['payload']['answers'] as $question => $row) {
                if (is_array($row) && is_string($row['option_code'] ?? null)) {
                    $out[(string) $question] = (string) $row['option_code'];
                }
            }
            return $out;
        }
        return array_map(fn(array $row): string => (string) $row['option_code'], $this->legacyAnswers($assessmentId));
    }

    public function saveAnswer(string $assessmentId, string $questionCode, string $optionCode, int $now): void
    {
        $this->pdo->beginTransaction();
        try {
            $stored = $this->payloadByAssessment($assessmentId, true);
            if ($stored === null) {
                throw new CpApiException('NOT_FOUND', 'Assessment not found', 404);
            }
            $organizationId = (string) $stored['row']['organization_id'];
            $migratingLegacy = ($stored['payload'] ?? null) === null;
            $payload = $this->buildPayload($assessmentId, $organizationId, $stored['payload'] ?? null);
            if ($payload === null) {
                throw new CpApiException('NOT_FOUND', 'Assessment not found', 404);
            }
            $payload['answers'][$questionCode] = ['option_code' => $optionCode, 'answered_at' => $now];
            $this->savePayload($assessmentId, $payload);
            if ($migratingLegacy) {
                $this->scrubLegacyPlaintext($assessmentId, $organizationId);
            }
            $touch = $this->pdo->prepare('UPDATE cp_assessments SET updated_at = :now WHERE id = :id');
            $touch->execute(['now' => $this->dt($now), 'id' => $assessmentId]);
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function persistResult(string $assessmentId, array $result, array $domains, array $controls, int $now): bool
    {
        $this->pdo->beginTransaction();
        try {
            $stored = $this->payloadByAssessment($assessmentId, true);
            if ($stored === null) {
                throw new CpApiException('NOT_FOUND', 'Assessment not found', 404);
            }
            $status = $this->pdo->prepare('SELECT status FROM cp_assessments WHERE id = :id');
            $status->execute(['id' => $assessmentId]);
            if ((string) $status->fetchColumn() === 'completed') {
                $this->pdo->commit();
                return false;
            }
            $organizationId = (string) $stored['row']['organization_id'];
            $migratingLegacy = ($stored['payload'] ?? null) === null;
            $payload = $this->buildPayload($assessmentId, $organizationId, $stored['payload'] ?? null);
            if ($payload === null) {
                throw new CpApiException('NOT_FOUND', 'Assessment not found', 404);
            }
            $payload['result'] = [
                'result' => $result,
                'domains' => array_values($domains),
                'controls' => array_values($controls),
            ];
            $this->savePayload($assessmentId, $payload);
            if ($migratingLegacy) {
                $this->scrubLegacyPlaintext($assessmentId, $organizationId);
            }
            $complete = $this->pdo->prepare("UPDATE cp_assessments SET status = 'completed', completed_at = :completed, updated_at = :updated WHERE id = :id");
            $complete->execute(['completed' => $this->dt($now), 'updated' => $this->dt($now), 'id' => $assessmentId]);
            $this->pdo->commit();
            return true;
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function loadResult(string $assessmentId): ?array
    {
        $stored = $this->payloadByAssessment($assessmentId);
        $payloadResult = $stored['payload']['result'] ?? null;
        if (is_array($payloadResult) && is_array($payloadResult['result'] ?? null)) {
            $result = $payloadResult['result'];
            $domains = array_values(is_array($payloadResult['domains'] ?? null) ? $payloadResult['domains'] : []);
            usort($domains, fn(array $a, array $b): int => ((int) ($a['order'] ?? 0)) <=> ((int) ($b['order'] ?? 0)));
            $result['domains'] = $domains;
            $result['controls'] = array_values(is_array($payloadResult['controls'] ?? null) ? $payloadResult['controls'] : []);
            return $result;
        }
        return $this->loadLegacyResult($assessmentId);
    }

    private function loadLegacyResult(string $assessmentId): ?array
    {
        $stmt = $this->pdo->prepare('SELECT * FROM cp_assessment_results WHERE assessment_id = :id LIMIT 1');
        $stmt->execute(['id' => $assessmentId]);
        $row = $stmt->fetch();
        if (!is_array($row)) {
            return null;
        }
        $domainStmt = $this->pdo->prepare('SELECT * FROM cp_assessment_domain_results WHERE assessment_id = :id ORDER BY CAST(domain_code AS UNSIGNED)');
        $domainStmt->execute(['id' => $assessmentId]);
        $domains = [];
        foreach ($domainStmt->fetchAll() as $d) {
            $domains[] = [
                'code' => (string) $d['domain_code'],
                'name' => '',
                'order' => (int) $d['domain_code'],
                'score' => $d['score'] === null ? null : (float) $d['score'],
                'applicable' => (bool) $d['applicable'],
                'is_strength' => (bool) $d['is_strength'],
                'is_gap' => (bool) $d['is_gap'],
                'needs_recommendation' => (bool) $d['needs_recommendation'],
                'is_critical_gap' => (bool) $d['is_critical_gap'],
            ];
        }
        $controlStmt = $this->pdo->prepare('SELECT control_code, applicable, applicability_uncertain, estimate FROM cp_assessment_control_results WHERE assessment_id = :id ORDER BY control_code');
        $controlStmt->execute(['id' => $assessmentId]);
        $controls = [];
        foreach ($controlStmt->fetchAll() as $control) {
            $controls[] = [
                'control_code' => (string) $control['control_code'],
                'applicable' => (bool) $control['applicable'],
                'applicability_uncertain' => (bool) $control['applicability_uncertain'],
                'estimate' => $control['estimate'] === null ? null : (float) $control['estimate'],
            ];
        }
        return [
            'assessment_id' => $assessmentId,
            'model_version' => (string) $row['model_version'],
            'score' => (float) $row['score'],
            'range_low' => (float) $row['range_low'],
            'range_high' => (float) $row['range_high'],
            'raw_p10' => (float) $row['raw_p10'],
            'raw_p90' => (float) $row['raw_p90'],
            'iterations' => (int) $row['iterations'],
            'seed' => (int) $row['seed'],
            'confidence' => (string) $row['confidence'],
            'high_share' => (float) $row['high_share'],
            'unresolved_share' => (float) $row['unresolved_share'],
            'readiness_label' => (string) $row['readiness_label'],
            'critical_gap' => (bool) $row['critical_gap'],
            'critical_gap_summary' => $row['critical_gap_summary'],
            'strengths' => json_decode((string) $row['strengths'], true) ?: [],
            'gaps' => json_decode((string) $row['gaps'], true) ?: [],
            'recommendations' => json_decode((string) $row['recommendations'], true) ?: [],
            'calculated_at' => $this->ts($row['calculated_at']),
            'domains' => $domains,
            'controls' => $controls,
        ];
    }
}
