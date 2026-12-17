import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeModelsDevCatalog } from '../src/lib/catalogNormalizer.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const metadataPath = path.join(projectRoot, 'src/lib/providerMetadata.json');
const outPath = path.join(projectRoot, 'public/catalog.json');
const tmpSnapshotPath = '/data/user/0/ai.antigem/files/usr/tmp/models-dev.json';

async function loadRawCatalog() {
  const forceLive = process.argv.includes('--live');
  if (!forceLive) {
    try {
      const localRaw = await fs.readFile(tmpSnapshotPath, 'utf8');
      return JSON.parse(localRaw);
    } catch {
      // Fall back to live models.dev API if tmp cache isn't present.
    }
  }

  const res = await fetch('https://models.dev/api.json');
  if (!res.ok) {
    throw new Error(`Failed to fetch models.dev catalog: HTTP ${res.status}`);
  }
  return res.json();
}

async function main() {
  const [rawCatalog, metadataRaw] = await Promise.all([
    loadRawCatalog(),
    fs.readFile(metadataPath, 'utf8'),
  ]);
  const metadata = JSON.parse(metadataRaw);
  const providers = normalizeModelsDevCatalog(rawCatalog, metadata);

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const serialized = JSON.stringify({
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'models.dev + clone-x-pro',
    providerCount: providers.length,
    providers,
  });
  await fs.writeFile(outPath, serialized, 'utf8');

  const freeProviders = providers.filter((p) => p.freeTier).length;
  const totalModels = providers.reduce((sum, p) => sum + p.models.length, 0);
  const freeModels = providers.reduce(
    (sum, p) => sum + p.models.filter((m) => m.free).length,
    0
  );
  console.log(
    JSON.stringify({
      outPath,
      sizeKB: Math.round(Buffer.byteLength(serialized) / 1024),
      providerCount: providers.length,
      freeProviders,
      totalModels,
      freeModels,
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
