/** Visual fitting from an already authorized roster. Imported on demand.
 * Loads real artist models (or live v2 bare-body hot-swap assemblies) and
 * returns `undefined` when no artist model is available so battle views render
 * clean non-miniature tactical tokens instead of blocky procedural robots.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { getWeightClass } from '@/types/enums/WeightClass';
import { FiringArc } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';
import { logger } from '@/utils/logger';

import type { IMiniatureAsset, IMountBodyFiles } from '../miniatureAssets/pack';
import type { IChassisHardpointTable } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';
import type { IResolvedBody } from './resolveBody';
import type { IBattleMiniature } from './types';

import { assembleCustomMount } from '../miniatureAssets/assembleCustomMount';
import { modelBody, stockModel } from '../miniatureAssets/catalog';
import { customMountSeats } from '../miniatureAssets/customMountSeats';
import { partsFromSurfaces } from '../miniatureAssets/decode';
import { showsSplit } from '../miniatureAssets/gunBanks';
import {
  liveBody,
  liveBodyOfPrint,
  liveStockBody,
  loadLiveBody,
} from '../miniatureAssets/liveBody';
import { loadAssetSurfaces, loadModel } from '../miniatureAssets/load';
import { PREPARED_HARDPOINTS } from '../miniatureHierarchy/preparedHardpointRegistry';
import { modelConfiguration } from '../miniatureWorkshop/catalog';
import { loadStockMounts } from '../miniatureWorkshop/stockLoadout';
import { boardScale } from './boardScale';
import { fillMountTonnage, snapshotMounts } from './mountLoadout';
import {
  depictedFittingsShown,
  mountSignature,
  stockWeaponMatches,
  visualKey,
} from './mountTrialRoster';
import { registerArtistSurfaces } from './omittedParts';
import { recordedMounts } from './recordedFittings';
import { resolveBody, resolveCustomBody } from './resolveBody';

/** Split housings have only front and rear facings. An omitted arc can
 * come from stock, but a side arc or invalid value cannot confirm either. */
function canMatchSplit(arc: Weapons[number]['mountingArc']): boolean {
  return arc === undefined || arc === FiringArc.Front || arc === FiringArc.Rear;
}

/** A roster is an allow-list, not a reason to draw the rest of a catalog
 * entry. Match one disclosed weapon at a time. The loader can supply its
 * slot and (R) cell, never an extra gun or a missing location. */
export function rosterMounts(
  weapons: NonNullable<IBodyRequest['weapons']>,
  stock: readonly IMiniatureMount[],
  designId?: string,
): readonly IMiniatureMount[] {
  const remaining = [...stock];
  return weapons.flatMap(({ id, name, location: source, mountingArc }) => {
    const location = source && mapMechLocation(source);
    if (!location) return [];
    const key = visualKey(id, name, designId);
    const rear =
      mountingArc === undefined ? undefined : mountingArc === FiringArc.Rear;
    const index = remaining.findIndex(
      (m) =>
        (!m.splitSlots || canMatchSplit(mountingArc)) &&
        stockWeaponMatches(m, location, key) &&
        (rear === undefined || m.isRearMounted === rear),
    );
    if (index >= 0) return remaining.splice(index, 1);
    return [
      {
        instanceId: id,
        equipmentId: key === normalizeWeaponKey(name) ? name : key,
        name,
        location,
        isRearMounted: rear,
      },
    ];
  });
}

type Weapons = NonNullable<IBodyRequest['weapons']>;
type StockMounts = () => Promise<readonly IMiniatureMount[] | undefined>;

/** A prepared mount is one biped design's exact visible equipment. It may
 * load only when the viewer's rows carry the recorded signature, from given
 * arcs or the design's own stock facing, and every item it depicts is among
 * the fittings the viewer was shown. Geometry is never evidence. */
async function mountAccepted(
  asset: IMiniatureAsset,
  request: IBodyRequest,
  match: IResolvedBody,
  weapons: Weapons,
  stockMounts: StockMounts,
): Promise<boolean> {
  const trial = asset.mountTrial;
  if (
    !trial ||
    trial.stockId !== match.id ||
    (request.configuration !== undefined &&
      request.configuration !== MechConfiguration.BIPED) ||
    modelConfiguration(match.recipe.stance) !== MechConfiguration.BIPED ||
    !depictedFittingsShown(trial.depicted, request.fittings)
  )
    return false;
  const stock = weapons.some((row) => row.mountingArc === undefined)
    ? await stockMounts()
    : [];
  return (
    stock !== undefined &&
    mountSignature(weapons, stock, match.id) === trial.rosterHash
  );
}

async function loadBareBodyAssembly(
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

async function loadSegmentedAsset(
  asset: IMiniatureAsset,
  tonnage: number,
  signal: AbortSignal,
  onModelUnavailable?: () => void,
  warning?: string,
): Promise<IBattleMiniature['parts'] | undefined> {
  try {
    const rawSurfaces = await loadAssetSurfaces(asset, 'board', signal);
    if (signal.aborted || !rawSurfaces) return;
    const parts = boardScale(partsFromSurfaces(asset.id, rawSurfaces), tonnage);
    const baseId = asset.mountTrial?.baseId ?? asset.id;
    return registerArtistSurfaces(parts, {
      kind: 'surfaces',
      assetId: asset.id,
      surfaces: rawSurfaces,
      sectionCuts: PREPARED_HARDPOINTS.table(baseId)?.sectionCuts,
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

async function disclosedStockLoadout(
  request: IBodyRequest,
  match: IResolvedBody,
  table: IChassisHardpointTable,
  weapons: Weapons,
  stockMounts: StockMounts,
  signal: AbortSignal,
  onModelUnavailable?: () => void,
): Promise<readonly IMiniatureMount[] | undefined> {
  let stock: readonly IMiniatureMount[] = [];
  const needsFacing = weapons.some(
    (w) => w.location && w.mountingArc === undefined,
  );
  // An explicit arc tells us which way the gun fires, but not whether its
  // critical slots extend into a second section with a designated housing.
  const housings = customMountSeats(table).filter(
    (seat) =>
      seat.splitWith !== undefined &&
      weapons.some(
        (row) =>
          canMatchSplit(row.mountingArc) &&
          row.location &&
          mapMechLocation(row.location) === seat.splitWith,
      ),
  );
  if (needsFacing || housings.length) {
    const loaded = await stockMounts();
    if (loaded)
      stock = needsFacing
        ? loaded
        : loaded.filter((mount) =>
            housings.some((seat) => showsSplit(seat, mount)),
          );
    else
      logger.warn(
        'Battle miniature could not recover critical slot placement. Using disclosed weapon rows.',
      );
  }
  if (signal.aborted) return;
  const equipment = rosterMounts(weapons, stock, match.id);
  let fittings: readonly IMiniatureMount[] = [];
  if (weapons.length && request.fittings?.length) {
    try {
      fittings = await recordedMounts(
        request.fittings,
        match.tonnage,
        modelConfiguration(match.recipe.stance),
        stock,
      );
    } catch {
      if (signal.aborted) return;
      onModelUnavailable?.();
      logger.warn(
        'Battle miniature could not load additional fittings. Using disclosed weapons.',
      );
    }
  }
  if (signal.aborted) return;
  return [...equipment, ...fittings];
}

async function loadCustomBattleParts(
  custom: NonNullable<IBodyRequest['custom']>,
  weight: IBodyRequest['weight'],
  signal: AbortSignal,
  onModelUnavailable?: () => void,
): Promise<IBattleMiniature['parts'] | undefined> {
  if (weight && weight !== getWeightClass(custom.tonnage)) return;
  const recipe = await resolveCustomBody(
    custom.chassis,
    custom.tonnage,
    custom.configuration,
  );
  if (!recipe || signal.aborted) return;

  const body = modelBody(
    recipe.referenceId,
    custom.tonnage,
    recipe.referenceId,
  );
  const defaultAsset = stockModel(
    recipe.referenceId,
    undefined,
    custom.tonnage,
    recipe.referenceId,
  );
  const bareBody = body && liveBody(body);

  // A body which cannot be loaded leaves what shows without it: the print.
  if (bareBody) {
    const parts = await loadBareBodyAssembly(
      bareBody,
      () => snapshotMounts(custom),
      custom.tonnage,
      signal,
      onModelUnavailable,
    );
    if (signal.aborted || parts) return parts;
  }
  if (defaultAsset && !defaultAsset.mountTrial) {
    return loadSegmentedAsset(
      defaultAsset,
      custom.tonnage,
      signal,
      onModelUnavailable,
    );
  }
  return;
}

export async function loadBattleParts(
  request: IBodyRequest,
  signal: AbortSignal,
  onModelUnavailable?: () => void,
): Promise<IBattleMiniature['parts'] | undefined> {
  if (signal.aborted) return;
  const { custom, weight, weapons } = request;
  if (custom) {
    return loadCustomBattleParts(custom, weight, signal, onModelUnavailable);
  }
  const match = await resolveBody(
    request.reference,
    request.tonnage,
    request.configuration,
  );
  if (
    !match ||
    signal.aborted ||
    (weight && weight !== getWeightClass(match.tonnage))
  )
    return;

  const disclosed =
    weapons &&
    (weapons.length
      ? weapons.every((row) => row.location && mapMechLocation(row.location))
      : modelBody(
          match.id,
          match.tonnage,
          match.recipe.referenceId,
        )?.emptyRosterIds?.includes(match.id));
  if (!disclosed) return;

  let stockLoad: ReturnType<StockMounts> | undefined;
  const stockMounts: StockMounts = () =>
    (stockLoad ??= (async () => {
      try {
        return await loadStockMounts(match.id);
      } catch {
        return undefined;
      }
    })());

  const { tonnage, recipe } = match;
  const chosen = stockModel(
    match.id,
    request.appearance,
    tonnage,
    recipe.referenceId,
  );
  let acceptedMount: IMiniatureAsset | undefined;
  if (chosen?.mountTrial) {
    const accepted = await mountAccepted(
      chosen,
      request,
      match,
      weapons,
      stockMounts,
    ).catch(() => false);
    if (signal.aborted) return;
    if (accepted) acceptedMount = chosen;
    else logger.debug('Weapon mount rejected for this disclosure', chosen.id);
  }
  const automaticAsset = chosen?.mountTrial
    ? stockModel(match.id, undefined, tonnage, recipe.referenceId)
    : chosen;
  const galleryAsset =
    automaticAsset && !automaticAsset.mountTrial ? automaticAsset : undefined;

  const loadLive = (bareBody: IMountBodyFiles) =>
    loadBareBodyAssembly(
      bareBody,
      (table) =>
        disclosedStockLoadout(
          request,
          match,
          table,
          weapons,
          stockMounts,
          signal,
          onModelUnavailable,
        ),
      tonnage,
      signal,
      onModelUnavailable,
    );

  // A stock version which has no print of its own is drawn like a custom one,
  // intact or not: its own guns on the bare body.
  const stockBody = acceptedMount
    ? undefined
    : liveStockBody(
        match.id,
        chosen?.mountTrial ? undefined : request.appearance,
        tonnage,
        recipe.referenceId,
      );
  if (stockBody) {
    const parts = await loadLive(stockBody);
    if (signal.aborted || parts) return parts;
  }

  // Any other intact stock unit shows the exact approved mount or print.
  if (!request.sectionLoss) {
    if (acceptedMount) {
      try {
        const model = await loadModel(acceptedMount, 'board', signal);
        if (signal.aborted) return;
        if (model) return boardScale(model, tonnage);
      } catch {
        if (signal.aborted) return;
        onModelUnavailable?.();
        logger.warn(
          'Could not load the weapon mount. Using the automatic miniature.',
        );
      }
    }
    if (galleryAsset) {
      try {
        const model = await loadModel(galleryAsset, 'board', signal);
        if (signal.aborted) return;
        if (model) return boardScale(model, tonnage);
      } catch {
        if (signal.aborted) return;
        onModelUnavailable?.();
        logger.warn(
          'Could not load the stock miniature. Using the tactical token.',
        );
      }
    }
    return;
  }

  // Disclosed section loss: segment real artist surfaces (or assemble on v2
  // bare body) and register WeakMap metadata so subsequent limb losses never
  // refetch.
  const target = acceptedMount ?? galleryAsset;
  if (!target) return;
  const bareBody = liveBodyOfPrint(target.mountTrial?.baseId ?? target.id);
  if (bareBody && bareBody !== stockBody) {
    const parts = await loadLive(bareBody);
    if (signal.aborted || parts) return parts;
  }

  if (acceptedMount) {
    const mountParts = await loadSegmentedAsset(
      acceptedMount,
      tonnage,
      signal,
      onModelUnavailable,
      'Could not load the weapon mount. Using the automatic miniature.',
    );
    if (signal.aborted || mountParts) return mountParts;
  }
  if (galleryAsset) {
    return loadSegmentedAsset(
      galleryAsset,
      tonnage,
      signal,
      onModelUnavailable,
      'Could not load the stock miniature. Using the tactical token.',
    );
  }
  return;
}
