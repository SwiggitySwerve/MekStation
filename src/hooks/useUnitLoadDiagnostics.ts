import type { StoreApi } from 'zustand';

import { useEffect, useState } from 'react';

import type {
  IArmorSaveLoss,
  IReadOnlyArmor,
} from '@/services/units/unitLoaderService/armorSaveLoss';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitStore } from '@/unit-editor/unitState';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getArmorSaveDiagnostics } from '@/services/units/unitLoaderService/armorSaveLoss';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotGrid';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { useUnitStore, useUnitStoreApi } from '@/stores/useUnitStore';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { getEnhancementEquipmentId } from '@/utils/equipment/enhancementEquipmentUtils';
import { frameSlotToken } from '@/utils/equipment/frameSlots';
import { logger } from '@/utils/logger';

type Source = Pick<UnitStore, 'sourceDefinition' | 'bvContext'>;
interface RefreshedDiagnostics {
  readonly entries?: readonly IUnrecoveredCriticalSlot[];
  readonly source?: IRawSerializedUnit;
}
interface PendingRefresh extends Source {
  readonly promise: Promise<RefreshedDiagnostics | undefined>;
}
// The editor and targeted save dialog can mount together. Share their one refresh.
const pending = new WeakMap<StoreApi<UnitStore>, PendingRefresh>();

type LoadedDesign = Pick<
  UnitStore,
  | 'bvContext'
  | 'unrecoveredCriticalSlots'
  | 'enhancement'
  | 'equipment'
  | 'techBase'
>;
type DraftDesign = Pick<UnitStore, 'enhancement' | 'equipment' | 'techBase'>;

// The current loader installs Triple Strength Myomer from its complete source
// cells (distributedEnhancementRecovery.ts), so a fresh open lists no loss. A
// draft written before that recovery holds no myomer: its cells are lost on
// save unless the draft itself installs the myomer.
function missingRecoveredMyomer(
  loaded: LoadedDesign,
  draft: DraftDesign,
): readonly IUnrecoveredCriticalSlot[] {
  const tsm = MovementEnhancementType.TSM;
  if (
    draft.enhancement === tsm ||
    draft.equipment.some(
      (item) =>
        item.equipmentId === getEnhancementEquipmentId(tsm, draft.techBase),
    )
  )
    return [];
  const id = getEnhancementEquipmentId(tsm, loaded.techBase);
  const grid = loaded.bvContext?.source?.criticalSlots;
  return loaded.equipment.flatMap(({ equipmentId, location, slots, name }) =>
    equipmentId === id && location
      ? (slots ?? []).map((slot) => ({
          location,
          slot,
          text: getCriticalSlotsForLocation(grid, location)?.[slot] ?? name,
        }))
      : [],
  );
}

// The same for Endo Steel, Ferro-Fibrous and the like (frameSlotRecovery.ts): a
// fresh open places them, a draft from before that recovery can lack them.
function missingFrameSlots(
  loaded: LoadedDesign,
  draft: Source & { readonly design: DraftDesign },
): readonly IUnrecoveredCriticalSlot[] {
  const held = new Set(
    draft.design.equipment.map(({ equipmentId }) => equipmentId),
  );
  return loaded.equipment.flatMap(({ equipmentId, location, slots }) => {
    const text = frameSlotToken(equipmentId);
    return text && location && !held.has(equipmentId)
      ? (slots ?? []).map((slot) => ({ location, slot, text }))
      : [];
  });
}

// Refreshing metadata cannot install a new source grid in an old draft.
// A placement survives only when the draft's own writer knows about it.
function legacyDiagnostics(
  loaded: LoadedDesign | undefined,
  draft: Source & { readonly design: DraftDesign },
): RefreshedDiagnostics {
  const entries = loaded?.unrecoveredCriticalSlots;
  const myomer = loaded ? missingRecoveredMyomer(loaded, draft.design) : [];
  const missing = [
    ...(loaded?.bvContext?.sourceOnlySlots ?? []),
    ...(loaded ? missingFrameSlots(loaded, draft) : []),
  ].filter(
    (cell) =>
      !draft.bvContext?.sourceOnlySlots?.some(
        (kept) =>
          cell.location === kept.location &&
          cell.slot === kept.slot &&
          cell.text === kept.text,
      ),
  );
  return {
    source: loaded?.bvContext?.source,
    entries:
      entries && (missing.length || myomer.length)
        ? [
            ...entries,
            ...missing.map(({ location, slot, text }) => ({
              location,
              slot,
              text,
            })),
            ...myomer,
          ]
        : entries,
  };
}

function refreshLegacyDiagnostics(
  store: StoreApi<UnitStore>,
  source: Source,
): Promise<RefreshedDiagnostics | undefined> {
  const existing = pending.get(store);
  if (
    existing &&
    existing.sourceDefinition === source.sourceDefinition &&
    existing.bvContext === source.bvContext
  )
    return existing.promise;
  const promise = (async () => {
    try {
      let loaded: RefreshedDiagnostics = {};
      const reference = source.sourceDefinition;
      if (
        reference?.source === 'canonical' &&
        (reference.family ?? 'battlemechs') === 'battlemechs'
      ) {
        const result = await unitLoaderService.loadCanonicalUnit(reference.id);
        if (result.success)
          loaded = legacyDiagnostics(result.state, {
            ...source,
            design: store.getState(),
          });
      }
      if (loaded.entries === undefined && source.bvContext?.source) {
        const outcome = await getEquipmentRegistry().initialize();
        if (outcome !== 'ready') {
          return undefined;
        }
        await getEquipmentLookupService().initialize();
        const state = unitLoaderService.mapToUnitState(
          source.bvContext.source,
          false,
        );
        loaded = legacyDiagnostics(state, {
          ...source,
          design: store.getState(),
        });
      }
      return loaded;
    } catch (error) {
      // An unavailable source leaves tracking unknown, never an invented empty list.
      logger.warn(
        'Unable to refresh legacy draft critical-slot diagnostics',
        error,
      );
      return undefined;
    }
  })();
  const request = { ...source, promise };
  pending.set(store, request);
  void promise.finally(() => {
    if (pending.get(store) === request) pending.delete(store);
  });
  return promise;
}

/** Resolve only absent legacy metadata; display and saving consume the same loader list. */
export function useUnitLoadDiagnostics(): {
  readonly entries: readonly IUnrecoveredCriticalSlot[] | undefined;
  readonly isRefreshing: boolean;
  readonly source?: IRawSerializedUnit;
  readonly armorSaveLoss?: IArmorSaveLoss;
  readonly readOnlyArmor?: IReadOnlyArmor;
  /** Source placements the store's own context keeps read-only; never losses. */
  readonly sourceOnlySlots?: NonNullable<
    UnitStore['bvContext']
  >['sourceOnlySlots'];
} {
  const store = useUnitStoreApi();
  const entries = useUnitStore((state) => state.unrecoveredCriticalSlots);
  const sourceDefinition = useUnitStore((state) => state.sourceDefinition);
  const bvContext = useUnitStore((state) => state.bvContext);
  const armorType = useUnitStore((state) => state.armorType);
  const structureType = useUnitStore((state) => state.internalStructureType);
  const frankenStructure = useUnitStore((state) => state.frankenStructure);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Source recovered for old drafts is transient diagnostics, never editable BV
  // context, persisted unit data, or part of either fingerprint.
  const [refreshedSource, setRefreshedSource] = useState<
    Source & {
      readonly store: StoreApi<UnitStore>;
      readonly source: IRawSerializedUnit;
    }
  >();
  const source =
    bvContext?.source ??
    (refreshedSource?.store === store &&
    refreshedSource.sourceDefinition === sourceDefinition &&
    refreshedSource.bvContext === bvContext
      ? refreshedSource.source
      : undefined);
  useEffect(() => {
    if (
      (entries !== undefined && source) ||
      (!sourceDefinition && !bvContext?.source)
    ) {
      setIsRefreshing(false);
      return;
    }
    let active = true;
    setIsRefreshing(true);
    void refreshLegacyDiagnostics(store, {
      sourceDefinition,
      bvContext,
    }).then((loaded) => {
      if (!active) return;
      const live = store.getState();
      if (
        live.sourceDefinition !== sourceDefinition ||
        live.bvContext !== bvContext
      ) {
        setIsRefreshing(false);
        return;
      }
      if (loaded?.source && !bvContext?.source) {
        setRefreshedSource({
          store,
          sourceDefinition,
          bvContext,
          source: loaded.source,
        });
      }
      if (
        loaded?.entries !== undefined &&
        live.unrecoveredCriticalSlots === undefined
      ) {
        store.setState({ unrecoveredCriticalSlots: loaded.entries });
      }
      setIsRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [store, entries, sourceDefinition, bvContext, source]);
  return {
    entries,
    isRefreshing:
      (entries === undefined || source === undefined) && isRefreshing,
    source,
    ...getArmorSaveDiagnostics(source, armorType, bvContext),
    sourceOnlySlots:
      bvContext?.sourceOnlySlots &&
      keptSourceCells({
        bvContext,
        armorType,
        internalStructureType: structureType,
        frankenStructure,
      }),
  };
}
