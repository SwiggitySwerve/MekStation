/**
 * Write the section cuts of the bodies MekStation models itself, which the
 * game uses to draw a lost arm, leg, torso side or head on them. They are
 * the `bare` models of the recipes, and each is measured on its installed
 * board file. No model file is changed.
 *
 *   miniatures:body-cuts          write `unarmedBodyCuts.json`, then format it
 *                                 with `oxfmt`
 *   miniatures:body-cuts --check  verify `unarmedBodyCuts.json` is up to date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import type { IMiniaturePack } from '@/components/gameplay/miniatureAssets/pack';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { decodeBody } from '@/components/gameplay/miniatureAssets/decode';

import { armorDamage } from './bodies/stockArmor';
import { measureBodyCuts } from './gallery/measureBodyCuts';
import { readVerifiedAsset } from './readAsset';
import { readRecipes } from './recipes';

const PACK = 'public/miniatures';
export const BODY_CUTS_FILE =
  'src/components/gameplay/miniatureHierarchy/data/unarmedBodyCuts.json';

/** The file's text: the cuts of every bare model, by model id. */
export function bodyCutsText(): string {
  const manifest = JSON.parse(
    readFileSync(join(PACK, 'manifest.json'), 'utf8'),
  ) as IMiniaturePack;
  const installed = new Map(
    manifest.bodies.flatMap((b) => b.models).map((m) => [m.id, m]),
  );
  const ids = readRecipes()
    .flatMap((row) => row.models)
    .filter((model) => model.bare)
    .map((model) => model.id)
    .sort();
  const cuts: Record<string, readonly ISectionCut[]> = {};
  for (const id of ids) {
    const asset = installed.get(id);
    if (!asset) throw Error('Missing installed model ' + id);
    const data = readVerifiedAsset(PACK, asset, 'board');
    const { surfaces, points } = decodeBody(new Uint8Array(data).buffer, {
      id,
      sourceHash: asset.sourceHash,
      level: 'board',
    });
    cuts[id] = asset.armorHash
      ? armorDamage(points, id).sectionCuts!
      : measureBodyCuts(surfaces, id).sectionCuts!;
  }
  return JSON.stringify(cuts, null, 2) + '\n';
}

function main(): void {
  const { values } = parseArgs({
    options: { check: { type: 'boolean', default: false } },
  });
  const text = bodyCutsText();
  if (!values.check) writeFileSync(BODY_CUTS_FILE, text);
  else if (
    JSON.stringify(JSON.parse(readFileSync(BODY_CUTS_FILE, 'utf8'))) !==
    JSON.stringify(JSON.parse(text))
  )
    throw Error(BODY_CUTS_FILE + ' is stale. Run miniatures:body-cuts.');
  process.stdout.write(
    (values.check ? 'Verified ' : 'Wrote ') + BODY_CUTS_FILE + '\n',
  );
}

if (require.main === module) main();
