import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Canonical crawlable URLs. The assessment workflow intentionally uses
// hash-based #/assessment/... routes; fragments are never sent in the HTTP
// request path and must not appear in the sitemap.
const ORIGIN = 'https://cyberpulse.iliadis.net';
const URLS = ['/', '/about', '/methodology', '/privacy.html'];

// lastmod is stamped at build time: content on this site only changes when a
// new build is deployed, so the build date is the accurate modification date.
const lastmod = new Date().toISOString().slice(0, 10);

const body = URLS.map(
  (path) => `  <url><loc>${ORIGIN}${path}</loc><lastmod>${lastmod}</lastmod></url>`,
).join('\n');

const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, '../public/sitemap.xml');
await writeFile(target, xml, 'utf8');
console.log(`sitemap.xml written (${URLS.length} URLs, lastmod ${lastmod})`);
