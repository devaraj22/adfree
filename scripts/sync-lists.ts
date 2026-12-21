import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

interface SyncTarget {
  id: string;
  sourceUrl: string;
  localDataFile: string;
}

const catalogPath = resolve(process.cwd(), 'src', 'config', 'subscriptions.json');
const { readFileSync } = await import('node:fs');
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as SyncTarget[];

for (const item of catalog) {
  try {
    const res = await fetch(item.sourceUrl, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'text/plain' },
    });

    if (!res.ok) {
      console.warn(`Skipped ${item.id}: HTTP ${res.status}`);
      continue;
    }

    const text = await res.text();
    if (text.trim().length < 200) {
      console.warn(`Skipped ${item.id}: response too short.`);
      continue;
    }

    const outPath = resolve(process.cwd(), item.localDataFile);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, text, 'utf8');
    console.log(`Synced ${item.id} (${text.length.toLocaleString()} bytes) -> ${item.localDataFile}`);
  } catch (err) {
    console.warn(
      `Failed to sync ${item.id}, keeping existing local snapshot:`,
      err instanceof Error ? err.message : err
    );
  }
}
