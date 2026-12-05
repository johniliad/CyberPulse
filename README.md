# CyberPulse

**CyberPulse** is an executive cybersecurity readiness estimator. It compresses a 169-control, 24-domain assessment model into 25 executive questions, then calculates a server-authoritative readiness score, Likely Range, confidence rating, domain posture map and prioritized recommendations.

This repository is a rebuild of the Lovable/TanStack/Supabase implementation using the shared iliadis.net application stack:

- **Frontend:** React 18, TypeScript, Vite, hand-written CSS using the shared iliadis visual system
- **Backend:** PHP 8.2+, JSON API, deterministic scoring and seeded Monte Carlo simulation
- **Persistence:** MySQL 8/MariaDB in production; atomic JSON-file store for local development/fallback
- **Hosting:** shell-less cPanel-compatible deployment layout, with secrets and state outside the document root

## Security and interpretation properties

- The browser never calculates the authoritative result and cannot submit score values.
- Sessions are random 256-bit hex tokens; only SHA-256 hashes are stored server-side.
- No sign-up or account layer. Access lasts two hours by default (`access.durationSeconds` is configurable).
- Starting fresh deletes prior assessment data owned by the access tokens available to the browser. Expired assessments become eligible for deletion and are physically removed opportunistically or by the scheduled cleanup job.
- Open-session creation is rate-limited by salted client-IP hash.
- Explicit end-session deletion, fresh-start deletion, expiry purge and immutable post-completion results are enforced server-side.
- Open assessments are protected by Cloudflare Turnstile, verified server-side.
- Production dynamic and static traffic requires a Cloudflare-injected `X-Origin-Secret` header. The PHP backend may be installed outside the document root at `~/cyberpulse-private/server`; the public endpoints auto-detect that private layout and the legacy sibling layout. The secret is compared by PHP using configuration outside the document root; direct-origin requests without it receive a generic 404.
- The immutable assessment model is hash-verified before use.
- Assessment mutation/read endpoints accept JSON POSTs only and, in production, require the `X-CyberPulse-Request: 1` custom header as a CSRF/cross-site posting control. The public health and Turnstile-site-key endpoints are read-only GET endpoints.
- `/.well-known/security.txt` publishes the responsible-disclosure contact and expiry. No raw IP addresses, plaintext sessions or client-supplied scoring values are persisted. Organization profiles, answers and results are encrypted by the application before storage; operational timestamps/status values and cryptographic hashes remain plaintext.
- CyberPulse is an indicative inference tool, not an audit, certification, compliance determination or professional advice.

## Repository layout

```text
frontend/             React/Vite application source
  src/data/           browser copy of the immutable model metadata
  src/components/     shared UI and executive report components
  src/pages/          landing, about, profile, questions, results/report/methodology
  src/styles.css      hand-written iliadis visual system styles

server/               private PHP backend; deploy outside the document root
  lib/                config, HTTP boundary, crypto, scoring, Monte Carlo, stores, services
  model/              immutable nis2-model-v1_1.json, hash-verified

public/               deployment document root in the repository layout
  api/                thin PHP endpoint files
  gate.php            origin-secret-checked static file gate used by Apache rewrites
  assets/             generated Vite assets after build
  index.html          generated SPA entry after build

database/install.sql  MySQL/MariaDB schema
scripts/              local development and deployment tooling
tests/                PHP verification and behavioral tests
frontend/tests/       browser accessibility regression tests
state/                local runtime state only; never deploy or commit state files
```


## URL and routing strategy

CyberPulse intentionally uses two URL families:

- **Public informational pages are path-based**: `/`, `/about`, `/methodology` and `/privacy.html`. These URLs are crawlable, appear in `sitemap.xml`, may be linked externally and are served through the origin-secret-checked static gate. `/about` and `/methodology` are extensionless SPA paths that Apache rewrites through `gate.php` to `index.html`.
- **Assessment/session routes are hash-based**: for example `#/assessment/profile`, `#/assessment/<id>/question/<n>` and `#/assessment/<id>/report`. Assessment identifiers are application data rather than public documents. Keeping them in the fragment avoids additional server rewrite rules and means assessment identifiers are not sent to the origin in the HTTP request path.

Use new public-information links in path form. Legacy hash forms such as `#/about` and `#/methodology` may remain parseable for compatibility, but they are not the canonical public URL strategy and must not be added to the sitemap or external references. Do not move assessment-specific result/report/question routes into path-based URLs without considering the additional rewrite, logging and referrer implications.

## Local development

Use the mapped drive (`Z:`) rather than the UNC path for npm commands; esbuild and file watchers can fail on UNC paths.

```bash
cd /z/Work/'LLM Apps'/CyberPulse/frontend
npm install
npm run dev
```

In another shell, serve the PHP API:

```bash
cd /z/Work/'LLM Apps'/CyberPulse
CYBERPULSE_CONFIG='Z:\Work\LLM Apps\CyberPulse\scripts\dev-config.local.php' \
  php -S 127.0.0.1:8100 -t public
```

The Vite dev server proxies `/api` to port 8100. `scripts/dev-config.local.php` enables the development-only Turnstile bypass and the JSON-file store in `state/`. The bypass is ignored when `environment` is `production`.

## Verification

From the repository root (preferably through `Z:`):

```bash
npm run verify:php-syntax
npm run verify:model
npm run test:php
npm run build
# or all checks:
npm run check

# browser accessibility regression tests only (requires the production build):
npm run test:a11y
```

The accessibility suite uses the production build with `axe-core` and a local Chrome/Edge instance. It scans the landing, about, profile-verification, organization-profile, question and results pages for WCAG 2 A/AA violations, runs dedicated color-contrast scans, verifies the landing-page focus order, tests modal focus trapping/restoration and completes the assessment workflow using keyboard input only. Set `PUPPETEER_EXECUTABLE_PATH` or `CHROME_PATH` if the browser is not installed in a standard location.

The scoring engine and Monte Carlo implementation were also compared against the original TypeScript implementation for boundary and mixed-input cases; deterministic scores, domain results, interpretation ordering and Monte Carlo outputs matched exactly.

## Build

```bash
cd /z/Work/'LLM Apps'/CyberPulse/frontend
npm run build
```

Vite writes the production SPA into `public/` without deleting the PHP API or static routing files.

## Deployment artifact

After building the frontend:

```bash
php scripts/build-deployment.php
```

This creates `build/deploy/cyberpulse-<version>/` with the cPanel layout, SQL schema, v1.2 migration SQL, config template, cron entry and upload instructions, plus a zip/checksum when ZipArchive is available. See `docs/DEPLOYMENT.md` for the full procedure.


## License

Apache-2.0, matching the other iliadis.net application workspaces unless explicitly stated otherwise in a file.
