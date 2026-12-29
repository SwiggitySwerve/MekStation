/**
 * A body on which the game draws the guns itself: a bare mesh and its
 * connection points. One path serves the stock versions, the custom loadouts
 * and a mech which lost a part. A gallery body carries the points of each
 * level in its own files. The older prepared bodies have one reviewed table
 * for both levels in the app.
 */
import type { IChassisHardpointTable } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureSurface, MiniatureLevel } from './format';
import type { IMiniatureBody, IMountBodyFiles } from './pack';

import { hardpointTableErrors } from '../miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '../miniatureHierarchy/preparedHardpointRegistry';
import { modelBody, mountBodyForBase } from './catalog';
import { automaticModel } from './gallery';
import { loadBody, loadBodySurfaces } from './load';

export interface ILiveBody {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly table: IChassisHardpointTable;
}

/** The body made from this print, if its connection points are known. */
export function liveBodyOfPrint(baseId: string): IMountBodyFiles | undefined {
  const body = mountBodyForBase(baseId);
  return body && (body.points || PREPARED_HARDPOINTS.table(baseId))
    ? body
    : undefined;
}

/** The body for the custom loadouts of a chassis: its default print's, else
 * that of another print, which the gallery takes where it holds guns better. */
export function liveBody(body: IMiniatureBody): IMountBodyFiles | undefined {
  for (const id of [body.defaultModel, ...body.models.map((m) => m.id)]) {
    const found = liveBodyOfPrint(id);
    if (found) return found;
  }
}

/** A shared armor default, a design-specific print or an explicit choice
 * takes priority over assembling a sibling print with stock equipment.
 * The older prepared bodies show their approved mounts, behind the player's
 * own switch. */
export function liveStockBody(
  designId: string,
  choice?: string,
  tonnage?: number,
  referenceId?: string,
): IMountBodyFiles | undefined {
  const body = modelBody(designId, tonnage, referenceId);
  if (!body || choice) return;
  const automatic = automaticModel(body, designId);
  if (automatic?.armorHash || automatic?.designId === designId) return;
  const live = liveBody(body);
  return live?.points ? live : undefined;
}

/** Loads a body and its points. Throws where the points are missing, broken
 * or those of another print. */
export async function loadLiveBody(
  body: IMountBodyFiles,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<ILiveBody | undefined> {
  if (!body.points) {
    const surfaces = await loadBodySurfaces(body, level, signal);
    const table = PREPARED_HARDPOINTS.table(body.baseId);
    return surfaces && table && { surfaces, table };
  }
  const loaded = await loadBody(body, level, signal);
  if (!loaded) return;
  const table = loaded.points as IChassisHardpointTable;
  const errors = hardpointTableErrors(table);
  if (errors.length || table.chassisId !== body.baseId)
    throw Error(
      'Wrong connection points in ' + body.id + ': ' + errors.join('; '),
    );
  return { surfaces: loaded.surfaces, table };
}
