import type { MatchHostRegistry } from './MatchHostRegistry';
import type { IDeferredCheckpointWrite } from './MatchRecovery';

const MATCH_HOST_REGISTRY_SLOT_KEY = Symbol.for(
  'mekstation.multiplayer.matchHostRegistry',
);

/**
 * A running battle the start left for after the listener is up, because
 * recovering it changes nothing outside it (`readMatchServerWork`). Until
 * `settled`, nobody may see or touch it.
 */
export interface IPutOffBattle {
  /** The match, and the campaign it is fought for with its co-op sessions. */
  readonly names: readonly string[];
  /** Everybody who asks shares this one recovery. */
  recovery?: Promise<{ readonly recovered: number; readonly failed: number }>;
  settled?: boolean;
}

/** The process registry and whether boot recovery already swept it. */
interface IMatchHostRegistrySlot {
  registry: MatchHostRegistry | null;
  recoveryRan: boolean;
  /** Checkpoint writes the boot sweep queued for after listen. */
  deferredCheckpointWrites: IDeferredCheckpointWrite[];
  /** By match id. Filled only by `soloStart.ts`, before the server listens. */
  putOff: ReadonlyMap<string, IPutOffBattle>;
}

type GlobalMatchHostRegistrySlot = typeof globalThis & {
  [MATCH_HOST_REGISTRY_SLOT_KEY]?: IMatchHostRegistrySlot;
};

/**
 * The one slot on globalThis that holds the registry and its recovery
 * flag, created empty on first use. server.js loads this module through
 * the tsx hook in a module graph separate from Next's API bundle; both
 * graphs reach the same slot through the Symbol.for key, as
 * getDefaultMatchStore does for the match store.
 */
export function matchHostRegistrySlot(): IMatchHostRegistrySlot {
  const global = globalThis as GlobalMatchHostRegistrySlot;
  let slot = global[MATCH_HOST_REGISTRY_SLOT_KEY];
  if (!slot) {
    slot = {
      registry: null,
      recoveryRan: false,
      deferredCheckpointWrites: [],
      putOff: new Map(),
    };
    global[MATCH_HOST_REGISTRY_SLOT_KEY] = slot;
  }
  return slot;
}

/** Test-only: forget the slot, and hand back the registry it held. */
export function _dropMatchHostRegistrySlot(): MatchHostRegistry | null {
  const global = globalThis as GlobalMatchHostRegistrySlot;
  const registry = global[MATCH_HOST_REGISTRY_SLOT_KEY]?.registry ?? null;
  delete global[MATCH_HOST_REGISTRY_SLOT_KEY];
  return registry;
}
