import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};
if (inside(root, outputDir) || inside(outputDir, root)) throw new Error('Output directory must not overlap source repository');
mkdirSync(outputDir, { recursive: true });
for (const name of ['game', 'screenshots']) {
  const target = join(outputDir, name);
  rmSync(target, { recursive: true, force: true });
  cpSync(join(root, name), target, { recursive: true });
}
const caps = { text_max_bytes: 163840, screenshots: { max: 4, max_bytes: 262144 }, game_max_files: 993, game_max_bytes: 50331648 };
const dossier = await buildDossier(outputDir, caps);
writeFileSync(join(outputDir, 'dossier.json'), typeof dossier === 'string' || ArrayBuffer.isView(dossier) ? dossier : `${JSON.stringify(dossier, null, 2)}\n`);
console.log(`Exported Turbo Tumble Kart Clash to ${outputDir}`);
