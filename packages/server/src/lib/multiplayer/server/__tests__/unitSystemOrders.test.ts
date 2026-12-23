/**
 * Hosted orders for a unit's own systems: clearing a jammed turret and
 * switching stealth armor. The server decides whether the unit may.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { recordEvent } from '@/engine/__tests__/recordEvent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GamePhase } from '@/types/gameplay/GameSessionInterfaces';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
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
async function deploy(design: string): Promise<void> {
  battle = await CrewBattle.open({
    authority: false,
    unitRefs: { 'unit-guest': design },
  });
  await battle.untilPhase(GamePhase.WeaponAttack);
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
