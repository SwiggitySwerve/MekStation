/**
 * Component-loss rows across the viewer boundary. `ComponentDestroyed` and
 * `CriticalHitResolved` are observer-visible: fog delivers them only to a
 * viewer who owns or sees the damaged unit, unchanged, and drops them
 * otherwise (`filterObserverVisibleEvent`). The event-log formatter then
 * renders only what the delivered payload holds, so an optional
 * `componentName` falls back to the component type and never reads
 * "undefined" or "null", and slot or ammo-bin metadata never reaches text.
 *
 * Events come from the real factories and pass through the real filter.
 *
 * @spec openspec/specs/fog-of-war/spec.md (Event Visibility Classes)
 * @spec openspec/specs/fog-of-war/spec.md (Event Redaction Rules)
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import {
  filterEventForPlayer,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  createComponentDestroyedEvent,
  createCriticalHitResolvedEvent,
} from '@/utils/gameplay/gameEvents';
import { canPlayerSeeUnit } from '@/utils/gameplay/visibility';

const PLAYER_A = 'pid_a';
const PLAYER_B = 'pid_b';
const ACTORS = { shooter: 'ATL-7K', locust: 'LCT-1V' };

function makeUnit(id: string, side: GameSide, q: number): IUnitGameState {
  return {
    id,
    side,
    position: { q, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

/** `shooter` is Player A's; `locust` is Player B's. */
const STATE = {
  gameId: 'g',
  status: GameStatus.Active,
  turn: 3,
  phase: GamePhase.WeaponAttack,
  activationIndex: 0,
  units: {
    shooter: makeUnit('shooter', GameSide.Player, 0),
    locust: makeUnit('locust', GameSide.Opponent, 500),
  },
  turnEvents: [],
  sideOwners: {
    [GameSide.Player]: PLAYER_A,
    [GameSide.Opponent]: PLAYER_B,
  },
} as IGameState;

/**
 * Deliver `event` to `playerId` with fog on. Ownership comes from the real
 * `canPlayerSeeUnit` (the units stand far beyond sensor range, so it never
 * reaches its LOS branch); `seen` adds line of sight to enemy units. A fresh
 * cache per call keeps one case's answer out of the next.
 */
function deliver(
  event: IGameEvent,
  playerId: string,
  seen: readonly string[],
): IGameEvent | null {
  return filterEventForPlayer(event, playerId, STATE, {
    fogOfWar: true,
    cache: new FogOfWarVisibilityCache(),
    canSeeUnit: (viewer, unitId, state) =>
      seen.includes(unitId) || canPlayerSeeUnit(viewer, unitId, state),
  });
}

const laserLost = createComponentDestroyedEvent({
  gameId: 'g',
  sequence: 1,
  turn: 3,
  unitId: 'locust',
  location: 'right_arm',
  componentType: 'weapon',
  slotIndex: 4,
  componentName: 'Medium Laser',
});
const heatSinkCrit = createCriticalHitResolvedEvent({
  gameId: 'g',
  sequence: 2,
  turn: 3,
  phase: GamePhase.WeaponAttack,
  unitId: 'locust',
  location: 'left_torso',
  slotIndex: 7,
  componentType: 'heat_sink',
  componentName: 'Heat Sink',
  effect: 'heat_sink_destroyed',
  destroyed: true,
});
/** Legacy positional form: no `componentName`, but an ammo bin id. */
const unnamedAmmoLost = createComponentDestroyedEvent(
  'g',
  3,
  3,
  'locust',
  'left_torso_rear',
  'ammo_bin',
  9,
  undefined,
  GamePhase.WeaponAttack,
  'locust-ammo-lrm20-bin-2',
);

const COMPONENT_LOSSES = [laserLost, heatSinkCrit, unnamedAmmoLost];

function expectCleanText(text: string): void {
  expect(text).not.toMatch(/undefined|null|NaN|\[object/);
  // Metadata the payload carries but a reader never needs.
  expect(text).not.toMatch(/slot|bin-2|lrm20|_/i);
  expect(text).not.toMatch(/\b(4|7|9)\b/);
}

describe('EventLogDisplay component-loss privacy', () => {
  it('delivers no component-loss event to a viewer who neither owns nor sees the unit', () => {
    const delivered = COMPONENT_LOSSES.map((event) =>
      deliver(event, PLAYER_A, ['shooter']),
    ).filter((event): event is IGameEvent => event !== null);

    expect(delivered).toEqual([]);
    // Nothing reaches the log, so neither the unit's name nor its id can.
    const rendered = JSON.stringify(
      delivered.map((event) => formatEvent(event, {}, ACTORS)),
    );
    expect(rendered).not.toMatch(/LCT-1V|locust|Medium Laser|Heat Sink/);
  });

  it.each([
    ['the owner without line of sight', PLAYER_B, [] as string[]],
    ['an enemy who sees the unit', PLAYER_A, ['shooter', 'locust']],
  ])('delivers component losses unchanged to %s', (_label, viewer, seen) => {
    for (const event of COMPONENT_LOSSES) {
      expect(deliver(event, viewer, seen)).toBe(event);
    }
  });

  it('renders a delivered component loss with its name, location and owner only', () => {
    const delivered = deliver(laserLost, PLAYER_A, ['shooter', 'locust']);
    if (!delivered) throw new Error('visible component loss was dropped');

    const row = formatEvent(delivered, {}, ACTORS);

    expect(row.text).toBe('Medium Laser destroyed in Right Arm');
    expect(row.unitId).toBe('locust');
    expect(row.icon).toBe('critical');
    expectCleanText(row.text);
  });

  it('falls back to the component type when the name is absent or empty', () => {
    const emptyName: IGameEvent = {
      ...laserLost,
      payload: { ...laserLost.payload, componentName: '' },
    };

    for (const event of [unnamedAmmoLost, emptyName]) {
      const delivered = deliver(event, PLAYER_B, []);
      if (!delivered) throw new Error('owned component loss was dropped');
      const { text } = formatEvent(delivered, {}, ACTORS);

      expect(text).toMatch(/^\S.* destroyed in [A-Z]/);
      expectCleanText(text);
    }
    expect(formatEvent(unnamedAmmoLost, {}, ACTORS).text).toMatch(
      /^ammo bin destroyed in Left Torso \(Rear\)$/i,
    );
    expect(formatEvent(emptyName, {}, ACTORS).text).toMatch(
      /^weapon destroyed in Right Arm$/i,
    );
  });

  it('keeps a delivered destroyed critical free of slot metadata', () => {
    const delivered = deliver(heatSinkCrit, PLAYER_B, []);
    if (!delivered) throw new Error('owned critical was dropped');

    const { text } = formatEvent(delivered, {}, ACTORS);

    expect(text).toContain('Heat Sink destroyed');
    expect(text).toContain('LCT-1V');
    expectCleanText(text);
  });
});
