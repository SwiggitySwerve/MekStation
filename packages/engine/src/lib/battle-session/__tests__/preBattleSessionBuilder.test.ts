import type { IAdaptedUnit } from '@/engine/types';
import type { IForce } from '@/types/force';
import type { IInitiativeEquipmentProfile } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';
import type { IC3EquipmentMountState } from '@/utils/gameplay/c3Network';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { buildPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { GameSide, LockState, MovementType } from '@/types/gameplay';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import { PilotStatus, PilotType } from '@/types/pilot';
import { createGameSession } from '@/utils/gameplay/gameSession';

jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));

const adaptUnitMock = adaptUnit as jest.MockedFunction<typeof adaptUnit>;

function makeAdaptedUnit(
  id: string,
  side: GameSide,
  heatSinks: number,
  heatSinkType: 'single' | 'double',
  initiativeEquipment?: IInitiativeEquipmentProfile,
  c3Equipment?: readonly IC3EquipmentMountState[],
): IAdaptedUnit {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    gunnery: 4,
    piloting: 5,
    heatSinks,
    heatSinkType,
    armor: { center_torso: 30 },
    structure: { center_torso: 20 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    hasRetreated: false,
    hasEjected: false,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    ...(initiativeEquipment ? { initiativeEquipment } : {}),
    ...(c3Equipment ? { c3Equipment } : {}),
  };
}

function makeForce(unitId: string, pilotId: string | null): IForce {
  return makeForceWithAssignments([{ unitId, pilotId }]);
}

function makeForceWithAssignments(
  assignments: readonly {
    unitId: string;
    pilotId: string | null;
    rosterUnitId?: string;
  }[],
): IForce {
  return {
    id: `${assignments[0]?.unitId ?? 'empty'}-force`,
    name: `${assignments[0]?.unitId ?? 'Empty'} Force`,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: assignments.map(
      ({ pilotId, unitId, rosterUnitId }, index) => ({
        id: `${unitId}-assignment`,
        pilotId,
        unitId,
        position: ForcePosition.Member,
        slot: index + 1,
        ...(rosterUnitId ? { rosterUnitId } : {}),
      }),
    ),
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: assignments.length,
      assignedUnits: assignments.length,
      emptySlots: Math.max(0, 4 - assignments.length),
      averageSkill: { gunnery: 3, piloting: 4 },
    },
    createdAt: '2026-05-22T00:00:00.000Z',
    updatedAt: '2026-05-22T00:00:00.000Z',
  };
}

function makePilot(id: string, overrides: Partial<IPilot> = {}): IPilot {
  return {
    id,
    name: `${id} Pilot`,
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 3, piloting: 4 },
    wounds: 0,
    abilities: [],
    createdAt: '2026-05-22T00:00:00.000Z',
    updatedAt: '2026-05-22T00:00:00.000Z',
    ...overrides,
  };
}

/** The units as the battle records them, with their construction. */
const recordedUnits = (
  prepared: Awaited<ReturnType<typeof buildPreparedBattleData>>,
) =>
  gameUnitsWithAdaptedCombatSeeds(
    prepared.gameUnits,
    prepared.playerAdapted,
    prepared.opponentAdapted,
  );

describe('buildPreparedBattleData', () => {
  beforeEach(() => {
    adaptUnitMock.mockReset();
  });

  it('uses assigned pilot display names before unit slugs and keeps unassigned units safe', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('locust-lct-1v', 'pilot-vault'),
      opponentForce: makeForceWithAssignments([
        { unitId: 'commando-com-2d', pilotId: null },
      ]),
      pilots: [
        makePilot('pilot-vault', {
          name: 'Alexei Cruz',
        }),
      ],
    });

    expect(prepared.gameUnits[0]).toMatchObject({
      id: 'player-1-locust-lct-1v',
      name: 'Alexei Cruz',
      pilotRef: 'pilot-vault',
      unitRef: 'locust-lct-1v',
    });
    expect(prepared.gameUnits[0].name).not.toBe('locust-lct-1v');

    expect(prepared.gameUnits[1]).toMatchObject({
      id: 'opponent-1-commando-com-2d',
      name: 'commando-com-2d',
      pilotRef: 'Unknown',
      unitRef: 'commando-com-2d',
    });
    expect(prepared.gameUnits[1].name).not.toContain('undefined');
  });

  it('records a unit without a pilot under the catalog name of its design', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );
    const index = jest
      .spyOn(getCanonicalUnitService(), 'getIndex')
      .mockResolvedValue([
        { id: 'locust-lct-1v', name: 'Locust LCT-1V' } as IUnitIndexEntry,
      ]);

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('locust-lct-1v', null),
      opponentForce: makeForce('locust-lct-1v', null),
      pilots: [],
    });
    index.mockRestore();

    expect(prepared.gameUnits).toMatchObject([
      { name: 'Locust LCT-1V', gunnery: 4, piloting: 5 },
      { name: 'Locust LCT-1V', gunnery: 4, piloting: 5 },
    ]);
  });

  it.each(['player', 'opponent'])(
    'refuses a battle while a pilot of the %s is not loaded',
    async (side) => {
      adaptUnitMock.mockImplementation(async (unitId, options) =>
        makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
      );
      const pilotOf = (of: string) => (of === side ? 'pilot-late' : null);

      await expect(
        buildPreparedBattleData({
          playerForce: makeForce('locust-lct-1v', pilotOf('player')),
          opponentForce: makeForce('commando-com-2d', pilotOf('opponent')),
          pilots: [makePilot('pilot-other')],
        }),
      ).rejects.toThrow('The pilots could not be loaded');
    },
  );

  it('T1: returns a manifest keyed by the exact player session ids, outside the game units', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );

    const prepared = await buildPreparedBattleData({
      playerForce: makeForceWithAssignments([
        { unitId: 'atlas-as7-d', pilotId: null, rosterUnitId: 'roster-a' },
        { unitId: 'atlas-as7-d', pilotId: null, rosterUnitId: 'roster-b' },
        { unitId: 'locust-lct-1v', pilotId: null },
      ]),
      opponentForce: makeForce('commando-com-2d', 'pilot-x'),
      pilots: [makePilot('pilot-x')],
    });

    const playerIds = prepared.gameUnits
      .filter((unit) => unit.side === GameSide.Player)
      .map((unit) => unit.id);
    expect(playerIds).toEqual([
      'player-1-atlas-as7-d',
      'player-2-atlas-as7-d',
      'player-3-locust-lct-1v',
    ]);
    // Same design twice maps to two distinct roster units; a player unit
    // with no roster link gets no entry; opponents never appear.
    expect(prepared.unitManifest).toEqual({
      'player-1-atlas-as7-d': { rosterUnitId: 'roster-a' },
      'player-2-atlas-as7-d': { rosterUnitId: 'roster-b' },
    });
    // The manifest never reaches the game units (replay digest surface).
    expect(JSON.stringify(prepared.gameUnits)).not.toContain('roster-');
    expect(JSON.stringify(prepared.playerAdapted)).not.toContain('roster-');
  });

  it('names the vehicle a unit starts in by its id in the battle', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );
    const force = makeForceWithAssignments([
      { unitId: 'platoon', pilotId: null },
      { unitId: 'apc', pilotId: null },
    ]);
    const prepared = await buildPreparedBattleData({
      playerForce: force,
      opponentForce: makeForceWithAssignments([
        { unitId: 'squad', pilotId: null },
      ]),
      pilots: [],
      arrivals: { 'apc-assignment': 3 },
      // A vehicle of the other force is none to start in.
      aboard: {
        'platoon-assignment': 'apc-assignment',
        'squad-assignment': 'apc-assignment',
      },
    });

    expect(
      prepared.gameUnits.map(({ id, startAboard }) => [id, startAboard]),
    ).toEqual([
      ['player-1-platoon', 'player-2-apc'],
      ['player-2-apc', undefined],
      ['opponent-1-squad', undefined],
    ]);
  });

  it('threads adapted heat sink count and type into GameCreated unit seeds', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) => {
      const side = options?.side ?? GameSide.Player;
      if (unitId === 'atlas-as7-d') {
        return makeAdaptedUnit(unitId, side, 20, 'single');
      }
      return makeAdaptedUnit(unitId, side, 14, 'double');
    });

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('atlas-as7-d', 'pilot-a'),
      opponentForce: makeForce('nightstar-nsr-9j', 'pilot-b'),
      pilots: [makePilot('pilot-a'), makePilot('pilot-b')],
    });
    const recorded = recordedUnits(prepared);

    expect(recorded).toEqual([
      expect.objectContaining({
        id: 'player-1-atlas-as7-d',
        heatSinks: 20,
        heatSinkType: 'single',
      }),
      expect.objectContaining({
        id: 'opponent-1-nightstar-nsr-9j',
        heatSinks: 14,
        heatSinkType: 'double',
      }),
    ]);

    const session = createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      recorded,
    );

    expect(session.currentState.units['player-1-atlas-as7-d']).toMatchObject({
      heatSinks: 20,
      heatSinkType: 'single',
    });
    expect(
      session.currentState.units['opponent-1-nightstar-nsr-9j'],
    ).toMatchObject({
      heatSinks: 14,
      heatSinkType: 'double',
    });
  });

  it('starts the chosen aircraft on the ground', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) => ({
      ...makeAdaptedUnit(
        unitId,
        options?.side ?? GameSide.Player,
        10,
        'single',
      ),
      ...(unitId === 'atlas-as7-d'
        ? {}
        : {
            aerospaceInit: {
              maxSI: 8,
              armorByArc: { nose: 9, leftWing: 9, rightWing: 9, aft: 9 },
              heatSinks: 10,
              fuelPoints: 40,
              safeThrust: 6,
              maxThrust: 9,
              altitude: 5,
            },
          }),
    }));
    const prepared = await buildPreparedBattleData({
      playerForce: makeForceWithAssignments([
        { unitId: 'parked', pilotId: null },
        { unitId: 'flying', pilotId: null },
        { unitId: 'atlas-as7-d', pilotId: null },
      ]),
      opponentForce: makeForce('enemy', null),
      pilots: [],
      onGround: ['parked-assignment', 'atlas-as7-d-assignment'],
    });
    expect(
      [...prepared.playerAdapted, ...prepared.opponentAdapted].map(
        (unit) => unit.aerospaceInit?.altitude,
      ),
    ).toEqual([0, 5, undefined, 5]);
  });

  it('threads adapted initiative equipment into GameCreated unit seeds', async () => {
    const initiativeEquipment: IInitiativeEquipmentProfile = {
      cockpitType: 'Command Console',
      commandConsoleCrewActive: true,
      tonnage: 100,
      unitType: 'BattleMech',
      workingCommunicationsTonnage: 3,
      communicationsMode: 'Default',
    };

    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(
        unitId,
        options?.side ?? GameSide.Player,
        20,
        'single',
        unitId === 'atlas-as7-d' ? initiativeEquipment : undefined,
      ),
    );

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('atlas-as7-d', 'pilot-a'),
      opponentForce: makeForce('nightstar-nsr-9j', 'pilot-b'),
      pilots: [makePilot('pilot-a'), makePilot('pilot-b')],
    });
    const recorded = recordedUnits(prepared);

    expect(recorded[0]).toMatchObject({ initiativeEquipment });

    const session = createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      recorded,
    );

    expect(
      session.currentState.units['player-1-atlas-as7-d'].initiativeEquipment,
    ).toEqual(initiativeEquipment);
    expect(
      session.currentState.units['opponent-1-nightstar-nsr-9j']
        .initiativeEquipment,
    ).toBeUndefined();
  });

  it('threads adapted C3 equipment into GameCreated unit seeds and conservative session networks', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) => {
      const side = options?.side ?? GameSide.Player;
      if (unitId === 'c3-master') {
        return makeAdaptedUnit(unitId, side, 20, 'single', undefined, [
          {
            role: 'master',
            sourceEquipmentId: 'C3 Master Computer',
          },
        ]);
      }
      if (unitId === 'c3-slave') {
        return makeAdaptedUnit(unitId, side, 20, 'single', undefined, [
          {
            role: 'slave',
            sourceEquipmentId: 'C3 Slave Unit',
          },
        ]);
      }
      return makeAdaptedUnit(unitId, side, 14, 'double');
    });

    const prepared = await buildPreparedBattleData({
      playerForce: makeForceWithAssignments([
        { unitId: 'c3-master', pilotId: 'pilot-a' },
        { unitId: 'c3-slave', pilotId: 'pilot-b' },
      ]),
      opponentForce: makeForce('nightstar-nsr-9j', 'pilot-c'),
      pilots: [
        makePilot('pilot-a'),
        makePilot('pilot-b'),
        makePilot('pilot-c'),
      ],
    });
    const recorded = recordedUnits(prepared);

    expect(recorded[0]).toMatchObject({
      id: 'player-1-c3-master',
      c3Equipment: [
        {
          role: 'master',
          sourceEquipmentId: 'C3 Master Computer',
        },
      ],
    });
    expect(recorded[1]).toMatchObject({
      id: 'player-2-c3-slave',
      c3Equipment: [
        {
          role: 'slave',
          sourceEquipmentId: 'C3 Slave Unit',
        },
      ],
    });

    const session = createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      recorded,
    );

    expect(session.currentState.c3Network?.networks).toEqual([
      expect.objectContaining({
        type: 'master-slave',
        teamId: GameSide.Player,
        members: [
          expect.objectContaining({
            entityId: 'player-1-c3-master',
            role: 'master',
          }),
          expect.objectContaining({
            entityId: 'player-2-c3-slave',
            role: 'slave',
          }),
        ],
      }),
    ]);
  });

  it('gives neither side Edge points when the battle plays without Edge', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );
    const abilities = [
      { abilityId: 'edge_when_tac', acquiredDate: '3050-01-01' },
    ];
    const edge = async (optionalRules?: readonly string[]) =>
      (
        await buildPreparedBattleData({
          playerForce: makeForce('atlas-as7-d', 'pilot-a'),
          opponentForce: makeForce('nightstar-nsr-9j', 'pilot-b'),
          pilots: [
            makePilot('pilot-a', { abilities }),
            makePilot('pilot-b', { abilities }),
          ],
          optionalRules,
        })
      ).gameUnits.map((unit) => unit.edgePointsRemaining);

    expect(await edge()).toEqual([1, 1]);
    expect(await edge(['edge_off'])).toEqual([undefined, undefined]);
  });

  it('threads explicit assigned-pilot RPG Toughness into GameCreated unit seeds', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('atlas-as7-d', 'pilot-a'),
      opponentForce: makeForce('nightstar-nsr-9j', 'pilot-b'),
      pilots: [
        makePilot('pilot-a', { rpgToughness: 2 }),
        makePilot('pilot-b', { rpgToughness: 0 }),
      ],
    });

    expect(prepared.gameUnits).toEqual([
      expect.objectContaining({
        id: 'player-1-atlas-as7-d',
        pilotToughness: 2,
      }),
      expect.objectContaining({
        id: 'opponent-1-nightstar-nsr-9j',
        pilotToughness: 0,
      }),
    ]);

    const session = createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      prepared.gameUnits,
    );

    expect(
      session.currentState.units['player-1-atlas-as7-d'].pilotToughness,
    ).toBe(2);
    expect(
      session.currentState.units['opponent-1-nightstar-nsr-9j'].pilotToughness,
    ).toBe(0);
  });

  it('does not infer RPG Toughness from the legacy toughness ability alias', async () => {
    adaptUnitMock.mockImplementation(async (unitId, options) =>
      makeAdaptedUnit(unitId, options?.side ?? GameSide.Player, 20, 'single'),
    );

    const prepared = await buildPreparedBattleData({
      playerForce: makeForce('atlas-as7-d', 'pilot-a'),
      opponentForce: undefined,
      pilots: [
        makePilot('pilot-a', {
          abilities: [
            {
              abilityId: 'toughness',
              acquiredDate: '2026-05-22T00:00:00.000Z',
            },
          ],
        }),
      ],
    });

    expect(prepared.gameUnits[0]).toMatchObject({
      id: 'player-1-atlas-as7-d',
      gunnery: 3,
      piloting: 4,
    });
    expect(prepared.gameUnits[0].pilotToughness).toBeUndefined();

    const session = createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      prepared.gameUnits,
    );

    expect(
      session.currentState.units['player-1-atlas-as7-d'].pilotToughness,
    ).toBeUndefined();
  });
});
