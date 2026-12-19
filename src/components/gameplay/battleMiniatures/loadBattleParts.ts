/** Visual fitting from an already authorized roster. Imported on demand.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { getWeightClass } from '@/types/enums/WeightClass';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { FiringArc } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';
import { logger } from '@/utils/logger';

import type { IMiniatureAsset } from '../miniatureAssets/pack';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';
import type { IResolvedBody } from './resolveBody';
import type { IBattleMiniature } from './types';

import { modelBody, stockModel } from '../miniatureAssets/catalog';
import { loadModel } from '../miniatureAssets/load';
import { modelConfiguration } from '../miniatureWorkshop/catalog';
import { buildSculpture } from '../miniatureWorkshop/sculpture/buildSculpture';
import { loadStockMounts } from '../miniatureWorkshop/stockLoadout';
import { boardScale } from './boardScale';
import {
  depictedFittingsShown,
  mountSignature,
  stockWeaponMatches,
  visualKey,
} from './mountTrialRoster';
import { recordedMounts } from './recordedFittings';
import { resolveBody, resolveCustomBody } from './resolveBody';

function snapshotMounts(
  snapshot: NonNullable<IBodyRequest['custom']>,
): readonly IMiniatureMount[] {
  return snapshot.equipment.map((mount, index) => ({
    instanceId: String(index),
    equipmentId: mount.id,
    name: mount.name ?? mount.id,
    location: mapMechLocation(mount.location),
    slots: mount.slots,
    isRearMounted: mount.isRearMounted,
    ...(mount.isAmmo ? { category: EquipmentCategory.AMMUNITION } : {}),
  }));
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

export async function loadBattleParts(
  request: IBodyRequest,
  signal: AbortSignal,
  onModelUnavailable?: () => void,
): Promise<IBattleMiniature['parts'] | undefined> {
  if (signal.aborted) return;
  const { custom, weight, weapons } = request;
  if (custom) {
    if (weight && weight !== getWeightClass(custom.tonnage)) return;
    const recipe = await resolveCustomBody(
      custom.chassis,
      custom.tonnage,
      custom.configuration,
    );
    if (!recipe || signal.aborted) return;
    return boardScale(
      buildSculpture(recipe, { detail: 1, equipment: snapshotMounts(custom) }),
      custom.tonnage,
    );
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
  let stockLoad: ReturnType<StockMounts> | undefined;
  const stockMounts: StockMounts = () =>
    (stockLoad ??= (async () => {
      try {
        return await loadStockMounts(match.id);
      } catch {
        return undefined;
      }
    })());
  // A print includes its sculptor's fixed armament. Only use it for an intact
  // disclosed stock unit. When any section is disclosed as lost, fall back to
  // the section-aware procedural body so lost limbs and hardpoints are omitted.
  if (
    !request.sectionLoss &&
    weapons &&
    (weapons.length
      ? weapons.every((row) => row.location && mapMechLocation(row.location))
      : modelBody(
          match.id,
          match.tonnage,
          match.recipe.referenceId,
        )?.emptyRosterIds?.includes(match.id))
  ) {
    const { tonnage, recipe } = match;
    const chosen = stockModel(
      match.id,
      request.appearance,
      tonnage,
      recipe.referenceId,
    );
    // A mount is a specific loadout. A partial or changed disclosure must
    // never fetch it or reuse a cached copy from a more informed view. A
    // rejected or unavailable mount shows what Automatic shows instead, and
    // so does a check that fails on a malformed record. One log line per
    // request: the board caches each request's parts until its key changes.
    if (chosen?.mountTrial) {
      const accepted = await mountAccepted(
        chosen,
        request,
        match,
        weapons,
        stockMounts,
      ).catch(() => false);
      if (signal.aborted) return;
      if (accepted) {
        try {
          const model = await loadModel(chosen, 'board', signal);
          if (signal.aborted) return;
          if (model) return boardScale(model, tonnage);
        } catch {
          if (signal.aborted) return;
          onModelUnavailable?.();
          logger.warn(
            'Could not load the weapon mount. Using the automatic miniature.',
          );
        }
      } else {
        logger.debug('Weapon mount rejected for this disclosure', chosen.id);
      }
    }
    const asset = chosen?.mountTrial
      ? stockModel(match.id, undefined, tonnage, recipe.referenceId)
      : chosen;
    if (asset && !asset.mountTrial) {
      try {
        const model = await loadModel(asset, 'board', signal);
        if (signal.aborted) return;
        if (model) return boardScale(model, tonnage);
      } catch {
        if (signal.aborted) return;
        onModelUnavailable?.();
        logger.warn(
          'Could not load the stock miniature. Using disclosed fittings.',
        );
      }
    }
  }
  let stock: readonly IMiniatureMount[] = [];
  if (weapons?.some((w) => w.location && w.mountingArc === undefined)) {
    const loaded = await stockMounts();
    if (loaded) stock = loaded;
    else
      logger.warn(
        'Battle miniature could not recover critical slot facing. Using disclosed weapon rows.',
      );
  }
  if (signal.aborted) return;
  const equipment = weapons ? rosterMounts(weapons, stock, match.id) : [];
  let fittings: readonly IMiniatureMount[] = [];
  if (weapons?.length && request.fittings?.length) {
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
  return boardScale(
    buildSculpture(match.recipe, {
      detail: 1,
      equipment: [...equipment, ...fittings],
    }),
    match.tonnage,
  );
}
