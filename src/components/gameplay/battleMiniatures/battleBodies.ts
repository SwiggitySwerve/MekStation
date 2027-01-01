/** The three ways the battle map builds a body from its loaded surfaces: with
 * its own connection points, with separate weapon models, or as a print.
 * Bodies that support damage retain their surfaces for later section loss.
 * @spec docs/miniature-weapon-mounts.md
 */
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { IMiniatureAsset, IMountBodyFiles } from '../miniatureAssets/pack';
import type { IChassisHardpointTable } from '../miniatureHierarchy/hardpoints';
import type { IFittedBody } from '../miniatureSwaps/fittedBody';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';
import type { IBattleMiniature } from './types';

import { assembleCustomMount } from '../miniatureAssets/assembleCustomMount';
import { partsFromSurfaces } from '../miniatureAssets/decode';
import { loadLiveBody } from '../miniatureAssets/liveBody';
import { loadAssetSurfaces } from '../miniatureAssets/load';
import { PREPARED_HARDPOINTS } from '../miniatureHierarchy/preparedHardpointRegistry';
import { unarmedBodyCuts } from '../miniatureHierarchy/unarmedBodyCuts';
import { assembleFitted } from '../miniatureSwaps/assembleFitted';
import { loadFitter } from '../miniatureSwaps/fitter';
import { loadFitted } from '../miniatureSwaps/loadFitted';
import { boardScale } from './boardScale';
import { fillMountTonnage } from './mountLoadout';
import { registerArtistSurfaces } from './omittedParts';

export async function loadBareBodyAssembly(
  bareBody: IMountBodyFiles,
  loadoutFor: (
    table: IChassisHardpointTable,
  ) =>
    | readonly IMiniatureMount[]
    | Promise<readonly IMiniatureMount[] | undefined>,
  tonnage: number,
  signal: AbortSignal,
  onModelUnavailable?: () => void,
): Promise<IBattleMiniature['parts'] | undefined> {
  try {
    const live = await loadLiveBody(bareBody, 'board', signal);
    if (signal.aborted || !live) return;
    const { surfaces: bodySurfaces, table } = live;
    const loadout = await loadoutFor(table);
    if (signal.aborted || !loadout) return;
    // One list for the intact body and every later section loss.
    const weighed = await fillMountTonnage(table, loadout);
    if (signal.aborted) return;
    const assembled = assembleCustomMount({
      assetId: bareBody.id,
      level: 'board',
      bodySurfaces,
      table,
      loadout: weighed,
      tonnage,
    });
    return registerArtistSurfaces(boardScale(assembled.parts, tonnage), {
      kind: 'custom',
      assetId: bareBody.id,
      bodySurfaces,
      table,
      loadout: weighed,
      tonnage,
    });
  } catch {
    if (signal.aborted) return;
    onModelUnavailable?.();
    logger.warn(
      'Could not load the bare artist body. Using the stock miniature.',
    );
    return;
  }
}

/** An unarmed body with the separate weapon models of this loadout. */
export async function loadFittedBody(
  { asset }: IFittedBody,
  mounts: () =>
    | readonly IMiniatureMount[]
    | Promise<readonly IMiniatureMount[] | undefined>,
  tonnage: number,
  shapes: IBodyRequest['weaponShapes'],
  signal: AbortSignal,
  onModelUnavailable?: () => void,
): Promise<IBattleMiniature['parts'] | undefined> {
  try {
    const [fitBody, loadout] = await Promise.all([
      loadFitter(asset.id),
      mounts(),
    ]);
    if (signal.aborted || !loadout) return;
    const fit = fitBody(loadout, tonnage, shapes);
    const loaded = await loadFitted(asset, fit, 'board', signal);
    if (signal.aborted || !loaded) return;
    const sectionCuts = unarmedBodyCuts(asset.id);
    const source = { assetId: asset.id, fit, sectionCuts, ...loaded };
    return registerArtistSurfaces(boardScale(assembleFitted(source), tonnage), {
      kind: 'fitted',
      ...source,
      tonnage,
    });
  } catch {
    if (signal.aborted) return;
    onModelUnavailable?.();
    logger.warn(
      'Could not load the weapons of a miniature. Showing it without them.',
    );
    return;
  }
}

export async function loadSegmentedAsset(
  asset: IMiniatureAsset,
  tonnage: number,
  configuration: MechConfiguration,
  signal: AbortSignal,
  onModelUnavailable?: () => void,
  warning?: string,
): Promise<IBattleMiniature['parts'] | undefined> {
  try {
    const rawSurfaces = await loadAssetSurfaces(asset, 'board', signal);
    if (signal.aborted || !rawSurfaces) return;
    const parts = boardScale(partsFromSurfaces(asset.id, rawSurfaces), tonnage);
    const baseId = asset.mountTrial?.baseId ?? asset.id;
    const sectionCuts =
      PREPARED_HARDPOINTS.table(baseId)?.sectionCuts ?? unarmedBodyCuts(baseId);
    // The guessed planes fit only bipeds. Leave a different print intact
    // unless it has measured cuts of its own.
    if (configuration !== MechConfiguration.BIPED && !sectionCuts?.length)
      return parts;
    return registerArtistSurfaces(parts, {
      kind: 'surfaces',
      assetId: asset.id,
      surfaces: rawSurfaces,
      sectionCuts,
      tonnage,
    });
  } catch {
    if (signal.aborted) return;
    onModelUnavailable?.();
    logger.warn(
      warning ??
        'Could not load the artist miniature. Using the tactical token.',
    );
    return;
  }
}
