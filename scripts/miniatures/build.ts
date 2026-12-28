/**
 * Build the same-origin GLB pack using only local, hash-pinned STL inputs.
 * No network, artist scripts, archive extraction or changes to unit data.
 * With `--models` only the named models are converted and every other entry
 * is taken from the installed manifest.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import type { MiniatureLevel } from '@/components/gameplay/miniatureAssets/format';

import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import {
  assetFile,
  type IMiniaturePack,
  type IMiniatureAsset,
  type IMiniatureCredit,
  type IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import { prepareSculpture, readStl, TRIANGLE_TARGETS } from './convert';
import { digest, hash } from './digest';
import { encodeMiniature } from './encode';
import { checkPack, writePack, type Save } from './output';
import { thumbnail } from './preview';
import {
  readRecipes,
  checkRecipes,
  modelTreatment,
  type IRecipe,
} from './recipes';
import { findSourceFiles } from './sourceFiles';
import { assemble } from './stl';

const changes =
  'MekStation adaptation. Print bases removed where present. Reoriented, scaled, simplified, split for posing, shaded, painted and converted to binary glTF with a rendered preview. Each adaptation retains the source terms.';

/** Which models to convert, and the installed entries to keep for the rest. */
export interface IPartialBuild {
  readonly models: ReadonlySet<string>;
  readonly installed: IMiniaturePack;
}

function sourceIndex(
  paths: readonly string[],
  recipes: readonly IRecipe[],
  wanted: (id: string) => boolean,
) {
  return findSourceFiles(
    paths,
    recipes.flatMap((r) =>
      r.models
        .filter((m) => wanted(m.id))
        .flatMap((m) => (m.attachment ? [m, m.attachment] : [m])),
    ),
  );
}

/** The installed entry of a model which is not converted again. It must still
 * say what its recipe says, or it was made from something else. */
function keptModel(
  installed: ReadonlyMap<string, IMiniatureAsset>,
  entry: IRecipe['models'][number],
  source: string,
): IMiniatureAsset {
  const asset = installed.get(entry.id);
  if (
    !asset ||
    asset.sourceHash !== entry.sha256 ||
    asset.source !== source ||
    asset.name !== entry.name ||
    asset.original !== entry.original ||
    asset.designId !== entry.designId ||
    asset.unarmed !== entry.bare
  )
    throw Error(
      'The installed manifest has no entry for this recipe of ' +
        entry.id +
        '. Name it in --models.',
    );
  return asset;
}

async function compile(
  row: IRecipe,
  entry: IRecipe['models'][number],
  tonnage: number,
  source: string,
  files: ReadonlyMap<string, string>,
  save: Save,
): Promise<IMiniatureAsset> {
  const { id, name, sha256: sourceHash, original, designId } = entry;
  const { title, author, listing, license } = row.source;
  const read = (part: { sha256: string; original: string }) => {
    const bytes = readFileSync(files.get(part.sha256)!);
    if (hash(bytes) !== part.sha256)
      throw Error('Input changed during conversion of ' + part.original);
    return readStl(bytes);
  };
  const extra = entry.attachment;
  const raw = assemble(
    read(entry),
    extra ? { mesh: read(extra), offset: extra.offset } : undefined,
    entry.yUp,
  );
  const treatment = modelTreatment(row, tonnage, entry);
  const credit = [
    title,
    author,
    original,
    ...(extra ? [extra.original] : []),
    listing,
    license,
    changes,
  ].join(' | ');
  const levelFiles = async (level: MiniatureLevel) => {
    const identity = { id, sourceHash, level };
    const geometry = await prepareSculpture(
      raw,
      treatment,
      TRIANGLE_TARGETS[level],
    );
    const glb = encodeMiniature(geometry, { ...identity, credit });
    const parts = decodeMiniature(new Uint8Array(glb).buffer, identity);
    const triangles = parts.reduce((n, p) => n + p.skin.indices.length / 3, 0);
    save(assetFile(id, level), glb);
    return { info: { ...digest(glb), triangles }, parts };
  };
  const board = await levelFiles('board');
  const studio = await levelFiles('studio');
  const preview = await thumbnail(studio.parts);
  save(assetFile(id, 'thumbnail'), preview);
  return {
    id,
    name,
    source,
    original,
    sourceHash,
    ...(extra
      ? { attachment: { original: extra.original, sha256: extra.sha256 } }
      : {}),
    ...(designId ? { designId } : {}),
    ...(entry.bare ? { unarmed: true as const } : {}),
    board: board.info,
    studio: studio.info,
    thumbnail: digest(preview),
  };
}

/** Only a positively disclosed empty roster matching the stock combat
 * adapter can display a print of a loader, cargo unit or unarmed scout. */
function emptyRosters(ids: readonly string[]) {
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  const emptyRosterIds = ids.filter((id) => {
    const definition = service.getByIdSync(id, options);
    if (!definition || definition.id !== id)
      throw Error('Missing stock definition ' + id);
    return adaptUnitFromData(definition, options).weapons.length === 0;
  });
  return emptyRosterIds.length ? { emptyRosterIds } : {};
}

export async function build(
  paths: readonly string[],
  save: Save,
  partial?: IPartialBuild,
) {
  const recipes = readRecipes();
  const roster = checkRecipes(recipes, workshopEntries());
  const wanted = (id: string) => !partial || partial.models.has(id);
  const known = new Set(recipes.flatMap((r) => r.models.map((m) => m.id)));
  const unknown = [...(partial?.models ?? [])].filter((id) => !known.has(id));
  if (unknown.length) throw Error('No recipe for ' + unknown.join(', '));
  const installed = new Map(
    partial?.installed.bodies.flatMap((b) => b.models).map((m) => [m.id, m]),
  );
  const files = sourceIndex(paths, recipes, wanted);
  // A body which is already installed keeps its list of unarmed versions, so
  // that a partial build changes nothing it was not asked to change.
  const before = new Map(
    partial?.installed.bodies.map((b) => [b.referenceId, b]),
  );
  const unarmed = (referenceId: string, ids: readonly string[]) => {
    const kept = before.get(referenceId);
    if (!kept) return emptyRosters(ids);
    return kept.emptyRosterIds ? { emptyRosterIds: kept.emptyRosterIds } : {};
  };
  const bodies = new Map<
    string,
    IMiniatureBody & { models: IMiniatureAsset[] }
  >();
  const sources: Record<string, IMiniatureCredit> = {};
  let count = 0;
  for (const row of recipes) {
    const { referenceId } = row;
    const source = row.sourceId;
    sources[source] = row.source;
    const { chassis, tonnage, variantIds } = roster.get(referenceId)!;
    const body = bodies.get(referenceId) ?? {
      referenceId,
      chassis,
      tonnage,
      variantIds: variantIds!,
      ...unarmed(referenceId, variantIds!),
      defaultModel: recipes.find(
        (r) => r.referenceId === referenceId && r.default,
      )!.default!,
      models: [] as IMiniatureAsset[],
    };
    for (const model of row.models) {
      if (!wanted(model.id)) {
        body.models.push(keptModel(installed, model, source));
        continue;
      }
      const asset = await compile(row, model, tonnage, source, files, save);
      body.models.push(asset);
      process.stdout.write(
        ++count +
          ' ' +
          model.id +
          ' ' +
          asset.board.triangles +
          ' / ' +
          asset.studio.triangles +
          ' triangles\n',
      );
    }
    bodies.set(referenceId, body);
  }
  const pack: IMiniaturePack = {
    version: 1,
    changes,
    sources,
    bodies: [...bodies.values()].sort((a, b) =>
      a.referenceId.localeCompare(b.referenceId, 'en'),
    ),
  };
  save('manifest.json', Buffer.from(JSON.stringify(pack, null, 2) + '\n'));
  return pack;
}

async function main() {
  const {
    values: { out, check, models },
    positionals,
  } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'public/miniatures' },
      check: { type: 'boolean', default: false },
      models: { type: 'string' },
    },
  });
  const partial: IPartialBuild | undefined =
    models === undefined
      ? undefined
      : {
          models: new Set(models.split(',').filter(Boolean)),
          installed: JSON.parse(
            readFileSync('public/miniatures/manifest.json', 'utf8'),
          ) as IMiniaturePack,
        };
  if (!positionals.length && (!partial || partial.models.size))
    throw Error(
      'Provide the local source directory and any standalone STL files. Add --check to compare without writing.',
    );
  const root = resolve(out);
  // A partial build adds to its folder. A full one replaces the folder.
  const add: Save = (name, data) => {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, name), data);
  };
  const pack = check
    ? await build(positionals, checkPack(root), partial)
    : partial
      ? await build(positionals, add, partial)
      : await writePack(root, (save) => build(positionals, save));
  const total = (selector: (body: IMiniatureBody) => number) =>
    pack.bodies.reduce((n, b) => n + selector(b), 0);
  process.stdout.write(
    (check ? 'Verified ' : 'Built ') +
      total((b) => b.models.length) +
      ' models for ' +
      pack.bodies.length +
      ' bodies and ' +
      total((b) => b.variantIds.length) +
      ' stock designs.\n',
  );
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      String(error instanceof Error ? error.stack : error) + '\n',
    );
    process.exitCode = 1;
  });
