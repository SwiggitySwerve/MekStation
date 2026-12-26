import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';

import { useUnitInspectorProjection } from '../useUnitInspectorProjection';

function makeUnit(overrides: Partial<IGameUnit>): IGameUnit {
  return {
    id: 'player-1',
    name: 'Atlas AS7-D',
    side: GameSide.Player,
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function makeUnitState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id: 'player-1',
    armor: { CT: 20, LT: 10 },
    structure: { CT: 10, LT: 5 },
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    heat: 3,
    destroyed: false,
    movementThisTurn: null,
    hexesMovedThisTurn: 0,
    ...overrides,
  } as IUnitGameState;
}

function makeSession(opponentOverrides: Partial<IGameUnit> = {}): IGameSession {
  const player = makeUnit({ id: 'player-1', side: GameSide.Player });
  const opponent = makeUnit({
    id: 'opponent-1',
    name: 'Stalker STK-3F',
    side: GameSide.Opponent,
    unitRef: 'stalker-stk-3f',
    pilotRef: 'pilot-2',
    ...opponentOverrides,
  });

  return {
    id: 'session-1',
    createdAt: '2026-06-18T00:00:00.000Z',
    updatedAt: '2026-06-18T00:00:00.000Z',
    config: {
      mapRadius: 4,
      turnLimit: 0,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    units: [player, opponent],
    events: [],
    sideOwners: {
      [GameSide.Player]: 'player-owner',
      [GameSide.Opponent]: 'opponent-owner',
    },
    currentState: {
      turn: 3,
      units: {
        'player-1': makeUnitState({ id: 'player-1' }),
        'opponent-1': makeUnitState({ id: 'opponent-1', heat: 9 }),
      },
    } as unknown as IGameSession['currentState'],
  };
}

describe('useUnitInspectorProjection', () => {
  it('returns full friendly detail for the viewer side', () => {
    const projection = useUnitInspectorProjection({
      unitId: 'player-1',
      session: makeSession(),
      viewerPlayerId: 'player-owner',
      viewerSide: GameSide.Player,
      fogContact: null,
      opponentVisibilityScopes: {},
      supplemental: {
        pilotNames: { 'player-1': 'Morgan Kell' },
      },
    });

    expect(projection?.kind).toBe('friendly');
    expect(projection).toMatchObject({
      name: 'Atlas AS7-D',
      pilotName: 'Morgan Kell',
      heat: 3,
      totalArmorRemaining: 30,
    });
  });

  it('uses sideOwners for opponent tier lookup and redacts hidden contacts', () => {
    const projection = useUnitInspectorProjection({
      unitId: 'opponent-1',
      session: makeSession(),
      viewerPlayerId: 'player-owner',
      viewerSide: GameSide.Player,
      fogContact: null,
      opponentVisibilityScopes: {
        'opponent-owner': 'hidden',
      },
    });

    expect(projection).toEqual({
      kind: 'redacted',
      unitId: 'opponent-1',
      contactLabel: 'Unknown Contact',
    });
  });
});

describe('useUnitInspectorProjection silhouette chassis class', () => {
  function silhouetteClass(opponent: Partial<IGameUnit>): unknown {
    const projection = useUnitInspectorProjection({
      unitId: 'opponent-1',
      session: makeSession(opponent),
      viewerPlayerId: 'player-owner',
      viewerSide: GameSide.Player,
      fogContact: null,
      opponentVisibilityScopes: { 'opponent-owner': 'silhouette' },
    });
    expect(projection?.kind).toBe('target');
    return projection && 'chassisClass' in projection
      ? projection.chassisClass
      : undefined;
  }

  // Vehicles take the vehicle owner's class (3.2.9); the Mek bands said
  // Medium for 39 t and Assault for 76-79 t.
  it.each([
    [39, UnitType.VEHICLE, GroundMotionType.TRACKED, 'Light'],
    [75, UnitType.VEHICLE, GroundMotionType.TRACKED, 'Heavy'],
    [79, UnitType.VEHICLE, GroundMotionType.TRACKED, 'Heavy'],
    [150, UnitType.VEHICLE, GroundMotionType.TRACKED, 'Assault'],
    [39, UnitType.VTOL, GroundMotionType.VTOL, 'Light'],
    [60, UnitType.SUPPORT_VEHICLE, GroundMotionType.HOVER, 'Heavy'],
    [60, UnitType.SUPPORT_VEHICLE, GroundMotionType.TRACKED, 'Medium'],
  ])('a %s t %s (%s) is %s', (tonnage, unitType, motionType, expected) => {
    expect(silhouetteClass({ tonnage, unitType, motionType })).toBe(expected);
  });

  // The replay schema keeps the top-level motionType optional; the vehicle
  // seed's motionType is required, so a support unit without the top-level
  // field still sizes by its mode instead of throwing in render.
  it.each([
    [GroundMotionType.HOVER, 'Heavy'],
    [GroundMotionType.TRACKED, 'Medium'],
  ])(
    'a 60 t support vehicle with only vehicleInit.motionType %s is %s',
    (motionType, expected) => {
      const vehicleInit = {
        motionType,
        originalCruiseMP: 4,
        armor: {},
        structure: {},
      };
      expect(
        silhouetteClass({
          tonnage: 60,
          unitType: UnitType.SUPPORT_VEHICLE,
          vehicleInit,
        }),
      ).toBe(expected);
    },
  );

  it.each([
    [39, 'Medium'],
    [75, 'Heavy'],
    [76, 'Assault'],
  ])('a %s t BattleMech keeps the Mek bands: %s', (tonnage, expected) => {
    expect(silhouetteClass({ tonnage, unitType: UnitType.BATTLEMECH })).toBe(
      expected,
    );
    expect(silhouetteClass({ tonnage })).toBe(expected);
  });
});

describe('useUnitInspectorProjection cockpit hit', () => {
  function effectsAt(
    state: Partial<IUnitGameState>,
    optionalRules: readonly string[] = [],
  ): readonly string[] {
    const session = makeSession();
    const { currentState } = session;
    const units = {
      ...currentState.units,
      'player-1': makeUnitState({
        id: 'player-1',
        componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, cockpitHit: true },
        ...state,
      }),
    };
    const view = useUnitInspectorProjection({
      unitId: 'player-1',
      session: {
        ...session,
        config: { ...session.config, optionalRules },
        currentState: { ...currentState, units },
      },
      viewerPlayerId: 'player-owner',
      viewerSide: GameSide.Player,
      fogContact: null,
      opponentVisibilityScopes: {},
    });
    if (view?.kind !== 'friendly') throw new Error('Expected own unit');
    return view.criticalEffects;
  }

  it('says who was lost while a two-seat cockpit still has its other crew', () => {
    expect(effectsAt({ pilotWounds: 0 })).toEqual([
      'Cockpit Hit, One Crew Member Killed',
    ]);
  });

  it('says the cockpit is destroyed once nobody is left', () => {
    expect(effectsAt({ pilotWounds: 6, destroyed: true })).toEqual([
      'Cockpit Destroyed',
    ]);
  });

  // A heavy-duty gyro stands a third hit, and a fourth under playtest 3.
  it.each<[string | undefined, readonly string[], readonly string[]]>([
    [undefined, [], ['Gyro Hit', 'Gyro Destroyed']],
    ['HEAVY_DUTY', [], ['Gyro Hit', 'Gyro Hit ×2', 'Gyro Destroyed']],
    [
      'HEAVY_DUTY',
      ['playtest_3'],
      ['Gyro Hit', 'Gyro Hit ×2', 'Gyro Hit ×3', 'Gyro Destroyed'],
    ],
  ])('names the hits on a %s gyro with rules %j', (gyroType, rules, texts) => {
    expect(
      texts.map(
        (_text, index) =>
          effectsAt(
            {
              gyroType,
              componentDamage: {
                ...DEFAULT_COMPONENT_DAMAGE,
                gyroHits: index + 1,
              },
            },
            rules,
          )[0],
      ),
    ).toEqual(texts);
  });

  it.each([
    [['LT'], '1 location destroyed'],
    [['LT', 'LA'], '2 locations destroyed'],
  ])('counts destroyed locations %j in words', (destroyedLocations, text) => {
    const session = makeSession();
    const projection = useUnitInspectorProjection({
      unitId: 'player-1',
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          units: {
            ...session.currentState.units,
            'player-1': makeUnitState({ destroyedLocations }),
          },
        },
      },
      viewerSide: GameSide.Player,
      viewerPlayerId: 'player-owner',
      opponentVisibilityScopes: {},
      fogContact: null,
    });
    expect(projection).toMatchObject({ criticalEffects: [text] });
  });
});
