/**
 * Focused regression suite for A9c server host bootstrap preservation:
 * 1. Represented unitType, family initialization (vehicleInit + criticalAvailability,
 *    aerospaceInit, isTripod/isQuad, armor/structure/ammo/criticalSlotManifest),
 *    and canonical weaponLocationById survive buildMatchHostBootstrapFromMeta,
 *    buildHostSession, GameCreated (strict replay schema), live combat state,
 *    physical arm/leg firing legality, and disk-only server recovery.
 * 2. Direct buildHostSession preserves validated environmentalConditions on
 *    live config, GameCreated, live ranged to-hit calculations, and recovery,
 *    while isolating caller mutations, rejecting invalid/smuggled condition
 *    payloads, and recording the public seed, never the diceSeed.
 * 3. Trust boundaries & compatibility controls: `buildMatchHostBootstrapFromMeta`
 *    validates and forwards allowlisted `environmentalConditions` while failing
 *    closed on malformed payloads and dropping unauthorized smuggled `meta.config`
 *    keys, incomplete or unsupported unit types are never fabricated/assumed,
 *    custom units carry `weaponLocationById` in authoritative `GameCreated` (for
 *    server arm/leg legality, redacted under fog by `fogOfWar.ts`), and
 *    legacy/historic fixtures and logs stay intact.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type { IAdaptedUnit } from '@/engine/types';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type {
  IAttackDeclaredPayload,
  IGameCreatedPayload,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  gameConfigSchema,
  gameUnitSchema,
  recordedGameConfigSchema,
} from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import {
  firedWeaponIdsFromMountedArm,
  firedWeaponIdsFromMountedLeg,
} from '@/utils/gameplay/gameSessionPhysicalHelpers';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { IMatchHostBootstrap } from '../ServerMatchHostBootstrap';

import atlasFixture from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  buildMatchHostBootstrapFromMeta,
  DEFAULT_SERVER_RANDOM_SEED,
  recoverStoredMatchSession,
} from '../matchUnitBootstrap';
import { buildHostSession } from '../ServerMatchHostBootstrap';

interface IInspectableInteractiveSession {
  readonly runtimeContext: IInteractiveSessionRuntimeContext;
}

function runtimeContextOf(session: unknown): IInteractiveSessionRuntimeContext {
  return (session as IInspectableInteractiveSession).runtimeContext;
}

const VALID_DUSK_RAIN_CONDITIONS: IEnvironmentalConditions = {
  light: 'dusk',
  precipitation: 'heavy_rain',
  fog: 'heavy_fog',
  blowingSand: false,
  wind: 'none',
  gravity: 1.0,
  atmosphere: 'standard',
  temperature: 'normal',
};

function mockCatalogFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input), 'http://localhost');
    const body = readFileSync(
      path.join(process.cwd(), 'public', decodeURIComponent(url.pathname)),
      'utf8',
    );
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(body) as unknown,
    } as Response;
  }) as typeof fetch;
}

function makeMatchMeta(overrides: Partial<IMatchMeta> = {}): IMatchMeta {
  const now = '2026-12-13T00:00:00.000Z';
  return {
    matchId: 'a9c-host-bootstrap',
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: {
      mapRadius: 6,
      turnLimit: 10,
      fogOfWar: false,
      optionalRules: [],
    },
    unitBootstrap: [],
    ...overrides,
  };
}

function makeSyntheticAdaptedUnit(
  overrides: Partial<IAdaptedUnit> = {},
): IAdaptedUnit {
  return {
    id: 'synth-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { center_torso: 30 },
    structure: { center_torso: 20 },
    startingInternalStructure: { center_torso: 20 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 10,
    heatSinkType: 'single',
    tonnage: 65,
    ...overrides,
  };
}

/**
 * Drive a v4 sequenced turn to the attacker's weapon activation: roll
 * initiative, let the pending winner choose the player side to move first,
 * pass each movement activation in order, then pass any weapon activation
 * that precedes the attacker.
 */
function advanceToWeaponAttack(
  session: ReturnType<typeof buildHostSession>['session'],
  attackerId: string,
): void {
  for (
    let guard = 0;
    guard < 16 && session.getState().phase !== GamePhase.WeaponAttack;
    guard += 1
  ) {
    const live = session.getSession();
    const activeUnitId =
      live.currentState.phase === GamePhase.Movement
        ? getActivePhaseUnitId(live)
        : undefined;
    if (activeUnitId) {
      session.passActivation(activeUnitId);
      continue;
    }
    session.advancePhase(
      pendingInitiativeWinner(live) ? GameSide.Player : undefined,
    );
  }
  expect(session.getState().phase).toBe(GamePhase.WeaponAttack);
  for (
    let guard = 0;
    guard < 8 && getActivePhaseUnitId(session.getSession()) !== attackerId;
    guard += 1
  ) {
    const activeUnitId = getActivePhaseUnitId(session.getSession());
    if (!activeUnitId) break;
    session.passActivation(activeUnitId);
  }
  expect(getActivePhaseUnitId(session.getSession())).toBe(attackerId);
}

describe('A9c server host bootstrap unit-type, weapon-location, and environmental-condition preservation', () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    global.fetch = mockCatalogFetch();
  });

  afterEach(() => {
    global.fetch = realFetch;
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    jest.restoreAllMocks();
  });

  it('plays a match with quirks unless its host turned them off', async () => {
    const quirks = async (optionalRules: readonly string[]) => {
      const meta = makeMatchMeta({
        config: { mapRadius: 6, turnLimit: 10, optionalRules },
        unitBootstrap: [
          { unitId: 'p', unitRef: 'emperor-emp-5a', side: 'player' },
          { unitId: 'o', unitRef: 'atlas-as7-d', side: 'opponent' },
        ],
      });
      const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
        diceSeed: 101,
      });
      return buildHostSession(bootstrap).session.getSession().currentState.units
        .p.unitQuirks;
    };

    expect(await quirks([])).toEqual(['command_mech']);
    expect(await quirks([QUIRKS_OFF])).toEqual([]);
  });

  it('gives a hosted pilot no Edge points when the match plays without Edge', async () => {
    const edge = async (optionalRules: readonly string[]) => {
      const meta = makeMatchMeta({
        config: { mapRadius: 6, turnLimit: 10, optionalRules },
        unitBootstrap: [
          {
            unitId: 'p',
            unitRef: 'emperor-emp-5a',
            side: 'player',
            abilities: ['edge_when_tac'],
          },
          { unitId: 'o', unitRef: 'atlas-as7-d', side: 'opponent' },
        ],
      });
      const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
        diceSeed: 101,
      });
      return buildHostSession(bootstrap).session.getSession().currentState.units
        .p.edgePointsRemaining;
    };

    expect(await edge([])).toBe(1);
    expect(await edge(['edge_off'])).toBeUndefined();
  });

  it('gives the units of a hosted match the Core leg damage house rule', async () => {
    const marked = async (optionalRules: readonly string[]) => {
      const meta = makeMatchMeta({
        config: { mapRadius: 6, turnLimit: 10, optionalRules },
        unitBootstrap: [
          { unitId: 'p', unitRef: 'emperor-emp-5a', side: 'player' },
          { unitId: 'o', unitRef: 'atlas-as7-d', side: 'opponent' },
        ],
      });
      const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
        diceSeed: 101,
      });
      return buildHostSession(bootstrap).session.getSession().currentState.units
        .p.coreLegDamage;
    };

    expect(await marked([])).toBeUndefined();
    expect(await marked(['core_leg_damage'])).toBe(true);
  });

  it('preserves represented unitType, family init, weapons, and canonical weaponLocationById across BattleMech, Tripod, Vehicle, VTOL, Support Vehicle, and Aerospace families', async () => {
    const meta = makeMatchMeta({
      unitBootstrap: [
        { unitId: 'p-atlas', unitRef: 'atlas-as7-d', side: 'player' },
        {
          unitId: 'p-tripod',
          unitRef: 'battle-tripod-r-h3l-2x',
          side: 'player',
        },
        { unitId: 'p-veh', unitRef: 'vehicles:ac-2-carrier', side: 'player' },
        {
          unitId: 'p-vtol',
          unitRef: 'vehicles:aeron-strike-vtol',
          side: 'player',
        },
        {
          unitId: 'o-sveh',
          unitRef: 'vehicles:ac-2-carrier-primitive',
          side: 'opponent',
        },
        {
          unitId: 'o-aero',
          unitRef: 'aerospace:aeshna-heavy-drone-fighter',
          side: 'opponent',
        },
        {
          unitId: 'o-cf',
          unitRef: 'aerospace:bluehawk-combat-support-fighter-msf-42',
          side: 'opponent',
        },
      ],
    });

    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 101,
    });
    const byId = new Map(bootstrap.gameUnits.map((unit) => [unit.id, unit]));

    // Bootstrap gameUnits contract already carries represented unitType,
    // family init, vehicle criticalAvailability, and canonical weapon locations.
    expect(byId.get('p-atlas')?.unitType).toBe(UnitType.BATTLEMECH);
    expect(byId.get('p-atlas')?.armorByLocation).toBeDefined();
    expect(byId.get('p-atlas')?.structureByLocation).toBeDefined();
    expect(byId.get('p-atlas')?.ammoConstruction?.length).toBeGreaterThan(0);
    expect(byId.get('p-atlas')?.criticalSlotManifest).toBeDefined();
    expect(byId.get('p-atlas')?.weaponLocationById).toEqual(
      expect.objectContaining({
        'atlas-as7-d-medium-laser-1': 'LEFT_ARM',
        'atlas-as7-d-ac-20-1': 'RIGHT_TORSO',
      }),
    );

    expect(byId.get('p-tripod')?.unitType).toBe(UnitType.BATTLEMECH);
    expect(byId.get('p-tripod')?.isTripod).toBe(true);

    expect(byId.get('p-veh')?.unitType).toBe(UnitType.VEHICLE);
    expect(byId.get('p-veh')?.vehicleInit).toBeDefined();
    expect(byId.get('p-veh')?.motionType).toBe(
      byId.get('p-veh')?.vehicleInit?.motionType,
    );
    expect(
      byId.get('p-veh')?.vehicleInit?.criticalAvailability?.weaponLocations,
    ).toEqual(['Front']);
    expect(byId.get('p-veh')?.weaponLocationById).toEqual(
      expect.objectContaining({ 'ac-2-carrier-autocannon-2-1': 'Front' }),
    );

    expect(byId.get('p-vtol')?.unitType).toBe(UnitType.VTOL);
    expect(byId.get('p-vtol')?.vehicleInit).toBeDefined();
    expect(byId.get('o-sveh')?.unitType).toBe(UnitType.SUPPORT_VEHICLE);
    expect(byId.get('o-sveh')?.vehicleInit).toBeDefined();

    expect(byId.get('o-aero')?.unitType).toBe(UnitType.AEROSPACE);
    expect(byId.get('o-aero')?.aerospaceInit).toBeDefined();
    expect(byId.get('o-cf')?.unitType).toBe(UnitType.CONVENTIONAL_FIGHTER);
    expect(byId.get('o-cf')?.aerospaceInit).toBeDefined();

    // Live session and GameCreated preserve every unit cleanly under strict replay schema.
    const { session } = buildHostSession(bootstrap);
    const live = session.getSession();
    const created = live.events.find(
      (event) => event.type === GameEventType.GameCreated,
    );
    const createdUnits = (created?.payload as IGameCreatedPayload).units;

    // The start hex a small map records is no part of the published schema.
    for (const { startHex: _, ...unit } of createdUnits) {
      expect(gameUnitSchema.safeParse(unit).success).toBe(true);
    }

    const atlasState = live.currentState.units['p-atlas'];
    expect(atlasState.unitType).toBe(UnitType.BATTLEMECH);
    expect(atlasState.weaponLocationById).toEqual(
      byId.get('p-atlas')?.weaponLocationById,
    );
    expect(session.getUnitWeapons('p-atlas')).toHaveLength(7);

    // Behavioral rules check (MegaMek 48fcb2f64 PunchAttackAction.java:185-187,
    // KickAttackAction.java:230-234): firing right-torso AC/20 must NOT block
    // left-arm punch or leg kick, while firing left-arm ML DOES block left-arm punch.
    expect(
      firedWeaponIdsFromMountedArm(
        {
          weaponsFiredThisTurn: ['atlas-as7-d-ac-20-1'],
          weaponLocationById: atlasState.weaponLocationById,
        },
        'left',
      ),
    ).toEqual([]);
    expect(
      firedWeaponIdsFromMountedLeg({
        weaponsFiredThisTurn: ['atlas-as7-d-ac-20-1'],
        weaponLocationById: atlasState.weaponLocationById,
      }),
    ).toEqual([]);
    expect(
      firedWeaponIdsFromMountedArm(
        {
          weaponsFiredThisTurn: ['atlas-as7-d-medium-laser-1'],
          weaponLocationById: atlasState.weaponLocationById,
        },
        'left',
      ),
    ).toEqual(['atlas-as7-d-medium-laser-1']);

    expect(live.currentState.units['p-veh'].combatState?.kind).toBe('vehicle');
    expect(live.currentState.units['p-vtol'].combatState?.kind).toBe('vehicle');
    expect(live.currentState.units['o-sveh'].combatState?.kind).toBe('vehicle');
    expect(live.currentState.units['o-aero'].combatState?.kind).toBe('aero');
    expect(live.currentState.units['o-cf'].combatState?.kind).toBe('aero');

    // Disk-only restart recovery (no HTTP catalog) preserves unitType, combatState,
    // weaponLocationById, and adapted weapons across all families.
    global.fetch = jest.fn(async () => {
      throw new Error('HTTP catalog unavailable during restart recovery');
    }) as unknown as typeof fetch;
    const hydrated = hydrateGameSessionFromEvents(
      meta.matchId,
      JSON.parse(JSON.stringify(live.events)),
    );
    const recovered = await recoverStoredMatchSession(hydrated, meta);

    expect(recovered.getState().units['p-atlas'].unitType).toBe(
      UnitType.BATTLEMECH,
    );
    expect(recovered.getState().units['p-atlas'].weaponLocationById).toEqual(
      atlasState.weaponLocationById,
    );
    expect(recovered.getUnitWeapons('p-atlas')).toHaveLength(7);
    expect(recovered.getState().units['p-veh'].combatState?.kind).toBe(
      'vehicle',
    );
    expect(recovered.getUnitWeapons('p-veh')).toHaveLength(5);
    expect(recovered.getState().units['o-aero'].combatState?.kind).toBe('aero');
    expect(recovered.getUnitWeapons('o-aero')).toHaveLength(6);
  });

  it('preserves validated environmentalConditions through buildHostSession, live ranged to-hit resolution, and recovery without leaking diceSeed', async () => {
    const meta = makeMatchMeta({
      config: {
        mapRadius: 8,
        turnLimit: 10,
        fogOfWar: false,
        optionalRules: [],
      },
      unitBootstrap: [
        {
          unitId: 'p-atlas',
          unitRef: 'atlas-as7-d',
          side: 'player',
        },
        {
          unitId: 'o-atlas',
          unitRef: 'atlas-as7-d',
          side: 'opponent',
        },
      ],
    });
    const baseBootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 555,
    });
    const mutableConditions = { ...VALID_DUSK_RAIN_CONDITIONS };

    const { session: clearSession } = buildHostSession(baseBootstrap);
    const { session: envSession } = buildHostSession({
      ...baseBootstrap,
      environmentalConditions: mutableConditions,
    });

    // Mutate caller input after bootstrap to verify isolation.
    (mutableConditions as { light: string }).light = 'daylight';

    const envLive = envSession.getSession();
    const created = envLive.events.find(
      (event) => event.type === GameEventType.GameCreated,
    );
    const createdConfig = (created?.payload as IGameCreatedPayload).config;

    // Producer 3 validates against the recorded config; a retained recording
    // of the same launch still parses against the published strict config.
    expect(recordedGameConfigSchema.safeParse(createdConfig).success).toBe(
      true,
    );
    const legacyEvents = historicalBattleEvents(
      JSON.parse(JSON.stringify(envLive.events)),
    );
    const legacyConfig = (legacyEvents[0].payload as IGameCreatedPayload)
      .config;
    expect(gameConfigSchema.safeParse(legacyConfig).success).toBe(true);
    expect(envLive.config.environmentalConditions).toEqual(
      VALID_DUSK_RAIN_CONDITIONS,
    );
    expect(createdConfig.environmentalConditions).toEqual(
      VALID_DUSK_RAIN_CONDITIONS,
    );
    // Trust boundary: diceSeed never leaks into persisted GameCreated
    // config.seed. Producer 3 records the public simulation seed instead.
    expect(envLive.config.seed).toBe(DEFAULT_SERVER_RANDOM_SEED);
    expect(createdConfig.seed).toBe(DEFAULT_SERVER_RANDOM_SEED);
    expect(createdConfig.seed).not.toBe(555);
    expect(Object.hasOwn(legacyConfig, 'seed')).toBe(false);

    // Behavioral rules check (MegaMek 48fcb2f64 ComputeEnvironmentalToHitMods.java:61-127):
    // Default deploy places units 10 hexes apart ((-2,5) vs (-2,-5)), in LRM-20 medium range;
    // Dusk (+1) + Heavy Rain (+1) raises LRM-20 TN vs clear daylight.
    advanceToWeaponAttack(clearSession, 'p-atlas');
    advanceToWeaponAttack(envSession, 'p-atlas');

    const lrmId = 'atlas-as7-d-lrm-20-1';
    clearSession.applyAttack('p-atlas', 'o-atlas', [lrmId]);
    envSession.applyAttack('p-atlas', 'o-atlas', [lrmId]);

    const clearDeclared = clearSession
      .getSession()
      .events.find((event) => event.type === GameEventType.AttackDeclared);
    const envDeclared = envSession
      .getSession()
      .events.find((event) => event.type === GameEventType.AttackDeclared);

    const clearTn = (clearDeclared?.payload as IAttackDeclaredPayload)
      .weaponAttacks?.[0]?.toHitNumber;
    const envTn = (envDeclared?.payload as IAttackDeclaredPayload)
      .weaponAttacks?.[0]?.toHitNumber;

    expect(clearTn).toBeDefined();
    expect(envTn).toBeDefined();
    expect(envTn!).toBeGreaterThan(clearTn!);

    // Restart recovery preserves environmentalConditions on both session.config
    // and runtimeContext, for the current opening and the retained recording.
    for (const events of [
      JSON.parse(JSON.stringify(envLive.events)),
      legacyEvents,
    ]) {
      const hydrated = hydrateGameSessionFromEvents(meta.matchId, events);
      const recovered = await recoverStoredMatchSession(hydrated, meta);
      expect(recovered.getSession().config.environmentalConditions).toEqual(
        VALID_DUSK_RAIN_CONDITIONS,
      );
      expect(
        runtimeContextOf(recovered).gameConfig.environmentalConditions,
      ).toEqual(VALID_DUSK_RAIN_CONDITIONS);
    }
  });

  it('preserves represented BattleMech unitType and weaponLocationById on direct buildHostSession with bare gameUnits', () => {
    const adapted = makeSyntheticAdaptedUnit({
      id: 'direct-mech-1',
      unitType: UnitType.BATTLEMECH,
      weapons: [
        {
          id: 'direct-mech-1-ml-1',
          name: 'Medium Laser',
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
          damage: 5,
          heat: 3,
          minRange: 0,
          ammoPerTon: -1,
          destroyed: false,
          location: 'RIGHT_ARM',
        },
      ],
    });
    const bareGameUnit: IGameUnit = {
      id: 'direct-mech-1',
      name: 'Direct Mech',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
    };

    const { session } = buildHostSession({
      mapRadius: 5,
      turnLimit: 8,
      random: new SeededRandom(11),
      grid: createMinimalGrid(5),
      playerUnits: [adapted],
      opponentUnits: [],
      gameUnits: [bareGameUnit],
      diceSeed: 11,
    });

    const stateUnit = session.getState().units['direct-mech-1'];
    expect(stateUnit.unitType).toBe(UnitType.BATTLEMECH);
    expect(stateUnit.weaponLocationById).toEqual({
      'direct-mech-1-ml-1': 'RIGHT_ARM',
    });
    expect(session.getUnitWeapons('direct-mech-1')).toHaveLength(1);
    // Input unit object is not mutated in place.
    expect(bareGameUnit.unitType).toBeUndefined();
    expect(bareGameUnit.weaponLocationById).toBeUndefined();
  });

  it('rejects malformed or smuggled environmentalConditions on direct buildHostSession (fail-closed)', () => {
    const base: IMatchHostBootstrap = {
      mapRadius: 4,
      turnLimit: 6,
      random: new SeededRandom(19),
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [],
      diceSeed: 19,
    };

    const invalidCases: readonly unknown[] = [
      { ...VALID_DUSK_RAIN_CONDITIONS, injectedKey: true },
      { ...VALID_DUSK_RAIN_CONDITIONS, light: 'blood_moon' },
      { ...VALID_DUSK_RAIN_CONDITIONS, gravity: Number.NaN },
      { light: 'dusk' },
    ];

    for (const invalid of invalidCases) {
      expect(() =>
        buildHostSession({
          ...base,
          environmentalConditions: invalid,
        } as IMatchHostBootstrap),
      ).toThrow(TypeError);
    }
  });

  it('validates and forwards allowlisted environmentalConditions on buildMatchHostBootstrapFromMeta while dropping unauthorized smuggled keys and rejecting malformed conditions', async () => {
    const mutableConditions = { ...VALID_DUSK_RAIN_CONDITIONS };
    const meta = makeMatchMeta({
      config: {
        mapRadius: 5,
        turnLimit: 8,
        optionalRules: [],
        environmentalConditions: mutableConditions,
        seed: 999999,
        forcedWithdrawal: true,
        injectedKey: 'nope',
      } as unknown as IMatchMeta['config'],
    });

    const bootstrap = await buildMatchHostBootstrapFromMeta(meta);
    (mutableConditions as { light: string }).light = 'daylight';
    expect(bootstrap.environmentalConditions).toEqual(
      VALID_DUSK_RAIN_CONDITIONS,
    );

    const { session } = buildHostSession(bootstrap);
    const liveConfig = session.getSession().config as unknown as Record<
      string,
      unknown
    >;
    expect(liveConfig.environmentalConditions).toEqual(
      VALID_DUSK_RAIN_CONDITIONS,
    );
    // The smuggled seed is dropped; the recorded seed is the producer's.
    expect(liveConfig.seed).toBe(DEFAULT_SERVER_RANDOM_SEED);
    expect(liveConfig.forcedWithdrawal).toBeUndefined();
    expect(liveConfig.injectedKey).toBeUndefined();

    await expect(
      buildMatchHostBootstrapFromMeta(
        makeMatchMeta({
          config: {
            mapRadius: 5,
            turnLimit: 8,
            environmentalConditions: {
              ...VALID_DUSK_RAIN_CONDITIONS,
              extraSmuggledKey: true,
            },
          } as unknown as IMatchMeta['config'],
        }),
      ),
    ).rejects.toThrow(TypeError);
  });

  it('does not assume unsupported or incomplete non-mech unitTypes when required family init is absent', () => {
    const cases = [
      { id: 'u-veh-no-init', unitType: UnitType.VEHICLE },
      { id: 'u-aero-no-init', unitType: UnitType.AEROSPACE },
      { id: 'u-inf-unsupported', unitType: UnitType.INFANTRY },
      { id: 'u-ba-unsupported', unitType: UnitType.BATTLE_ARMOR },
      { id: 'u-proto-unsupported', unitType: UnitType.PROTOMECH },
      { id: 'u-bogus', unitType: 'BogusUnsupportedType' },
    ] as const;

    const playerUnits = cases.map((entry) =>
      makeSyntheticAdaptedUnit({ id: entry.id, unitType: entry.unitType }),
    );
    const gameUnits: IGameUnit[] = cases.map((entry) => ({
      id: entry.id,
      name: entry.id,
      side: GameSide.Player,
      unitRef: entry.id,
      pilotRef: `${entry.id}-pilot`,
      gunnery: 4,
      piloting: 5,
    }));

    const { session } = buildHostSession({
      mapRadius: 5,
      turnLimit: 8,
      random: new SeededRandom(23),
      grid: createMinimalGrid(5),
      playerUnits,
      opponentUnits: [],
      gameUnits,
      diceSeed: 23,
    });

    const created = session
      .getSession()
      .events.find((event) => event.type === GameEventType.GameCreated);
    const { units } = created?.payload as IGameCreatedPayload;
    for (const { startHex: _, ...unit } of units) {
      expect(unit.unitType).toBeUndefined();
      expect(gameUnitSchema.safeParse(unit).success).toBe(true);
    }
  });

  it('seeds weaponLocationById on custom GameCreated units alongside unitType and engine weapons for authoritative physical legality', async () => {
    const customRef = 'custom-privacy-atlas';
    const adapted = await adaptUnit(
      customRef,
      { side: GameSide.Player },
      () => ({ ...atlasFixture, id: customRef }),
    );
    expect(adapted).not.toBeNull();

    const adaptedWithId: IAdaptedUnit = {
      ...adapted!,
      id: 'player-custom-1',
    };
    const bareCustomUnit: IGameUnit = {
      id: 'player-custom-1',
      name: 'Custom Atlas',
      side: GameSide.Player,
      unitRef: customRef,
      pilotRef: 'pilot-custom',
      gunnery: 4,
      piloting: 5,
    };

    const { session } = buildHostSession({
      mapRadius: 5,
      turnLimit: 8,
      random: new SeededRandom(31),
      grid: createMinimalGrid(5),
      playerUnits: [adaptedWithId],
      opponentUnits: [],
      gameUnits: [bareCustomUnit],
      diceSeed: 31,
    });

    const created = session
      .getSession()
      .events.find((event) => event.type === GameEventType.GameCreated);
    const createdUnit = (created?.payload as IGameCreatedPayload).units[0];

    expect(gameUnitSchema.safeParse(createdUnit).success).toBe(true);
    expect(createdUnit.unitType).toBe(UnitType.BATTLEMECH);
    expect(createdUnit.customUnitDefinition?.id).toBe(customRef);
    expect(createdUnit.weaponLocationById).toEqual(
      expect.objectContaining({
        [`${customRef}-medium-laser-1`]: 'LEFT_ARM',
        [`${customRef}-ac-20-1`]: 'RIGHT_TORSO',
      }),
    );
    const customState = session.getState().units['player-custom-1'];
    expect(
      firedWeaponIdsFromMountedArm(
        {
          weaponsFiredThisTurn: [`${customRef}-ac-20-1`],
          weaponLocationById: customState.weaponLocationById,
        },
        'left',
      ),
    ).toEqual([]);
    expect(
      firedWeaponIdsFromMountedArm(
        {
          weaponsFiredThisTurn: [`${customRef}-medium-laser-1`],
          weaponLocationById: customState.weaponLocationById,
        },
        'left',
      ),
    ).toEqual([`${customRef}-medium-laser-1`]);
    expect(session.getUnitWeapons('player-custom-1').length).toBeGreaterThan(0);
  });

  it('preserves historic compatibility for omitted environmentalConditions and pre-fix persisted GameCreated logs without unitType or weaponLocationById', async () => {
    const meta = makeMatchMeta({
      unitBootstrap: [
        { unitId: 'legacy-atlas', unitRef: 'atlas-as7-d', side: 'player' },
      ],
    });
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 41,
    });
    const { session } = buildHostSession(bootstrap);
    const live = session.getSession();

    expect('environmentalConditions' in live.config).toBe(false);

    // Strip newly seeded fields to simulate a pre-fix historic persisted log.
    const historicEvents = JSON.parse(JSON.stringify(live.events)).map(
      (event: { type: string; payload: Record<string, unknown> }) => {
        if (event.type !== GameEventType.GameCreated) return event;
        const payload = event.payload as unknown as IGameCreatedPayload;
        return {
          ...event,
          payload: {
            ...payload,
            units: payload.units.map(
              ({
                unitType: _unitType,
                weaponLocationById: _weaponLocationById,
                ...legacyUnit
              }) => legacyUnit,
            ),
          },
        };
      },
    );

    global.fetch = jest.fn(async () => {
      throw new Error('HTTP catalog unavailable during historic recovery');
    }) as unknown as typeof fetch;

    const hydrated = hydrateGameSessionFromEvents(meta.matchId, historicEvents);
    const recovered = await recoverStoredMatchSession(hydrated, meta);

    expect(recovered.getState().units['legacy-atlas'].unitType).toBeUndefined();
    expect(
      recovered.getState().units['legacy-atlas'].weaponLocationById,
    ).toBeUndefined();
    expect(recovered.getUnitWeapons('legacy-atlas')).toHaveLength(7);
  });
});
