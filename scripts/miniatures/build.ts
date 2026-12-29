/**
 * Build the same-origin GLB pack using only local, hash-pinned STL inputs.
 * No network, artist scripts, archive extraction or changes to unit data.
 * With `--models` only the named models are converted and every other entry
 * is taken from the installed manifest.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

import { stockArmor } from './bodies/stockArmor';
import { prepareSculpture, readStl, TRIANGLE_TARGETS } from './convert';
import { digest, hash } from './digest';
import { encodeMiniature } from './encode';
import { addToPack, checkPack, writePack, type Save } from './output';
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

/** The credit written into a model's files. `sentence` is the one about
 * adaptations at the time of that build. */
function fileCredit(
  source: IMiniatureCredit,
  originals: readonly string[],
  sentence = changes,
): string {
  const { title, author, originalAuthor, listing, license } = source;
  // MekStation's own work is no adaptation: its note says whose it is.
  const last = author === 'MekStation' ? source.note : sentence;
  if (!last) throw Error('MekStation’s own work needs a note: ' + title);
  return [
    title,
    author,
    ...(originalAuthor ? ['after a design by ' + originalAuthor] : []),
    ...originals,
    listing,
    source.licenseCovers === 'changes'
      ? license + ' for MekStation’s changes only'
      : license,
    last,
  ].join(' | ');
}

const originalsOf = (model: {
  readonly original: string;
  readonly attachment?: { readonly original: string };
}) => [
  model.original,
  ...(model.attachment ? [model.attachment.original] : []),
];

/**
 * The installed entry of a model which is not converted again. Refused unless
 * these say what the recipe says: the name, the hashes of the source file and
 * its second part, the source, the design, whether it is modelled without
 * guns, and the credit written into its files. The manifest does not record
 * the treatment, `yUp` or the offset of a second part, so a change to one of
 * those is not noticed: name such a model in --models.
 */
function keptModel(
  pack: IMiniaturePack,
  installed: ReadonlyMap<string, IMiniatureAsset>,
  row: IRecipe,
  entry: IRecipe['models'][number],
): IMiniatureAsset {
  const asset = installed.get(entry.id);
  const credit = asset && pack.sources[asset.source];
  if (
    !asset ||
    !credit ||
    asset.sourceHash !== entry.sha256 ||
    asset.armorHash !== entry.stockArmor ||
    asset.attachment?.sha256 !== entry.attachment?.sha256 ||
    asset.source !== row.sourceId ||
    asset.name !== entry.name ||
    asset.designId !== entry.designId ||
    asset.unarmed !== entry.bare ||
    fileCredit(credit, originalsOf(asset), pack.changes) !==
      fileCredit(row.source, originalsOf(entry))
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
  const credit = fileCredit(row.source, originalsOf(entry));
  const armor = entry.stockArmor
    ? stockArmor(
        files.get(sourceHash)!,
        entry.stockArmor,
        id,
        sourceHash,
        raw,
        treatment,
      )
    : undefined;
  const levelFiles = async (level: MiniatureLevel) => {
    const identity = { id, sourceHash, level };
    const geometry = armor
      ? armor.surfaces(level)
      : await prepareSculpture(raw, treatment, TRIANGLE_TARGETS[level]);
    const glb = encodeMiniature(geometry, {
      ...identity,
      credit,
      ...(armor && level === 'board' ? { points: armor.damage } : {}),
    });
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
    ...(entry.stockArmor ? { armorHash: entry.stockArmor } : {}),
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
  // Every model kept from the installed manifest is checked before the first
  // conversion, so that a refused build writes nothing.
  const kept = new Map<string, IMiniatureAsset>();
  for (const row of recipes)
    for (const model of row.models)
      if (partial && !wanted(model.id))
        kept.set(model.id, keptModel(partial.installed, installed, row, model));
  const files = sourceIndex(paths, recipes, wanted);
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
      ...emptyRosters(variantIds!),
      defaultModel: recipes.find(
        (r) => r.referenceId === referenceId && r.default,
      )!.default!,
      models: [] as IMiniatureAsset[],
    };
    for (const model of row.models) {
      const unchanged = kept.get(model.id);
      if (unchanged) {
        body.models.push(unchanged);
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

/** Builds into `root`. A partial build adds to the folder; a full one replaces
 * it. A failed conversion or check leaves the folder as it was. After a disk
 * error while a partial build moves its finished files in, run the same
 * command again. */
export async function buildInto(
  root: string,
  paths: readonly string[],
  partial?: IPartialBuild,
) {
  return partial
    ? addToPack(root, (save) => build(paths, save, partial))
    : writePack(root, (save) => build(paths, save));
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
  const pack = check
    ? await build(positionals, checkPack(root), partial)
    : await buildInto(root, positionals, partial);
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
