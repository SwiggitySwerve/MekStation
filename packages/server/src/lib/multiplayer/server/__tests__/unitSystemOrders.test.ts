/**
 * Hosted orders for a unit's own systems: clearing a jammed turret and
 * switching stealth armor. The server decides whether the unit may.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { recordEvent } from '@/engine/__tests__/recordEvent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  GamePhase,
  GameSide,
  type MovementStateOrder,
  type UnitOrder,
} from '@/types/gameplay/GameSessionInterfaces';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const TANK = 'vehicles:demolisher-heavy-tank-defensive';
const ARCHER = 'archer-arc-7l';

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(() => {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
});

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/** `unit-guest` pilots the design; its commander is `guest`. */
async function deploy(
  design: string,
  phase: GamePhase = GamePhase.WeaponAttack,
): Promise<void> {
  battle = await CrewBattle.open({
    authority: false,
    unitRefs: { 'unit-guest': design },
  });
  await battle.untilPhase(phase);
}

/** The order changes nothing in the stored battle and the player is told. */
async function expectRefused(
  playerId: string,
  intent: IIntent['intent'],
  diagnostic?: string,
): Promise<void> {
  const before = await battle.store.getEvents(CREW_MATCH);
  const warn = jest.spyOn(logger, 'warn');
  expect(refusals(await battle.order(playerId, intent))).toHaveLength(1);
  if (diagnostic)
    expect(warn).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ diagnostic }),
    );
  expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
}

describe('clearing a jammed turret', () => {
  const clear = { kind: 'ClearTurretJam', unitId: 'unit-guest' } as const;

  function jam(): void {
    const session = Reflect.get(battle.host, 'session') as InteractiveSession;
    recordEvent(session, ({ id, currentState: { turn } }, sequence) => {
      const hit = createCriticalHitResolvedEvent(
        id,
        sequence,
        turn,
        GamePhase.WeaponAttack,
        'unit-guest',
        VehicleLocation.TURRET,
        0,
        'turret',
        'Turret jammed',
        'turret_jammed',
        false,
      );
      return { ...hit, payload: { ...hit.payload, clearableTurretJam: true } };
    });
  }

  const jammed = () => {
    const { combatState } = battle.state.units['unit-guest'];
    if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
    return combatState.state.turretLock.primaryJammed;
  };

  it('frees the turret and ends the fire of the unit', async () => {
    await deploy(TANK);
    jam();
    await battle.untilActive('unit-guest');
    expect(jammed()).toBe(true);
    expect(refusals(await battle.order('guest', clear))).toEqual([]);
    expect(jammed()).toBe(false);
    expect(battle.activeUnitId).not.toBe('unit-guest');
  });

  it('is refused while nothing is jammed', async () => {
    await deploy(TANK);
    await battle.untilActive('unit-guest');
    await expectRefused('guest', clear);
  });

  it("is refused for another player's unit", async () => {
    await deploy(TANK);
    jam();
    await battle.untilActive('unit-guest');
    await expectRefused('ally', clear, 'unit-not-owned');
    expect(jammed()).toBe(true);
  });
});

describe('clearing a jammed gun', () => {
  const weaponId = 'manticore-heavy-tank-srm-6-1';
  const clear = {
    kind: 'ClearWeaponJam',
    unitId: 'unit-guest',
    weaponId,
  } as const;
  const jammed = () => battle.state.units['unit-guest'].jammedWeapons;

  function jam(): void {
    const session = Reflect.get(battle.host, 'session') as InteractiveSession;
    recordEvent(session, ({ id, currentState: { turn } }, sequence) =>
      createCriticalHitResolvedEvent(
        id,
        sequence,
        turn,
        GamePhase.WeaponAttack,
        'unit-guest',
        VehicleLocation.TURRET,
        0,
        'weapon',
        'SRM 6',
        'weapon_jammed',
        false,
        undefined,
        undefined,
        weaponId,
      ),
    );
  }

  it('frees the gun and ends the fire of the unit', async () => {
    await deploy('vehicles:manticore-heavy-tank');
    jam();
    await battle.untilActive('unit-guest');
    expect(jammed()).toEqual([weaponId]);
    expect(refusals(await battle.order('guest', clear))).toEqual([]);
    expect(jammed()).toEqual([]);
    expect(battle.activeUnitId).not.toBe('unit-guest');
  });

  it("is refused for another player's unit", async () => {
    await deploy('vehicles:manticore-heavy-tank');
    jam();
    await battle.untilActive('unit-guest');
    await expectRefused('ally', clear, 'unit-not-owned');
    expect(jammed()).toEqual([weaponId]);
  });
});

describe('charging a PPC capacitor', () => {
  it('charges from the order, and only for its owner', async () => {
    await deploy('colossus-cls-5s');
    await battle.untilActive('unit-guest');
    const weaponId = Object.values(
      battle.state.units['unit-guest'].criticalSlotManifest?.left_arm ?? [],
    ).find((slot) => slot.componentName === 'PPC')?.weaponId;
    const charge = {
      kind: 'SwitchEquipment',
      unitId: 'unit-guest',
      on: true,
      weaponId,
    } as const;
    await expectRefused('ally', charge, 'unit-not-owned');
    expect(refusals(await battle.order('guest', charge))).toEqual([]);
    expect(battle.state.units['unit-guest'].ppcCapacitors).toEqual({
      [weaponId!]: 'charging',
    });
  });
});

describe('switching stealth armor', () => {
  const off = {
    kind: 'SwitchStealthArmor',
    unitId: 'unit-guest',
    on: false,
  } as const;
  const archer = () => battle.state.units['unit-guest'];

  it('takes effect next turn and leaves the unit its activation', async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-guest');
    expect(refusals(await battle.order('guest', off))).toEqual([]);
    expect(archer().pendingStealthArmorOn).toBe(false);
    expect(battle.activeUnitId).toBe('unit-guest');
    const { turn } = battle.state;
    await battle.nextPhase('host');
    while (battle.state.turn === turn) await battle.nextPhase('host');
    expect(archer().stealthArmorOn).toBe(false);
  });

  it('is refused when the armor is on already', async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-guest');
    await expectRefused('guest', { ...off, on: true });
  });

  it('is refused for a unit without the armor', async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-host');
    await expectRefused('host', { ...off, unitId: 'unit-host' });
  });

  it("is refused for another player's unit", async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-guest');
    await expectRefused('ally', off, 'unit-not-owned');
    expect(archer().pendingStealthArmorOn).toBeUndefined();
  });
});

describe('ECM, shutdown and dodge orders', () => {
  const given = (order: UnitOrder) =>
    ({ kind: 'UnitOrder', unitId: 'unit-guest', order }) as const;
  const guest = () => battle.state.units['unit-guest'];

  it('switches an ECM suite to ECCM from the next turn', async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-guest');
    expect(refusals(await battle.order('guest', given('eccm')))).toEqual([]);
    expect(guest().pendingECMMode).toBe('eccm');
    expect(battle.activeUnitId).toBe('unit-guest');
    const { turn } = battle.state;
    await battle.nextPhase('host');
    while (battle.state.turn === turn) await battle.nextPhase('host');
    expect(guest().ecmMode).toBe('eccm');
  });

  it('shuts a unit down in place of moving and starts it up later', async () => {
    await deploy(ARCHER, GamePhase.Movement);
    await battle.untilActive('unit-guest');
    expect(refusals(await battle.order('guest', given('shut-down')))).toEqual(
      [],
    );
    expect(guest().shutdown).toBe(true);
    expect(battle.activeUnitId).not.toBe('unit-guest');
    const { turn } = battle.state;
    await battle.nextPhase('host');
    while (battle.state.turn === turn) await battle.nextPhase('host');
    // Roll the next initiative; its winner says who moves first.
    const session = Reflect.get(battle.host, 'session') as InteractiveSession;
    for (let i = 0; i < 2 && battle.state.phase !== GamePhase.Movement; i += 1)
      await battle.order('host', {
        kind: 'AdvancePhase',
        ...(pendingInitiativeWinner(session.getSession())
          ? { firstMover: GameSide.Player }
          : {}),
      });
    await battle.untilActive('unit-guest');
    expect(battle.state.phase).toBe(GamePhase.Movement);
    expect(refusals(await battle.order('guest', given('start-up')))).toEqual(
      [],
    );
    expect(guest().shutdown).toBe(false);
  });

  it('is refused for a dodge without the ability', async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-guest');
    await expectRefused('guest', given('dodge'));
  });

  it("is refused for another player's unit", async () => {
    await deploy(ARCHER);
    await battle.untilActive('unit-guest');
    await expectRefused('ally', given('eccm'), 'unit-not-owned');
    expect(guest().pendingECMMode).toBeUndefined();
  });
});

describe('changing mode and altitude', () => {
  const given = (order: MovementStateOrder) =>
    ({ kind: 'UnitOrder', unitId: 'unit-guest', order }) as const;
  const guest = () => battle.state.units['unit-guest'];
  const accept = async (order: MovementStateOrder) =>
    expect(refusals(await battle.order('guest', given(order)))).toEqual([]);

  it('puts a QuadVee on its tracks, for its MP, before it moves', async () => {
    await deploy('harpagos-unknown', GamePhase.Movement);
    await battle.untilActive('unit-guest');
    await expectRefused('ally', given('vehicle-mode'), 'unit-not-owned');
    await expectRefused(
      'guest',
      given('mek-mode'),
      'Unit is already in Mek Mode.',
    );
    await accept('vehicle-mode');
    expect(guest()).toMatchObject({
      conversionMode: 'vehicle',
      pendingConversionMpCost: 2,
    });
    expect(battle.activeUnitId).toBe('unit-guest');
  });

  it('is refused for a unit without another mode, and outside movement', async () => {
    await deploy(ARCHER, GamePhase.Movement);
    await battle.untilActive('unit-guest');
    await expectRefused('guest', given('vehicle-mode'));
  });

  it('lets a helicopter climb as far as its MP carry it', async () => {
    await deploy('vehicles:warrior-attack-helicopter-h-7', GamePhase.Movement);
    await battle.untilActive('unit-guest');
    const altitude = () => {
      const { combatState } = guest();
      if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
      return combatState.state.altitude ?? 0;
    };
    const session = Reflect.get(battle.host, 'session') as InteractiveSession;
    const { runMP } = session.getMovementCapability('unit-guest')!;
    const climb = () =>
      battle.order('guest', {
        kind: 'ChangeAltitude',
        unitId: 'unit-guest',
        direction: 'up',
      });
    const from = altitude();
    for (let level = 1; level <= runMP; level += 1) await climb();
    expect(altitude()).toBe(from + runMP);
    await climb();
    expect(altitude()).toBe(from + runMP);
  });
});
