/**
 * Deletes the browser draft of a unit the player closed without saving. All
 * windows share the drafts, so each window holds a lock on every draft it has
 * open, and a draft is deleted only when no window holds one. The browser frees
 * the locks of a window that closes or crashes.
 */
import type { TabInfo } from '@/stores/useTabManagerStore';

import { getCustomizerDraftStorageKey } from '@/services/persistence/customizerDraftKeys';
import { unregisterAerospaceStore } from '@/stores/aerospaceStoreRegistry';
import { unregisterBattleArmorStore } from '@/stores/battleArmorStoreRegistry';
import { unregisterInfantryStore } from '@/stores/infantryStoreRegistry';
import { unregisterProtoMechStore } from '@/stores/protoMechStoreRegistry';
import { unregisterStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { safeRemoveItem } from '@/stores/utils/clientSafeStorage';
import { unregisterVehicleStore } from '@/stores/vehicleStoreRegistry';
import { logger } from '@/utils/logger';

import { getLibrarySaveStore } from '../tabs/MultiUnitTabsUnitState';

interface DraftHold {
  /** Lets go of the draft. */
  readonly release: () => void;
  /** Settles once the browser has freed the lock. */
  readonly released: Promise<void>;
}

const holds = new Map<string, DraftHold>();
const lockName = (unitId: string): string =>
  `mekstation-customizer-draft:${unitId}`;

function hold(locks: LockManager, unitId: string): void {
  let release = (): void => undefined;
  const closed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const released = locks
    .request(lockName(unitId), { mode: 'shared' }, () => closed)
    .catch((error: unknown) => {
      // Without its lock this window could not protect the draft: forget it,
      // so it does not delete one either.
      holds.delete(unitId);
      logger.warn('Could not hold the browser draft:', error);
    });
  holds.set(unitId, { release, released });
}

/** Hold a lock for each open tab, and none for a tab that is gone. */
function followTabs(tabs: readonly TabInfo[]): void {
  // Only pages on https or localhost have locks.
  const locks = globalThis.navigator?.locks;
  if (!locks) return;
  const open = new Set(tabs.map((tab) => tab.id));
  holds.forEach(({ release }, unitId) => {
    if (open.has(unitId)) return;
    holds.delete(unitId);
    release();
  });
  open.forEach((unitId) => {
    if (!holds.has(unitId)) hold(locks, unitId);
  });
}

let stopFollowing: (() => void) | undefined;

/** Hold this window's open drafts from now on, on every page of the app. */
export function holdOpenDrafts(): void {
  stopFollowing ??= useTabManagerStore.subscribe(({ tabs }) =>
    followTabs(tabs),
  );
  followTabs(useTabManagerStore.getState().tabs);
}

/** Forget the editor of a unit; whatever still refers to it no longer saves. */
function detachEditor({ id, unitType }: TabInfo): void {
  const store = getLibrarySaveStore(id, unitType);
  if (store && 'persist' in store) {
    const { persist } = store as {
      persist: { setOptions(options: { storage: object }): void };
    };
    persist.setOptions({
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    });
  }
  unregisterStore(id);
  unregisterVehicleStore(id);
  unregisterAerospaceStore(id);
  unregisterBattleArmorStore(id);
  unregisterInfantryStore(id);
  unregisterProtoMechStore(id);
}

/**
 * Call right before closing the tab of a unit whose changes the player gave
 * up. The draft goes once the tab has closed. It stays when another window has
 * the unit open, or when this browser cannot tell.
 */
export async function discardDraftOnClose(tab: TabInfo): Promise<void> {
  const held = holds.get(tab.id);
  if (!held) return;
  detachEditor(tab);
  await held.released;
  await navigator.locks.request(
    lockName(tab.id),
    { ifAvailable: true },
    (lock) => {
      if (!lock) return;
      safeRemoveItem(
        getCustomizerDraftStorageKey({
          unitId: tab.id,
          unitType: tab.unitType,
        }),
      );
    },
  );
}
