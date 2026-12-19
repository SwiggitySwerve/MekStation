/**
 * Pure runtime assembler for prepared weapon mounts. Reorders decoded bare body
 * surfaces into the library's recorded bucket order, appends approved pieces in
 * placement order, merges per (group, material), and requires exact digest
 * parity before returning normalized authored parts.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IMiniatureSurface, MiniatureLevel } from './format';

import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { partsFromSurfaces } from './decode';
import { isForbiddenPieceMaterial, type IPieceLibrary } from './pieceLibrary';
import { merge, surfaceDigest } from './surfaces';

export enum AssemblyCheck {
  LEVEL = 'level',
  BODY_ORDER = 'body-order',
  UNKNOWN_PIECE = 'unknown-piece',
  MISSING_GROUP = 'missing-group',
  GLINT = 'glint',
  HELMET = 'helmet',
  DIGEST = 'digest',
}

export class MountAssemblyError extends Error {
  constructor(
    readonly mountId: string,
    readonly level: MiniatureLevel,
    readonly check: AssemblyCheck,
    message: string,
  ) {
    super(`${mountId} (${level}) [${check}]: ${message}`);
    this.name = 'MountAssemblyError';
  }
}

export interface IMountAssemblyInput {
  readonly mountId: string;
  readonly level: MiniatureLevel;
  readonly body: readonly IMiniatureSurface[];
  readonly library: IPieceLibrary;
  readonly pieces: readonly string[];
  readonly surfaceHash: string;
}

export function assembleMountSurfaces(
  input: IMountAssemblyInput,
): IMiniatureSurface[] {
  const { mountId, level, body, library, pieces, surfaceHash } = input;
  const fail = (check: AssemblyCheck, detail: string): never => {
    throw new MountAssemblyError(mountId, level, check, detail);
  };

  // 1. Check level
  if (library.level !== level) {
    fail(
      AssemblyCheck.LEVEL,
      `library level ${library.level} does not match ${level}`,
    );
  }

  // 2. Reorder body to library.bodyOrder (must be an exact permutation)
  const bodyByKey = new Map<string, IMiniatureSurface>();
  for (const surface of body) {
    const key = surface.group + '/' + surface.material;
    if (bodyByKey.has(key)) {
      fail(AssemblyCheck.BODY_ORDER, `duplicate body surface bucket ${key}`);
    }
    bodyByKey.set(key, surface);
  }
  if (library.bodyOrder.length !== bodyByKey.size) {
    fail(
      AssemblyCheck.BODY_ORDER,
      `bodyOrder length ${library.bodyOrder.length} does not match body bucket count ${bodyByKey.size}`,
    );
  }
  const orderedBody: IMiniatureSurface[] = [];
  const seenOrder = new Set<string>();
  for (const key of library.bodyOrder) {
    const surface = bodyByKey.get(key);
    if (!surface || seenOrder.has(key)) {
      fail(
        AssemblyCheck.BODY_ORDER,
        `bodyOrder key "${key}" is missing or duplicated`,
      );
    }
    seenOrder.add(key);
    orderedBody.push(surface!);
  }

  // 3. Resolve each approved piece key in placement order
  const resolvedPieceSurfaces: IMiniatureSurface[] = [];
  for (const key of pieces) {
    const pieceSurfaces = library.pieces.get(key);
    if (!pieceSurfaces) {
      fail(
        AssemblyCheck.UNKNOWN_PIECE,
        `unknown piece key "${key}" in library ${library.bodyId}`,
      );
    }
    for (const surface of pieceSurfaces!) {
      resolvedPieceSurfaces.push(surface);
    }
  }

  // 4. Reject pose groups absent from the body and forbidden piece materials
  // (Helmet at all levels, Glint at board level; studio Glint optics permitted).
  const bodyGroups = new Set(orderedBody.map((s) => s.group));
  for (const surface of resolvedPieceSurfaces) {
    if (!bodyGroups.has(surface.group)) {
      fail(
        AssemblyCheck.MISSING_GROUP,
        `piece surface uses group "${surface.group}" absent from body ${library.bodyId}`,
      );
    }
    if (isForbiddenPieceMaterial(surface.material, level)) {
      fail(
        surface.material === M.Helmet
          ? AssemblyCheck.HELMET
          : AssemblyCheck.GLINT,
        `piece surface in library ${library.bodyId} uses forbidden ${surface.material} material at ${level} level`,
      );
    }
  }

  // 5. Merge body followed by pieces in order
  const merged = merge([...orderedBody, ...resolvedPieceSurfaces]);

  // 6. Verify exact surface digest
  const actualHash = surfaceDigest(merged);
  if (actualHash !== surfaceHash) {
    fail(
      AssemblyCheck.DIGEST,
      `assembled surfaceDigest ${actualHash} does not match expected ${surfaceHash}`,
    );
  }

  return merged;
}

export function assembleMount(input: IMountAssemblyInput): IAuthoredPart[] {
  return partsFromSurfaces(input.mountId, assembleMountSurfaces(input));
}
