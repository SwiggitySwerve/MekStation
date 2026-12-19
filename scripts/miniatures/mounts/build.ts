/**
 * Build the weapon-mount pack from body recipes and local, hash-pinned
 * prints. No study archive, network or artist code.
 *
 *   build.ts --check <prints…>            rebuild in memory, compare every byte
 *   build.ts <prints…>                    rebuild and replace the installed pack
 *   build.ts --draft --out <dir> <prints…> stage unreviewed output for review
 *   --body <id>                           limit to one body (repeatable)
 *
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import {
  assetFile,
  type IMiniatureAsset,
  type IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';

import { checkPack, writePack, type Save } from '../output';
import { digest, thumbnail } from '../preview';
import {
  encodeLevel,
  joinSeatPieces,
  mountCredit,
  placeSeatPieces,
  prepareLevel,
  stripSource,
  type IEncodedLevel,
  type IPlacedSeat,
  type IPreparedLevel,
} from './assemble';
import { measureSeatAttachment, type IPieceAttachment } from './attachment';
import { assetId, readBodyRecipes } from './bodies';
import {
  sourceErrors,
  stockErrors,
  stockRoster,
  sweptSeats,
  type IStockRoster,
} from './checks';
import {
  assemblyPreparation,
  bodyPreparation,
  distinctPreparations,
  placementDigest,
  resolvePlacements,
  type IApproval,
  type IAssembly,
  type IMountRecipe,
} from './contract';
import { LEVELS, MountLevel } from './geometry';
import { loadSource, type ILoadedSource } from './source';

export const INSTALLED_PACK = resolve('public/miniature-mounts');

export interface IOptions {
  readonly stores: readonly string[];
  readonly bodies: readonly string[];
  readonly draft: boolean;
}

type IMountAsset = IMiniatureAsset & { mountTrial: IMountTrial };

/** The manifest record of one approved assembly. `depicted` appears only
 * when the assembly lists it, so earlier entries keep their bytes. */
export function mountTrialEntry(
  approval: IApproval,
  baseId: string,
  assembly: IAssembly,
): IMountTrial {
  return {
    stockId: approval.stockId,
    baseId,
    rosterHash: approval.rosterHash,
    surfaceHashes: approval.surfaceHashes,
    ...(assembly.depicted ? { depicted: assembly.depicted } : {}),
  };
}

/** Place an assembly on one prepared level and report each seat holding a
 * piece that is not connected. Every placed piece must meet its declared
 * parent (a bracket child its bracket; the occupant and the seat's fixtures
 * the seat's support shell and pose group, or a fixture that does) and that
 * parent must be connected in turn. A neighbouring piece never stands in for
 * the parent, so a weapon moved clear of its housing fails even while the
 * housing holds the seat. `name` prefixes every problem line. */
export function placeConnected(
  recipe: IMountRecipe,
  prepared: IPreparedLevel,
  source: ILoadedSource,
  assembly: IAssembly,
  name: string,
): { placed: IPlacedSeat[]; problems: string[] } {
  const seats = placeSeatPieces(
    recipe,
    prepared,
    assembly.occupants,
    assembly.cleared,
  );
  const problems: string[] = [];
  for (const seat of seats) {
    const reading = measureSeatAttachment(prepared, source, seat);
    if (!reading.connected)
      problems.push(
        name +
          ' seat ' +
          seat.seat.id +
          ' has unconnected pieces: ' +
          reading.pieces
            .filter((piece) => !piece.connected)
            .map(unconnectedPiece)
            .join('; '),
      );
  }
  return { placed: seats.map(joinSeatPieces), problems };
}

function unconnectedPiece(piece: IPieceAttachment): string {
  if (!piece.parent)
    return (
      piece.path + ' lacks support contact ' + JSON.stringify(piece.support)
    );
  return (
    piece.path +
    (piece.meets ? ' sits on unconnected ' : ' does not meet ') +
    piece.parent
  );
}

/** Build one body's approved (or, as a draft, all) assemblies. */
export async function buildBody(
  recipe: IMountRecipe,
  options: IOptions,
  save: Save,
  log: (line: string) => void,
): Promise<{ models: IMountAsset[]; drafts: IApproval[] }> {
  const { body } = recipe;
  const problems: string[] = [];
  const fail = (message: string) => {
    if (options.draft) problems.push(message);
    else throw Error(message);
  };
  const identity = sourceErrors(recipe);
  if (identity.length) throw Error(identity.join('\n'));
  const source = loadSource(body.source.modelId, options.stores);
  const gallery = modelBody(
    recipe.assemblies[0].stockId,
    body.tonnage,
    body.referenceId,
  )?.models.find((m) => m.id === body.id);
  if (!gallery) throw Error('Body ' + body.id + ' is not in the gallery');
  const targets = options.draft
    ? recipe.assemblies.map(
        (a) =>
          recipe.approvals.find((p) => p.assembly === a.id) ?? {
            assembly: a.id,
            label: a.id,
            name: a.id,
          },
      )
    : recipe.approvals;
  // The plain body (for its pinned digest) and each seat-scoped preparation,
  // stripped once and shared by every assembly that needs it.
  const preparations = new Map([
    ['', bodyPreparation(recipe)],
    ...distinctPreparations(
      recipe,
      targets.map((t) => recipe.assemblies.find((a) => a.id === t.assembly)!),
    ),
  ]);
  const stripped = new Map(
    [...preparations].map(([key, p]) => [key, stripSource(recipe, source, p)]),
  );
  const rosters = new Map<string, IStockRoster>();
  for (const a of recipe.assemblies) {
    const roster = await stockRoster(a.stockId, body.tonnage);
    const errors = stockErrors(recipe, a, roster);
    if (errors.length) fail(errors.join('\n'));
    rosters.set(a.id, roster);
  }
  const results = new Map<string, Partial<Record<MountLevel, IEncodedLevel>>>();
  let contacts = 0;
  for (const level of LEVELS) {
    const bodies = new Map<string, IPreparedLevel>();
    for (const [key, indices] of stripped)
      bodies.set(key, await prepareLevel(recipe, source, indices, level));
    const bare = encodeLevel(
      body.assetPrefix + '-bare',
      mountCredit(recipe, source, 'bare'),
      bodies.get('')!,
      [],
    );
    if (bare.info.sha256 !== body.prepared[level])
      fail(
        body.id + ' prepared ' + level + ' body changed: ' + bare.info.sha256,
      );
    for (const target of targets) {
      const assembly = recipe.assemblies.find((a) => a.id === target.assembly)!;
      const id = assetId(recipe, target.label);
      const prepared = bodies.get(assemblyPreparation(recipe, assembly).key)!;
      const { placed, problems: unconnected } = placeConnected(
        recipe,
        prepared,
        source,
        assembly,
        id + ' ' + level,
      );
      for (const problem of unconnected) fail(problem);
      contacts += placed.length;
      const swept = new Map<string, number[]>();
      for (const s of sweptSeats(prepared, placed))
        swept.set(s.seat, [...(swept.get(s.seat) ?? []), s.twistSteps]);
      for (const [seat, steps] of swept)
        fail(
          id +
            ' ' +
            level +
            ' leg seat ' +
            seat +
            ' meets the turning upper body at twist steps ' +
            steps.join(', '),
        );
      const encoded = encodeLevel(
        id,
        mountCredit(recipe, source, target.label),
        prepared,
        placed,
      );
      save(assetFile(id, level), encoded.bytes);
      const entry = results.get(id) ?? {};
      entry[level] = encoded;
      results.set(id, entry);
      log(
        id +
          ' ' +
          level +
          ' ' +
          encoded.info.triangles +
          ' triangles ' +
          encoded.info.sha256,
      );
    }
  }
  const models: IMountAsset[] = [];
  const drafts: IApproval[] = [];
  for (const target of targets) {
    const assembly = recipe.assemblies.find((a) => a.id === target.assembly)!;
    const id = assetId(recipe, target.label);
    const { board, studio } = results.get(id) as Record<
      MountLevel,
      IEncodedLevel
    >;
    const preview = await thumbnail(studio.parts);
    save(assetFile(id, 'thumbnail'), preview);
    const computed: IApproval = {
      assembly: assembly.id,
      assemblyRevision: assembly.revision,
      label: target.label,
      name: target.name,
      stockId: assembly.stockId,
      rosterHash: rosters.get(assembly.id)!.rosterHash,
      placements: placementDigest(resolvePlacements(recipe, assembly)),
      surfaceHashes: { board: board.sourceHash, studio: studio.sourceHash },
      board: board.info,
      studio: studio.info,
      thumbnail: digest(preview),
    };
    const approved = recipe.approvals.find((p) => p.assembly === assembly.id);
    if (!approved || !isDeepStrictEqual(approved, computed))
      fail(id + ' differs from its approval: ' + JSON.stringify(computed));
    drafts.push(computed);
    models.push({
      id,
      name: computed.name,
      source: gallery.source,
      sourceHash: gallery.sourceHash,
      original: gallery.original,
      mountTrial: mountTrialEntry(computed, body.id, assembly),
      board: computed.board,
      studio: computed.studio,
      thumbnail: computed.thumbnail,
    });
  }
  log(
    body.id +
      ': ' +
      targets.length +
      ' assemblies, ' +
      contacts +
      ' contact checks',
  );
  if (problems.length)
    log('Needs review before approval:\n' + problems.join('\n'));
  return { models, drafts };
}

/** Rebuild the selected bodies. The installed manifest lists the complete
 * pack, so a partial check skips it. A draft always stages a manifest of
 * what it built. */
export async function buildMounts(
  options: IOptions,
  save: Save,
  log = (line: string) => {
    process.stdout.write(line + '\n');
  },
): Promise<{
  models: IMountAsset[];
  drafts: Record<string, IApproval[]>;
  complete: boolean;
}> {
  const all = readBodyRecipes(undefined, options.draft);
  for (const id of options.bodies)
    if (!all.some((r) => r.body.id === id)) throw Error('Unknown body ' + id);
  const recipes = options.bodies.length
    ? all.filter((r) => options.bodies.includes(r.body.id))
    : all;
  const models: IMountAsset[] = [];
  const drafts: Record<string, IApproval[]> = {};
  for (const recipe of recipes) {
    const result = await buildBody(recipe, options, save, log);
    models.push(...result.models);
    drafts[recipe.body.id] = result.drafts;
  }
  const complete = recipes.length === all.length || options.draft;
  if (complete)
    save(
      'manifest.json',
      Buffer.from(JSON.stringify({ version: 1, models }, null, 2) + '\n'),
    );
  return { models, drafts, complete };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      check: { type: 'boolean', default: false },
      draft: { type: 'boolean', default: false },
      out: { type: 'string' },
      body: { type: 'string', multiple: true, default: [] },
    },
  });
  if (!positionals.length)
    throw Error(
      'Pass the local print directories. Add --check to compare without writing.',
    );
  const root = resolve(values.out ?? INSTALLED_PACK);
  const options: IOptions = {
    stores: positionals,
    bodies: values.body,
    draft: values.draft,
  };
  if (values.draft && (values.check || root === INSTALLED_PACK || !values.out))
    throw Error(
      'A draft needs its own --out directory and cannot be checked or installed.',
    );
  if (!values.draft && !values.check && values.body.length)
    throw Error(
      'Installing replaces the whole pack. Omit --body, or use --check or --draft.',
    );
  const result = values.check
    ? await buildMounts(options, checkPack(root))
    : await writePack(root, (save) => buildMounts(options, save));
  // The computed approval records, ready to paste into a recipe after review.
  if (values.draft)
    process.stdout.write(JSON.stringify(result.drafts, null, 2) + '\n');
  process.stdout.write(
    (values.check ? 'Verified ' : values.draft ? 'Staged ' : 'Built ') +
      result.models.length * 2 +
      ' GLBs, ' +
      result.models.length +
      ' previews' +
      (result.complete
        ? ' and manifest.json'
        : ' (manifest not compared: partial body selection)') +
      (values.check ? ' byte-identical to ' : ' in ') +
      root +
      '.\n',
  );
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      String(error instanceof Error ? error.stack : error) + '\n',
    );
    process.exitCode = 1;
  });
