/**
 * The places of both forces of the sandbox battle as its panel lists them, and
 * what the player can do to one by hand. Views may not call the engine, so they
 * ask here.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { putBack } from '@/engine/sandboxResets';
import {
  type ISandboxSlot,
  respawn,
  sandboxSlots,
  spareHexes,
  takeAway,
} from '@/engine/sandboxSlots';
import { useSandboxPlacing } from '@/lib/sandbox/sandboxPlacing';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { slotOfUnit } from '@/utils/gameplay/spareUnits';
import { getUnitLifecycle } from '@/utils/gameplay/unitOperability';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

export interface ISandboxPlace {
  readonly slot: string;
  readonly side: ISandboxSlot['side'];
  /** The unit now in this place. */
  readonly unitId: string;
  /** Why it is not on the map; undefined while it is. */
  readonly state?: 'Destroyed' | 'Retreated' | 'Taken Away';
  /** How many spares wait. */
  readonly left: number;
  /** A unit with C3 opens without a spare. */
  readonly linked: boolean;
  /** Why a button of this place cannot work, where the spares do not say. */
  readonly reason?: string;
  readonly canComeBack: boolean;
  readonly canTakeAway: boolean;
}

export interface ISandboxUnits {
  readonly places: readonly ISandboxPlace[];
  readonly respawn: (slot: string) => string | undefined;
  readonly takeAway: (slot: string) => string | undefined;
  /** Asks for the next tap on the map to say where the unit comes back. */
  readonly chooseHex: (slot: string, name: string) => void;
  /** Takes damage, heat and spent ammunition from every unit now. */
  readonly restoreEveryone: () => void;
}

/**
 * Whether a spare has a free hex, once for each state of the battle: the whole
 * map is searched, and the menu asks at every render.
 */
const roomIn = new WeakMap<IGameSession, Map<string, boolean>>();
function hasRoom(battle: InteractiveSession, spare: string): boolean {
  const session = battle.getSession();
  const known = roomIn.get(session) ?? new Map<string, boolean>();
  roomIn.set(session, known);
  const room = known.get(spare) ?? spareHexes(battle, spare).length > 0;
  known.set(spare, room);
  return room;
}

/** Null outside a sandbox battle that is being fought. */
export function useSandboxUnits(): ISandboxUnits | null {
  const session = useGameplayStore((state) => state.session);
  const battle = useGameplayStore((state) => state.interactiveSession);
  const { removed, setRemoved, setPlacing } = useSandboxPlacing();
  if (
    !battle ||
    session?.id !== SANDBOX_BATTLE_ID ||
    session.currentState.status !== GameStatus.Active
  )
    return null;

  const slots = sandboxSlots(session, removed);
  /** Writes what was done to the store; nothing to write after a refusal. */
  const written = (refusal?: string): string | undefined => {
    if (!refusal) useGameplayStore.getState().setSession(battle.getSession());
    return refusal;
  };
  const slotAt = (slot: string) => slots.find((each) => each.slot === slot)!;
  const bringBack = (slot: string, at?: IHexCoordinate) => {
    const refusal = respawn(battle, slotAt(slot), at);
    if (!refusal) setRemoved(slot, false);
    return written(refusal);
  };

  const places = slots.map((slot): ISandboxPlace => {
    const { standing } = getUnitLifecycle(
      battleUnit(session.currentState, slot.unitId)!,
    );
    const aboard = session.currentState.passengers?.[slot.unitId]
      ? 'Aboard another unit.'
      : session.currentState.below?.[slot.unitId]
        ? 'In a tunnel.'
        : undefined;
    const gone = standing.kind !== 'onField';
    const taken = removed.has(slot.slot);
    const state = !gone
      ? undefined
      : taken
        ? 'Taken Away'
        : standing.kind === 'exited' && standing.reason === 'retreated'
          ? 'Retreated'
          : 'Destroyed';
    // A unit with C3 opens with no spare at all; any other place has some.
    const alone =
      session.units.filter(({ id }) => slotOfUnit(id) === slot.slot).length ===
      1;
    const noHex =
      gone && slot.spares.length > 0 && !hasRoom(battle, slot.spares[0]!);
    const reason = aboard
      ? aboard
      : alone
        ? 'Linked by C3, no spares. Use Reset Battle.'
        : noHex
          ? 'No free hex.'
          : undefined;
    return {
      slot: slot.slot,
      side: slot.side,
      unitId: slot.unitId,
      ...(state && { state }),
      left: slot.spares.length,
      ...(reason && { reason }),
      linked: alone,
      canComeBack: gone && !reason && slot.spares.length > 0,
      // A destroyed unit taken away is one that does not come back by itself.
      canTakeAway: slot.wanted && !aboard && (!gone || state === 'Destroyed'),
    };
  });

  return {
    places,
    respawn: (slot) => bringBack(slot),
    takeAway: (slot) => {
      // Before the change is written: the watcher reads this with it.
      const refusal = takeAway(battle, slotAt(slot));
      if (!refusal) setRemoved(slot, true);
      return written(refusal);
    },
    chooseHex: (slot, name) => {
      const spare = slotAt(slot).spares[0]!;
      setPlacing({
        unitId: spare,
        name,
        hexes: spareHexes(battle, spare),
        place: (hex) => void bringBack(slot, hex),
        cancel: () => setPlacing(null),
      });
    },
    restoreEveryone: () => {
      putBack(battle, { damage: true, heat: true, ammo: true });
      written();
    },
  };
}
