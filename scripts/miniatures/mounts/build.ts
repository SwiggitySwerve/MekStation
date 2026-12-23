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
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import {
  assetFile,
  mountPartFile,
  type IAssetDigest,
  type IMiniatureAsset,
  type IMountBodyFiles,
  type IMountBodyLevel,
  type IMountParts,
  type IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';
import { encodePieceLibrary } from '@/components/gameplay/miniatureAssets/pieceLibrary';

import { digest, hash } from '../digest';
import { checkPack, writePack, type Save } from '../output';
import { thumbnail } from '../preview';
import {
  encodeLevel,
  joinSeatPieces,
  keyedSeatPieces,
  mountCredit,
  placeSeatPieces,
  prepareLevel,
  stripSource,
  type IEncodedLevel,
  type IKeyedPiece,
  type IPlacedPiecesSeat,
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
import { LEVELS, merge, MountLevel } from './geometry';
import { loadSource, type ILoadedSource } from './source';

export const INSTALLED_PACK = resolve('public/miniature-mounts');

export interface IOptions {
  readonly stores: readonly string[];
  readonly bodies: readonly string[];
  readonly draft: boolean;
  readonly parts?: boolean;
}

type IMountAsset = IMiniatureAsset & { mountTrial: IMountTrial };

/** Refuse an approval label that would collide with a prepared body file name. */
export function assertValidApprovalLabel(bodyId: string, label: string): void {
  if (label === 'bare' || label.startsWith('bare-'))
    throw Error(
      bodyId +
        ': approval label "' +
        label +
        '" collides with the prepared body file name',
    );
}

function sameTypedArray(
  a: Float32Array | Uint32Array | Uint16Array,
  b: Float32Array | Uint32Array | Uint16Array,
): boolean {
  if (a.constructor !== b.constructor || a.byteLength !== b.byteLength)
    return false;
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
    Buffer.from(b.buffer, b.byteOffset, b.byteLength),
  );
}

function samePieceSurfaces(
  a: readonly IMiniatureSurface[],
  b: readonly IMiniatureSurface[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].group !== b[i].group ||
      a[i].material !== b[i].material ||
      !sameTypedArray(a[i].positions, b[i].positions) ||
      !sameTypedArray(a[i].normals, b[i].normals) ||
      !sameTypedArray(a[i].indices, b[i].indices)
    )
      return false;
  }
  return true;
}

/** Deduplicate keyed pieces across assemblies on one prepared body and level,
 * preserving first-seen order and asserting that any repeated key has
 * byte-identical surfaces. */
export function collectPieceLibrary(
  bodyId: string,
  level: MountLevel,
  assemblyPieces: readonly (readonly IKeyedPiece[])[],
): IKeyedPiece[] {
  const byKey = new Map<string, readonly IMiniatureSurface[]>();
  const ordered: IKeyedPiece[] = [];
  for (const pieces of assemblyPieces) {
    for (const piece of pieces) {
      const existing = byKey.get(piece.key);
      if (existing) {
        if (!samePieceSurfaces(existing, piece.surfaces))
          throw Error(
            bodyId +
              ' ' +
              level +
              ': repeated piece key ' +
              piece.key +
              ' has differing bytes',
          );
      } else {
        byKey.set(piece.key, piece.surfaces);
        ordered.push(piece);
      }
    }
  }
  return ordered;
}

/** The manifest record of one approved assembly. `depicted` and `parts`
 * appear only when present, so v1 entries keep their exact bytes. */
export function mountTrialEntry(
  approval: IApproval,
  baseId: string,
  assembly: IAssembly,
  parts?: IMountParts,
): IMountTrial {
  return {
    stockId: approval.stockId,
    baseId,
    rosterHash: approval.rosterHash,
    surfaceHashes: approval.surfaceHashes,
    ...(assembly.depicted ? { depicted: assembly.depicted } : {}),
    ...(parts ? { parts } : {}),
  };
}

/** Prepared body asset id for one preparation key. Plain preparation uses
 * `<assetPrefix>-bare`; seat-scoped preparations append their slugified key. */
export function preparedBodyId(assetPrefix: string, prepKey: string): string {
  return prepKey
    ? assetPrefix + '-bare-' + prepKey.replace(/\+/g, '-')
    : assetPrefix + '-bare';
}

/** Package one prepared body's bare GLBs and deduplicated MKPL piece libraries
 * across both detail levels. Pure helper used by `--parts` and unit tests. */
export function buildPreparedBodyArtifacts(input: {
  readonly bodyId: string;
  readonly baseId: string;
  readonly bare: Readonly<
    Record<
      MountLevel,
      {
        readonly bytes: Buffer;
        readonly base: readonly IMiniatureSurface[];
        readonly sourceHash: string;
      }
    >
  >;
  readonly assemblies: readonly {
    readonly id: string;
    readonly pieces: Readonly<Record<MountLevel, readonly IKeyedPiece[]>>;
  }[];
}): {
  readonly mountBody: IMountBodyFiles;
  readonly files: readonly { readonly name: string; readonly data: Buffer }[];
  readonly partsById: Readonly<Record<string, IMountParts>>;
} {
  const files: { name: string; data: Buffer }[] = [];
  const bareLevels: Partial<Record<MountLevel, IMountBodyLevel>> = {};
  const libraryDigests: Partial<Record<MountLevel, IAssetDigest>> = {};
  const partsById: Record<string, IMountParts> = {};

  for (const level of LEVELS) {
    const bare = input.bare[level];
    const bareFile = mountPartFile(input.bodyId, level);
    files.push({ name: bareFile, data: bare.bytes });
    bareLevels[level] = {
      sha256: hash(bare.bytes),
      bytes: bare.bytes.length,
      surfaceHash: bare.sourceHash,
    };

    const bodyOrder = merge(bare.base).map((s) => s.group + '/' + s.material);
    const collected = collectPieceLibrary(
      input.bodyId,
      level,
      input.assemblies.map((a) => a.pieces[level]),
    );
    const libBytes = Buffer.from(
      encodePieceLibrary({
        bodyId: input.bodyId,
        level,
        bodyOrder,
        pieces: collected,
      }),
    );
    const libKind = level === MountLevel.Board ? 'boardPieces' : 'studioPieces';
    files.push({
      name: mountPartFile(input.bodyId, libKind),
      data: libBytes,
    });
    libraryDigests[level] = {
      sha256: hash(libBytes),
      bytes: libBytes.length,
    };
  }

  for (const assembly of input.assemblies) {
    const boardKeys = assembly.pieces[MountLevel.Board].map((p) => p.key);
    const studioKeys = assembly.pieces[MountLevel.Studio].map((p) => p.key);
    if (!isDeepStrictEqual(boardKeys, studioKeys))
      throw Error(
        assembly.id +
          ': board and studio piece key lists differ (' +
          boardKeys.join(', ') +
          ' vs ' +
          studioKeys.join(', ') +
          ')',
      );
    partsById[assembly.id] = { body: input.bodyId, pieces: boardKeys };
  }

  return {
    mountBody: {
      id: input.bodyId,
      baseId: input.baseId,
      board: bareLevels[MountLevel.Board]!,
      studio: bareLevels[MountLevel.Studio]!,
      boardPieces: libraryDigests[MountLevel.Board]!,
      studioPieces: libraryDigests[MountLevel.Studio]!,
    },
    files,
    partsById,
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
): { placed: IPlacedSeat[]; seats: IPlacedPiecesSeat[]; problems: string[] } {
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
  return { placed: seats.map(joinSeatPieces), seats, problems };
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
): Promise<{
  models: IMountAsset[];
  drafts: IApproval[];
  mountBodies: IMountBodyFiles[];
}> {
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
  for (const target of targets) assertValidApprovalLabel(body.id, target.label);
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
  const bareByPrep = new Map<
    string,
    Partial<
      Record<
        MountLevel,
        {
          bytes: Buffer;
          base: readonly IMiniatureSurface[];
          sourceHash: string;
        }
      >
    >
  >();
  const piecesByPrep = new Map<
    string,
    Map<string, Partial<Record<MountLevel, readonly IKeyedPiece[]>>>
  >();
  let contacts = 0;
  for (const level of LEVELS) {
    const bodies = new Map<string, IPreparedLevel>();
    for (const [key, indices] of stripped)
      bodies.set(key, await prepareLevel(recipe, source, indices, level));
    const bare = encodeLevel(
      preparedBodyId(body.assetPrefix, ''),
      mountCredit(recipe, source, 'bare'),
      bodies.get('')!,
      [],
    );
    if (bare.info.sha256 !== body.prepared[level])
      fail(
        body.id + ' prepared ' + level + ' body changed: ' + bare.info.sha256,
      );
    if (options.parts) {
      bareByPrep.set('', {
        ...(bareByPrep.get('') ?? {}),
        [level]: {
          bytes: bare.bytes,
          base: bodies.get('')!.base,
          sourceHash: bare.sourceHash,
        },
      });
    }
    for (const target of targets) {
      const assembly = recipe.assemblies.find((a) => a.id === target.assembly)!;
      const id = assetId(recipe, target.label);
      const prepKey = assemblyPreparation(recipe, assembly).key;
      const prepared = bodies.get(prepKey)!;
      if (options.parts && prepKey && !bareByPrep.get(prepKey)?.[level]) {
        const prepBare = encodeLevel(
          preparedBodyId(body.assetPrefix, prepKey),
          mountCredit(recipe, source, 'bare-' + prepKey),
          prepared,
          [],
        );
        bareByPrep.set(prepKey, {
          ...(bareByPrep.get(prepKey) ?? {}),
          [level]: {
            bytes: prepBare.bytes,
            base: prepared.base,
            sourceHash: prepBare.sourceHash,
          },
        });
      }
      const {
        placed,
        seats,
        problems: unconnected,
      } = placeConnected(recipe, prepared, source, assembly, id + ' ' + level);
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
      if (options.parts) {
        let prepAssemblies = piecesByPrep.get(prepKey);
        if (!prepAssemblies) {
          prepAssemblies = new Map();
          piecesByPrep.set(prepKey, prepAssemblies);
        }
        const entry = prepAssemblies.get(id) ?? {};
        entry[level] = keyedSeatPieces(recipe, seats);
        prepAssemblies.set(id, entry);
      } else {
        save(assetFile(id, level), encoded.bytes);
      }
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
  const mountBodies: IMountBodyFiles[] = [];
  const partsById: Record<string, IMountParts> = {};
  if (options.parts) {
    for (const [prepKey, assemblyMap] of piecesByPrep) {
      const bodyId = preparedBodyId(body.assetPrefix, prepKey);
      const bare = bareByPrep.get(prepKey) as Record<
        MountLevel,
        {
          bytes: Buffer;
          base: readonly IMiniatureSurface[];
          sourceHash: string;
        }
      >;
      const artifacts = buildPreparedBodyArtifacts({
        bodyId,
        baseId: body.id,
        bare,
        assemblies: [...assemblyMap].map(([id, pieces]) => ({
          id,
          pieces: pieces as Record<MountLevel, readonly IKeyedPiece[]>,
        })),
      });
      for (const file of artifacts.files) save(file.name, file.data);
      mountBodies.push(artifacts.mountBody);
      Object.assign(partsById, artifacts.partsById);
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
      mountTrial: mountTrialEntry(
        computed,
        body.id,
        assembly,
        options.parts ? partsById[id] : undefined,
      ),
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
  return { models, drafts, mountBodies };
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
  mountBodies: IMountBodyFiles[];
  drafts: Record<string, IApproval[]>;
  complete: boolean;
}> {
  const all = readBodyRecipes(undefined, options.draft);
  for (const id of options.bodies)
    if (!all.some((r) => r.body.id === id)) throw Error('Unknown body ' + id);
  const recipes = options.bodies.length
    ? all.filter((r) => options.bodies.includes(r.body.id))
    : all;
  // Only a pack with bare bodies draws guns at table size on them. It is the
  // one way a body reaches the game's own assembly.
  if (options.parts) {
    const { MISSING_LIST, packGapErrors, readMissingList } =
      await import('../weaponSizeCheck');
    const refused = packGapErrors(
      recipes.map((r) => r.body.id),
      readMissingList(JSON.parse(readFileSync(MISSING_LIST, 'utf8'))),
    );
    if (refused.length)
      throw Error('Not ready for a pack:\n' + refused.join('\n'));
  }
  const models: IMountAsset[] = [];
  const mountBodies: IMountBodyFiles[] = [];
  const drafts: Record<string, IApproval[]> = {};
  for (const recipe of recipes) {
    const result = await buildBody(recipe, options, save, log);
    models.push(...result.models);
    mountBodies.push(...result.mountBodies);
    drafts[recipe.body.id] = result.drafts;
  }
  const complete = recipes.length === all.length || options.draft;
  if (complete)
    save(
      'manifest.json',
      Buffer.from(
        JSON.stringify(
          options.parts
            ? { version: 2, mountBodies, models }
            : { version: 1, models },
          null,
          2,
        ) + '\n',
      ),
    );
  return { models, mountBodies, drafts, complete };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      check: { type: 'boolean', default: false },
      draft: { type: 'boolean', default: false },
      out: { type: 'string' },
      parts: { type: 'string' },
      body: { type: 'string', multiple: true, default: [] },
    },
  });
  if (!positionals.length)
    throw Error(
      'Pass the local print directories. Add --check to compare without writing.',
    );
  const partsMode = values.parts !== undefined;
  if (partsMode && (values.draft || values.out))
    throw Error(
      '--parts takes its own staging directory; omit --draft and --out.',
    );
  const root = resolve(values.parts ?? values.out ?? INSTALLED_PACK);
  if (partsMode && root === INSTALLED_PACK)
    throw Error(
      '--parts writes only to a staging directory and cannot overwrite ' +
        INSTALLED_PACK,
    );
  const options: IOptions = {
    stores: positionals,
    bodies: values.body,
    draft: values.draft,
    parts: partsMode,
  };
  if (values.draft && (values.check || root === INSTALLED_PACK || !values.out))
    throw Error(
      'A draft needs its own --out directory and cannot be checked or installed.',
    );
  if (!values.draft && !values.check && !partsMode && values.body.length)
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
    (values.check
      ? 'Verified '
      : values.draft || partsMode
        ? 'Staged '
        : 'Built ') +
      (partsMode
        ? result.mountBodies.length * 2 +
          ' bodies, ' +
          result.mountBodies.length * 2 +
          ' piece libraries, ' +
          result.models.length +
          ' mounts, '
        : result.models.length * 2 + ' GLBs, ') +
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
