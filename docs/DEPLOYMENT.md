# CyberPulse deployment guide — shell-less cPanel

This procedure deploys CyberPulse without interactive shell access on the hosting account. The repository checkout and all build/test commands remain on a trusted development machine; cPanel receives only files, database SQL and cron entries. The hosting account must use Apache with standard cPanel `mod_rewrite` and `mod_headers` support.

## 1. Build locally

```bash
cd /path/to/CyberPulse
npm ci --prefix frontend
npm run check
php scripts/build-deployment.php
```

The artifact is `build/deploy/cyberpulse-<version>/`. When the PHP ZipArchive extension is available the script also writes a `.zip` and `.sha256`; otherwise compress the directory locally before upload:

```text
app/public/          document-root files
app/server/          private PHP backend, never web-addressable
database-install.sql MySQL schema for new installs
database-migrate-v1_2.sql Migration for existing v1.1 installs
config.example.php   production configuration template
cron.txt             cPanel cron entry
README.txt           condensed upload checklist
```

Do not deploy `frontend/node_modules`, `tests`, local `state/*.json` or local config files.

## 2. Create the web layout

In cPanel, create or edit the `cyberpulse.iliadis.net` subdomain and set its document root to:

```text
/home/USER/public_html/cyberpulse
```

Upload the artifact so the account contains:

```text
/home/USER/public_html/cyberpulse/          API endpoints + SPA + static files
/home/USER/cyberpulse-private/server/      PHP implementation + immutable model
```

The important invariant is that `server/` is outside the document root. Copy the artifact `app/public/` contents directly into `public_html/cyberpulse/` and the artifact `app/server/` directory to `cyberpulse-private/server/`. The public endpoints automatically locate the backend in `~/cyberpulse-private/server`, `~/cyberpulse-private/app/server`, `~/cyberpulse-private` when the server contents are placed there directly, or the legacy sibling layout. `CYBERPULSE_SERVER_PATH` may be set to the server directory or private parent when a nonstandard layout is unavoidable.


## 2a. URL strategy and rewrite expectations

CyberPulse deliberately separates public informational URLs from assessment-session routes:

- Public informational pages are path-based: `/`, `/about`, `/methodology` and `/privacy.html`. These are the crawlable URLs used in `sitemap.xml` and external references. The Apache rewrite sends `/about` and `/methodology` through `gate.php`, which serves `index.html` after origin-secret validation; `privacy.html` is a static document behind the same gate.
- Assessment-session routes are hash-based and begin with `#/assessment/`. The fragment is not sent to the origin in the HTTP request path, avoids extra shell-less-hosting rewrite requirements and keeps assessment identifiers out of normal request-path logs.

Do not add assessment-specific hash routes to `sitemap.xml`. Do not replace the hash-based assessment workflow with path-based assessment URLs without deliberately reviewing rewrite behavior, server logs, referrer exposure and bookmark semantics. New links to public informational pages should use their path forms; legacy `#/about` or `#/methodology` links are compatibility input only, not the canonical strategy.

## 3. Database

1. In cPanel → MySQL/MariaDB, create a database such as `iliadis_cyberpulse`.
2. Create a least-privilege database user and assign it only to that database.
3. Open phpMyAdmin, select the database and import `database-install.sql` for a new installation. For an existing v1.1 installation, instead run `database-migrate-v1_2.sql` once; it adds encrypted-payload storage and rate-limit accounting without recreating existing tables.
4. Required application privileges: `SELECT, INSERT, UPDATE, DELETE` on the `cp_*` tables. DDL privileges are not needed after installation.

The application encrypts organization profiles, answers and stored results before writing them to the database or state store. Operational identifiers, timestamps, status values and cryptographic hashes remain plaintext so expiry, deletion and ownership checks can operate. Existing v1.1 plaintext rows are migrated/scrubbed opportunistically when those assessments are next written; because access is short-lived, any unmigrated legacy rows should expire and purge quickly. Database backups may still retain copies until backup rotation.

## 4. Production configuration

Create this file outside the document root:

```text
/home/USER/cyberpulse-config/config.php
```

Use the most restrictive permissions available in cPanel File Manager, normally `0600` or `0640`, so other local users cannot read it.

Copy `config.example.php` into it and replace every placeholder:

```php
<?php
return [
    'environment' => 'production',
    'app' => [
        'trustProxyHeaders' => true, // only behind a controlled proxy such as Cloudflare
    ],
    'security' => [
        'ipHashSalt' => 'long-random-value',
        'originSecret' => 'different-long-random-value',
    ],
    'store' => [
        'driver' => 'auto',
    ],
    'db' => [
        'dsn' => 'mysql:host=localhost;dbname=iliadis_cyberpulse;charset=utf8mb4',
        'user' => 'iliadis_cyberpulse',
        'pass' => 'database-password',
    ],
    'turnstile' => [
        'siteKey' => 'cloudflare-turnstile-site-key',
        'secretKey' => 'cloudflare-turnstile-secret-key',
    ],
    'cron' => [
        'token' => 'long-random-cron-token',
    ],
];
```

Configuration resolution order is `CYBERPULSE_CONFIG`, then `~/cyberpulse-config/config.php`, then `config.local.php` beside `config.php` in the repository tree. On cPanel use the home-directory file. It is outside the document root, so a web-server misconfiguration cannot serve database or Turnstile secrets.

Generate the salt, origin secret, data-encryption key and cron token independently with a cryptographically secure random generator; use at least 32 random characters for the origin secret and encryption key, preferably 64 lowercase hex characters. The data-encryption key encrypts user assessment content at rest. Losing it makes existing unexpired assessment data unreadable; rotating it requires a deliberate migration or waiting for existing data to expire. The salt makes stored IP hashes non-cross-correlatable, the origin secret proves that a request passed through the controlled Cloudflare configuration, and the cron token authorizes the purge endpoint and detailed health diagnostics. Production intentionally fails closed if template/default salts, short cron tokens, missing Turnstile keys, a missing/placeholder origin secret or a missing/placeholder data-encryption key are used. Production also fails closed when `trustProxyHeaders` is enabled without explicit `trustedProxies`; keep the Cloudflare CIDR list current from https://www.cloudflare.com/ips/. Correctly configured origin-secret enforcement rejects direct-origin requests before proxy headers are used.

## 5. Cloudflare and origin protection

Create a Cloudflare Turnstile widget for `cyberpulse.iliadis.net` and place the site and secret keys in the production configuration.

The API fails closed in production if verification is unavailable or the secret is missing. Verification uses cURL with TLS peer/hostname verification when available and otherwise uses PHP streams with explicit TLS verification and a bounded timeout. The development bypass is accepted only when `environment` is not `production`; it can never weaken the production deployment.

### Origin-secret enforcement

Create a Cloudflare request-header transform rule for the `cyberpulse.iliadis.net` hostname that uses **Set** (not merely Add) to write this static request header before traffic is sent to the origin:

```text
X-Origin-Secret: the same long random value as security.originSecret
```

Using **Set** is important because it overwrites any value supplied by the client. Store the value only in `/home/USER/cyberpulse-config/config.php` or an equivalent secret store outside the document root. Do not place it in `.htaccess`, `public/`, JavaScript, the database, cron entries or the repository.

The production application fails closed if `security.originSecret` is missing or too short. Every PHP API endpoint checks the header centrally. Because Apache cannot compare the header with an external secret without putting that secret in `.htaccess`, non-API requests are rewritten through `public/gate.php`; the gate performs the same check before serving the SPA or static files. Missing or incorrect values receive a generic 404 response. Extensionless certificate-validation files under `.well-known/` are supported, but they are still behind the same origin-secret gate; keep the transform rule hostname-wide or use a Cloudflare Origin CA certificate.

Use the public Cloudflare hostname for smoke tests and the cron URL. Cloudflare then injects the header automatically before forwarding to the origin. Set the Cloudflare SSL/TLS encryption mode to **Full (strict)** with a valid origin certificate so the secret is never sent over a cleartext or unauthenticated origin connection. Rotating the secret requires coordinated modification of the Cloudflare rule and external configuration; a mismatch intentionally makes the origin unavailable.

The HTML advertises the Cloudflare Search for Agents endpoint at `https://cyberpulse.iliadis.net/.well-known/search`. Enable Search for Agents for the zone/hostname and ensure subdomains are included when required; otherwise that advertised endpoint will return 404 even though the rest of the application works. Validate it after deployment with a simple `?q=CyberPulse` request.


## 6. Cron / retention purge

Expired assessments are purged opportunistically when relevant API calls observe them, but the cron endpoint guarantees physical deletion.

In cPanel → Cron Jobs, install the entry generated in `cron.txt`:

```cron
* * * * * curl -fsS -X POST -H "X-CyberPulse-Cron: CRON_TOKEN" "https://cyberpulse.iliadis.net/api/cron-purge.php" >/dev/null 2>&1
```

Replace `CRON_TOKEN` with the random token in the configuration. If `curl` is unavailable in the hosting cron environment, use `wget -q -O /dev/null --method=POST --header='X-CyberPulse-Cron: CRON_TOKEN' 'https://cyberpulse.iliadis.net/api/cron-purge.php'`.

## 7. Smoke checks after upload

1. `https://cyberpulse.iliadis.net/api/health.php` must return the standard API envelope with `"ok":true` and a nested data object containing `"status":"ok"`. Public health output is intentionally minimal. For detailed diagnostics, repeat the request with `X-CyberPulse-Cron: CRON_TOKEN`; the detailed response verifies storage/model integrity and reports storage driver, model version and purge freshness. A null or stale `last_purge_at` means retention cleanup is not operating correctly.
2. `https://cyberpulse.iliadis.net/` must load the CyberPulse landing page.
3. Complete one assessment in a private browser session. Autosave must advance through 25 questions; the final score, Likely Range and report sections must render.
4. Press **Start new assessment**, accept the deletion confirmation, and then return to the old results URL; it must not expose the prior result.
5. Check that `/server/config.php` and `/.git/` are not web-addressable.
6. Submit an answer again after completion; it must return `ALREADY_COMPLETED` and leave the result unchanged.
7. If HTTPS is terminated through Cloudflare, confirm the Apache configuration still emits the expected security headers and CSP.
8. Confirm `/.well-known/security.txt` returns the responsible-disclosure contact. The deployment artifact includes it under `public/.well-known/`; verify hidden files were uploaded.
9. Assessment API operations other than health and Turnstile configuration use JSON POST. In production they also require the application-generated `X-CyberPulse-Request: 1` header; do not test them as unauthenticated browser GETs.
9. If the origin IP/host is network-reachable, request it directly without `X-Origin-Secret` and again with an incorrect value; both must return the generic 404. Do not paste the real secret into a shell command or browser for this check; the positive path is already exercised through the public Cloudflare hostname.

Run the automated network smoke test as well:

```bash
php scripts/smoke-test.php https://cyberpulse.iliadis.net
```

## 8. Updating the application

1. Build and test locally.
2. Build a new deployment artifact.
3. Upload changed `app/public` and `app/server` files.
4. Keep `/home/USER/cyberpulse-config/config.php` untouched.
5. Repeat the smoke checks.

There is currently no online migration runner. If the schema changes, add a numbered SQL migration and apply it manually in phpMyAdmin before or during the upload window. The immutable model requires a code release for scoring-model changes; do not edit `server/model/nis2-model-v1_1.json` in place.

## 9. Troubleshooting

| Symptom | Likely cause | Check |
| --- | --- | --- |
| `INTERNAL` JSON error on every API call | Missing/incomplete config, unsupported PHP version or incorrect config path | Check cPanel/PHP error log for `cyberpulse_config_error`; it names the missing keys without exposing secret values. Create/fix `~/cyberpulse-config/config.php` and verify PHP 8.2+ |
| `api/health.php` shows `"storage":"file"` instead of `"mysql"` | DSN empty or invalid; fallback engaged | Correct `db.dsn`; do not rely on file storage for high-traffic production |
| Human check never passes | Wrong/missing Turnstile secret or domain mismatch | Verify widget hostname and both keys |
| 404/403 for every page | Document root not set to `public_html/cyberpulse` or `.htaccess` missing | Check subdomain document root and hidden-file upload |
| cPanel default page, `cgi-sys/defaultwebpage.cgi` or a hosting-provider redirect on the subdomain | Subdomain DNS/vhost does not map to the cPanel account/document root | Create or correct the subdomain in cPanel, point its document root exactly to `/home/USER/public_html/cyberpulse`, then verify DNS/proxying |
| Results endpoint says session expired | Two-hour access lifetime elapsed or user started fresh | Expected behavior; data minimization |
| Cron returns 404 | Wrong/missing `X-CyberPulse-Cron` header or GET instead of POST | Match the token exactly; do not put it in the URL |
| CSP blocks the JSON-LD script | `frontend/index.html` structured-data block changed without updating its CSP hash | Recalculate the SHA-256 hash and update `public/.htaccess` |
