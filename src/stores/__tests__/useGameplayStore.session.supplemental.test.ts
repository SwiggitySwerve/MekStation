/**
 * A real interactive session fills max armor/structure, pilot names and heat
 * sinks from its own first (GameCreated) event.
 *
 * Pilot names: `IGameUnit.name` holds the pilot's display name only for
 * encounter launches, and those are exactly the sessions whose GameCreated
 * records `encounterMeta`. Quick game, skirmish, multiplayer and generated
 * scenarios record the unit's own name there, so their sheet and inspector
 * read "Unknown Pilot" rather than the mech name.
 */
import type { IAdaptedUnit, IGameEngineConfig } from '@/engine/types';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import { pilotDisplayName } from '@/components/gameplay/pilotDisplayName';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InteractivePhase } from '@/stores/useGameplayStore.helpers';
import {
  deriveSupplementalDisplayData,
  loadSessionLogic,
  setInteractiveSessionLogic,
  setSpectatorModeLogic,
} from '@/stores/useGameplayStore.session';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IGameUnit,
} from '@/types/gameplay';

function adaptedMech(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: { q: 0, r: side === GameSide.Player ? 5 : -5 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: 20,
    heatSinkType: 'single',
    armor: { head: 9, center_torso: 47, center_torso_rear: 14 },
    structure: { head: 3, center_torso: 31 },
    startingInternalStructure: { head: 3, center_torso: 31 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    tonnage: 100,
    weapons: [
      {
        id: 'medium-laser',
        name: 'Medium Laser',
        location: 'LEFT_ARM',
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        damage: 5,
        heat: 3,
        minRange: 0,
        ammoPerTon: -1,
        destroyed: false,
      },
    ],
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
  };
}

function gameUnit(
  id: string,
  side: GameSide,
  pilotRef: string,
  name = pilotRef,
): IGameUnit {
  return {
    id,
    name,
    side,
    unitRef: 'probe-mech',
    pilotRef,
    gunnery: 4,
    piloting: 5,
  };
}

/** What every encounter launch records on GameCreated. */
const ENCOUNTER_LINKAGE: IBattleLaunchLinkage = {
  encounterId: 'encounter-1',
  encounterMeta: {
    encounterId: 'encounter-1',
    encounterName: 'Probe Encounter',
    templateType: null,
    playerForceSummary: 'Probe Lance (100 BV, 1 units)',
    opponentSummary: 'Probe OpFor (100 BV, 1 units)',
  },
};

function sessionOf(
  player: IGameUnit,
  opponent: IGameUnit,
  linkage: IBattleLaunchLinkage = {},
  hidden?: IGameEngineConfig['hidden'],
): InteractiveSession {
  return new InteractiveSession(
    8,
    12,
    new SeededRandom(42),
    createMinimalGrid(8),
    [adaptedMech(player.id, GameSide.Player)],
    [adaptedMech(opponent.id, GameSide.Opponent)],
    [player, opponent],
    linkage,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { hidden },
  );
}

type SetArg = Parameters<typeof setInteractiveSessionLogic>[1];

function collect(): { set: SetArg; applied: () => Record<string, unknown> } {
  const updates: Record<string, unknown>[] = [];
  const set = (partial: unknown): void => {
    updates.push(partial as Record<string, unknown>);
  };
  return {
    set: set as SetArg,
    applied: () => Object.assign({}, ...updates) as Record<string, unknown>,
  };
}

function adoptedPilotNames(
  interactiveSession: InteractiveSession,
): Record<string, string> {
  const { set, applied } = collect();
  setInteractiveSessionLogic(interactiveSession, set);
  return applied().pilotNames as Record<string, string>;
}

describe('setInteractiveSessionLogic supplemental display derivation', () => {
  it('preserves an explicitly unarmed profile without treating a missing profile as disclosed', () => {
    const loader = { ...adaptedMech('loader', GameSide.Player), weapons: [] };
    const session = new InteractiveSession(
      8,
      12,
      new SeededRandom(42),
      createMinimalGrid(8),
      [loader],
      [],
      [
        gameUnit(loader.id, GameSide.Player, 'Operator'),
        gameUnit('missing', GameSide.Opponent, 'Other'),
      ],
    );
    const { set, applied } = collect();
    setInteractiveSessionLogic(session, set);
    expect(session.getUnitWeapons('missing')).toEqual([]);
    expect(applied().unitWeapons).toEqual({ loader: [] });
  });

  it('names the squad as the place of a battle armor weapon without a location', () => {
    const [weapon] = adaptedMech('squad', GameSide.Player).weapons ?? [];
    const session = {
      units: [gameUnit('squad', GameSide.Player, 'Squad')],
      events: [],
      currentState: { units: { squad: { combatState: { kind: 'squad' } } } },
    };
    const { unitWeapons } = deriveSupplementalDisplayData({
      getSession: () => session,
      getUnitWeapons: () => [{ ...weapon, location: undefined }],
    } as unknown as InteractiveSession);
    expect(unitWeapons.squad[0].location).toBe('squad');
  });

  it('names the own pilots of an encounter with hidden information, not the enemy ones', () => {
    const interactiveSession = sessionOf(
      gameUnit('unit-p1', GameSide.Player, 'Natasha Kerensky'),
      gameUnit('unit-o1', GameSide.Opponent, 'Jaime Wolf'),
      ENCOUNTER_LINKAGE,
      { fogOfWar: true, fogDetail: 'exact', deployRow: 8 },
    );
    expect(adoptedPilotNames(interactiveSession)).toEqual({
      'unit-p1': 'Natasha Kerensky',
    });
  });

  it('derives max armor/structure, pilot names, and heat sinks from the session', () => {
    const interactiveSession = sessionOf(
      gameUnit('unit-p1', GameSide.Player, 'Natasha Kerensky'),
      // The quick-game builder stamps 'Unknown' when no pilot exists —
      // the derivation must skip it so the record sheet's own fallback
      // ('Unknown Pilot') stays the single voice.
      gameUnit('unit-o1', GameSide.Opponent, 'Unknown'),
      ENCOUNTER_LINKAGE,
    );

    const { set, applied: read } = collect();
    setInteractiveSessionLogic(interactiveSession, set);

    const applied = read() as {
      maxArmor: Record<string, Record<string, number>>;
      maxStructure: Record<string, Record<string, number>>;
      pilotNames: Record<string, string>;
      heatSinks: Record<string, number>;
      interactivePhase: InteractivePhase;
      validMovementHexes: readonly { q: number; r: number }[];
      unitWeapons: Record<
        string,
        readonly {
          id: string;
          name: string;
          location: string;
          destroyed: boolean;
          firedThisTurn: boolean;
          damage: number | string;
          heat: number;
          ranges: { short: number; medium: number; long: number };
        }[]
      >;
    };

    expect(applied.maxArmor['unit-p1']).toEqual({
      head: 9,
      center_torso: 47,
      center_torso_rear: 14,
    });
    expect(applied.maxStructure['unit-p1']).toEqual({
      head: 3,
      center_torso: 31,
    });
    expect(applied.maxArmor['unit-o1']).toEqual({
      head: 9,
      center_torso: 47,
      center_torso_rear: 14,
    });
    expect(applied.pilotNames['unit-p1']).toBe('Natasha Kerensky');
    expect(applied.pilotNames['unit-o1']).toBeUndefined();
    expect(applied.heatSinks['unit-p1']).toBe(20);
    expect(applied.heatSinks['unit-o1']).toBe(20);
    // Weapons project from the engine's cached catalog arrays into the
    // display IWeaponStatus shape (location normalized to snake_case).
    expect(applied.unitWeapons['unit-p1']).toHaveLength(1);
    expect(applied.unitWeapons['unit-p1'][0]).toMatchObject({
      id: 'medium-laser',
      name: 'Medium Laser',
      location: 'left_arm',
      destroyed: false,
      firedThisTurn: false,
      damage: 5,
      heat: 3,
      ranges: { short: 3, medium: 6, long: 9 },
    });
    expect(applied.interactivePhase).toBe(InteractivePhase.AwaitPhaseStart);
    expect(applied.validMovementHexes).toEqual([]);
  });

  it('never reports the unit identity as its pilot name', () => {
    // The campaign builder falls back to the unit id for the session unit's
    // name when the assigned pilot is not in the vault
    // (`preBattleSessionBuilder.ts`), so that name is not a pilot name.
    const pilotNames = adoptedPilotNames(
      sessionOf(
        gameUnit(
          'unit-p1',
          GameSide.Player,
          'pilot-missing-from-vault',
          'probe-mech',
        ),
        gameUnit('unit-o1', GameSide.Opponent, 'pilot-o1', 'unit-o1'),
        ENCOUNTER_LINKAGE,
      ),
    );

    expect(pilotNames['unit-p1']).toBeUndefined();
    expect(pilotNames['unit-o1']).toBeUndefined();
  });

  it('skips an encounter slot that recorded no pilot', () => {
    // `encounterToGameSession` writes an empty pilotRef and the slot id as
    // the name when the assignment has no pilot.
    const pilotNames = adoptedPilotNames(
      sessionOf(
        gameUnit('force-1:slot-1', GameSide.Player, '', 'slot-1'),
        gameUnit('unit-o1', GameSide.Opponent, 'pilot-o1', 'Raven'),
        ENCOUNTER_LINKAGE,
      ),
    );

    expect(pilotNames['force-1:slot-1']).toBeUndefined();
    expect(pilotNames['unit-o1']).toBe('Raven');
  });
});

describe('sessions whose unit name is the unit, not the pilot', () => {
  it('quick game: the mech name is not the pilot', () => {
    // `useQuickGameStore.actions.ts`: name = mech, pilotRef = pilot name.
    const pilotNames = adoptedPilotNames(
      sessionOf(
        gameUnit('qg-p1', GameSide.Player, 'Kai Allard-Liao', 'Atlas AS7-D'),
        gameUnit('qg-o1', GameSide.Opponent, 'Unknown', 'Marauder MAD-3R'),
      ),
    );

    expect(pilotNames).toEqual({});
    expect(pilotDisplayName(pilotNames, 'qg-p1')).toBe('Unknown Pilot');
    // The pilotRef is a ref, never read back as a name.
    expect(Object.values(pilotNames)).not.toContain('Kai Allard-Liao');
  });

  it('skirmish: the designation is not the pilot, even with an encounter id', () => {
    // `usePreBattleSkirmish` links only `{ encounterId }`, no encounterMeta.
    const pilotNames = adoptedPilotNames(
      sessionOf(
        gameUnit(
          'player-0-atlas-as7-d',
          GameSide.Player,
          'pilot-ab355cd3-raw-vault-id',
          'Atlas AS7-D',
        ),
        gameUnit(
          'opponent-0-hunchback-hbk-4g',
          GameSide.Opponent,
          'pilot-opponent-vault-id',
          'Hunchback HBK-4G',
        ),
        { encounterId: 'encounter-1' },
      ),
    );

    expect(pilotNames).toEqual({});
    expect(JSON.stringify(pilotNames)).not.toContain('vault-id');
  });

  it('spectator adoption applies the same rule', () => {
    const quick = collect();
    setSpectatorModeLogic(
      sessionOf(
        gameUnit('qg-p1', GameSide.Player, 'Kai Allard-Liao', 'Atlas AS7-D'),
        gameUnit('qg-o1', GameSide.Opponent, 'Unknown', 'Marauder MAD-3R'),
      ),
      { enabled: true, playing: true, speed: 1 },
      quick.set,
    );
    expect(quick.applied().pilotNames).toEqual({});

    const encounter = collect();
    setSpectatorModeLogic(
      sessionOf(
        gameUnit('unit-p1', GameSide.Player, 'pilot-p1', 'Glitch'),
        gameUnit('unit-o1', GameSide.Opponent, 'pilot-o1', 'Raven'),
        ENCOUNTER_LINKAGE,
      ),
      { enabled: true, playing: true, speed: 1 },
      encounter.set,
    );
    expect(encounter.applied().pilotNames).toEqual({
      'unit-p1': 'Glitch',
      'unit-o1': 'Raven',
    });
  });
});

describe('session load', () => {
  async function loadedPilotNames(
    interactiveSession: InteractiveSession,
  ): Promise<Record<string, string>> {
    const { set, applied } = collect();
    await loadSessionLogic(
      interactiveSession.getSession().id,
      () => ({ session: null }) as never,
      set,
      () => {
        throw new Error('demo must not load');
      },
      async () => interactiveSession,
    );
    return applied().pilotNames as Record<string, string>;
  }

  it('a recovered quick game reads Unknown Pilot, not the mech name', async () => {
    const pilotNames = await loadedPilotNames(
      sessionOf(
        gameUnit('qg-p1', GameSide.Player, 'Kai Allard-Liao', 'Atlas AS7-D'),
        gameUnit('qg-o1', GameSide.Opponent, 'Unknown', 'Marauder MAD-3R'),
      ),
    );
    expect(pilotNames).toEqual({});
  });

  it('a recovered encounter keeps the pilot name it recorded at launch', async () => {
    const pilotNames = await loadedPilotNames(
      sessionOf(
        gameUnit('unit-p1', GameSide.Player, 'pilot-p1', 'Glitch'),
        gameUnit('unit-o1', GameSide.Opponent, 'Unknown', 'unit-o1'),
        ENCOUNTER_LINKAGE,
      ),
    );
    expect(pilotNames).toEqual({ 'unit-p1': 'Glitch' });
  });

  it('loads a real demo host and exposes its recorded pilots and mounted weapons', async () => {
    const demo = sessionOf(
      gameUnit('ally', GameSide.Player, 'Marcus Chen', 'Atlas AS7-D'),
      gameUnit('foe', GameSide.Opponent, 'Sarah Walsh', 'Hunchback HBK-4G'),
    );
    const { set, applied } = collect();
    await loadSessionLogic(
      'demo',
      () => ({ session: null }) as never,
      set,
      async () => demo,
    );
    expect(applied().interactiveSession).toBe(demo);
    expect(applied().pilotNames).toEqual({
      ally: 'Marcus Chen',
      foe: 'Sarah Walsh',
    });
    expect(applied().unitWeapons).toHaveProperty('ally');
    expect(applied().isLoading).toBe(false);
  });

  it('starts the sandbox battle afresh each time it is opened', async () => {
    const sandbox = sessionOf(
      gameUnit('ally', GameSide.Player, 'Marcus Chen', 'Atlas AS7-D'),
      gameUnit('foe', GameSide.Opponent, 'Sarah Walsh', 'Hunchback HBK-4G'),
    );
    const { set } = collect();
    let session: ReturnType<typeof sandbox.getSession> | null = null;
    const get = () => ({ session }) as never;
    const loadUnsaved = jest.fn(async (_id: string) => sandbox);
    const recover = jest.fn(async () => sandbox);

    await loadSessionLogic('sandbox', get, set, loadUnsaved, recover);
    session = { ...sandbox.getSession(), id: 'sandbox' };
    await loadSessionLogic('sandbox', get, set, loadUnsaved, recover);

    expect(loadUnsaved.mock.calls).toEqual([['sandbox'], ['sandbox']]);
    expect(recover).not.toHaveBeenCalled();
  });

  it('names no pilot in the sandbox, whose units have none', async () => {
    const sandbox = sessionOf(
      gameUnit('ally', GameSide.Player, 'unknown-pilot', 'Atlas AS7-D'),
      gameUnit('foe', GameSide.Opponent, 'unknown-pilot', 'Hunchback HBK-4G'),
    );
    const { set, applied } = collect();
    await loadSessionLogic(
      'sandbox',
      () => ({ session: null }) as never,
      set,
      async () => sandbox,
    );
    expect(applied().interactiveSession).toBe(sandbox);
    expect(applied().pilotNames).toEqual({});
  });

  it('does not replace a newly selected game when a slower demo launch finishes', async () => {
    const demo = sessionOf(
      gameUnit('ally', GameSide.Player, 'Marcus Chen', 'Atlas AS7-D'),
      gameUnit('foe', GameSide.Opponent, 'Sarah Walsh', 'Hunchback HBK-4G'),
    );
    const { set, applied } = collect();
    let session: ReturnType<typeof demo.getSession> | null = null;
    const pending = loadSessionLogic(
      'demo',
      () => ({ session }) as never,
      set,
      async () => demo,
    );
    session = { ...demo.getSession(), id: 'different-battle' };
    await pending;
    expect(applied().interactiveSession).toBeUndefined();
  });
});
