import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assets = resolve(root, '../public/assets');
await rm(assets, { recursive: true, force: true });
await mkdir(assets, { recursive: true });
