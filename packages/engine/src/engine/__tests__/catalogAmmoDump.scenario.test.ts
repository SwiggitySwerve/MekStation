/**
 * A player dumps an ammunition bin of an Atlas AS7-D. MegaMek 48fcb2f64a1b
 * TWGameManager.java:25320-25345 (ordered in one turn, dumped through the
 * next, empty at its end), ComputeToHitIsImpossible.java:189,
 * MoveStep.java:3915 (no running or jumping), TWDamageManager.java:950 (a
 * rear torso hit explodes the ammunition).
 */
import { applyDumpingAmmoExplosions } from '@/simulation/runner/phases/weaponAttackAmmoExplosions';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
  type IAmmoExplosionPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  PSRTrigger,
} from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { createPSRTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSR';
import { withAmmoDumpLimits } from '@/utils/gameplay/gameState/ammoDump';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const unit = ({ session }: ICatalogBattle, id = 'attacker') =>
  session.getSession().currentState.units[id];

const bins = (battle: ICatalogBattle, id = 'attacker') =>
  Object.values(unit(battle, id).ammoState ?? {});

const ac20Bin = (battle: ICatalogBattle, id = 'attacker') => {
  const bin = bins(battle, id).find(({ weaponType }) =>
    /ac-20/.test(weaponType),
  );
  if (!bin) throw new Error('No AC/20 bin');
  return bin;
};

const ac20 = (battle: ICatalogBattle) =>
  battle.attacker.weapons.find(({ name }) => name.includes('AC/20'))!.id;

const dumpOrders = (battle: ICatalogBattle) =>
  equipmentOrders(battle.session.getSession(), 'attacker').filter(
    ({ weaponId }) => weaponId?.startsWith('dump-ammo:'),
  );

/** The opponent holds fire, so the attacker is the unit that acts. */
function activate(battle: ICatalogBattle): void {
  battle.session.applyVolley('target', []);
}

function order(
  battle: ICatalogBattle,
  id: 'attacker' | 'target',
  binId: string,
  on = true,
): void {
  battle.session.switchEquipment(id, on, `dump-ammo:${binId}`);
}

const runMP = (battle: ICatalogBattle) =>
  resolveRuntimeMovementCapability(unit(battle), {
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
  })?.runMP;

/** The target turns its back, then takes a hit on location 7. */
function shootInTheBack(battle: ICatalogBattle, weapon = ac20(battle)) {
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
  for (const id of ['attacker', 'target']) {
    battle.session.applyMovement(
      id,
      unit(battle, id).position,
      Facing.North,
      id === 'target' ? MovementType.Walk : MovementType.Stationary,
    );
  }
  battle.nextWeaponPhase();
  return battle.fire([weapon], [6, 6, 3, 4]).events;
}

const explosions = (events: ReturnType<typeof shootInTheBack>) =>
  events
    .filter(({ type }) => type === GameEventType.AmmoExplosion)
    .map(({ payload }) => payload as IAmmoExplosionPayload)
    .filter(({ unitId }) => unitId === 'target');

describe('an Atlas AS7-D dumping ammunition', () => {
  it('is offered each loaded bin, and may cancel before dumping starts', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { binId } = ac20Bin(battle);
    activate(battle);
    expect(dumpOrders(battle).filter(({ on }) => on)).toHaveLength(
      bins(battle).length,
    );
    order(battle, 'attacker', binId);
    expect(
      dumpOrders(battle).find(
        ({ weaponId }) => weaponId === `dump-ammo:${binId}`,
      )?.on,
    ).toBe(false);
    order(battle, 'attacker', binId, false);
    battle.nextWeaponPhase();
    battle.nextWeaponPhase();
    expect(ac20Bin(battle).remainingRounds).toBe(5);
  });

  it('fires from it on the ordering turn, then neither fires nor runs', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { binId } = ac20Bin(battle);
    const rounds = () =>
      bins(battle)
        .filter((bin) => /ac-20/.test(bin.weaponType))
        .map((bin) => bin.remainingRounds);
    activate(battle);
    order(battle, 'attacker', binId);
    expect(runMP(battle)).toBe(5);
    battle.fire([ac20(battle)], [1, 1]);
    expect(unit(battle).ammoState?.[binId]?.remainingRounds).toBe(4);
    battle.nextWeaponPhase();

    expect(runMP(battle)).toBe(0);
    expect(
      withAmmoDumpLimits(unit(battle), { walkMP: 3, runMP: 5, jumpMP: 2 })
        .jumpMP,
    ).toBe(0);
    const before = rounds().reduce((sum, left) => sum + left, 0);
    battle.fire([ac20(battle)], [1, 1]);
    // The shot came from another AC/20 bin, or there was none.
    expect(unit(battle).ammoState?.[binId]?.remainingRounds).toBe(4);
    expect(rounds().reduce((sum, left) => sum + left, 0)).toBe(
      rounds().length > 1 ? before - 1 : before,
    );
    battle.nextWeaponPhase();
    expect(unit(battle).ammoState?.[binId]?.remainingRounds).toBe(0);
    expect(runMP(battle)).toBe(5);
  });

  it('may not call a walk a run while dumping', () => {
    /** What a two-hex move of this kind leaves the attacker having done. */
    function moved(dumps: boolean, type: MovementType) {
      const battle = catalogBattle(ATLAS, 6);
      activate(battle);
      if (dumps) order(battle, 'attacker', ac20Bin(battle).binId);
      do battle.session.advancePhase();
      while (
        battle.session.getSession().currentState.phase !== GamePhase.Movement
      );
      const { position } = unit(battle);
      for (const id of ['target', 'attacker']) {
        battle.session.applyMovement(
          id,
          id === 'attacker'
            ? { q: position.q, r: position.r - 2 }
            : unit(battle, id).position,
          Facing.North,
          id === 'attacker' ? type : MovementType.Stationary,
        );
      }
      return unit(battle).movementThisTurn;
    }

    expect(moved(false, MovementType.Run)).toBe(MovementType.Run);
    expect(moved(true, MovementType.Walk)).toBe(MovementType.Walk);
    expect(moved(true, MovementType.Run)).not.toBe(MovementType.Run);
  });

  it('explodes when its rear torso is hit while dumping', () => {
    const quiet = catalogBattle(ATLAS, 3);
    expect(explosions(shootInTheBack(quiet))).toEqual([]);

    const battle = catalogBattle(ATLAS, 3);
    const { binId } = ac20Bin(battle, 'target');
    order(battle, 'target', binId);
    const events = shootInTheBack(battle);
    expect(
      events.find(({ type }) => type === GameEventType.DamageApplied),
    ).toBeDefined();
    expect(explosions(events)).toEqual([
      expect.objectContaining({ binId, source: 'DumpingHit' }),
    ]);
  });

  it.each([
    ['its back', 4, 1],
    ['its front', 1, 0],
  ])(
    'that falls on %s (direction %i) sets off %i bins',
    (_side, direction, count) => {
      const battle = catalogBattle(ATLAS, 3);
      order(battle, 'target', ac20Bin(battle, 'target').binId);
      battle.nextWeaponPhase();
      const session = battle.session.getSession();
      const owed = appendEvent(
        session,
        createPSRTriggeredEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: session.currentState.phase,
          unitId: 'target',
          reason: 'Damage',
          additionalModifier: 0,
          triggerSource: 'damage',
          reasonCode: PSRTrigger.PhaseDamage20Plus,
        }),
      );
      // The check fails, the side it lands on, then hits on location 7.
      const dice = [1, 1, direction, 3, 4, 3, 4];
      const after = resolvePendingPSRs(owed, () => {
        const die = dice.shift() ?? 6;
        return createDiceRoll(die, die);
      });
      expect(explosions(after.events.slice(owed.events.length))).toHaveLength(
        count,
      );
    },
  );

  it('refuses an order that names no bin, or one already dumping', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { binId } = ac20Bin(battle, 'target');
    const events = () => battle.session.getSession().events.length;
    const none = events();
    order(battle, 'target', 'no-such-bin');
    expect(events()).toBe(none);
    order(battle, 'target', binId);
    battle.nextWeaponPhase();
    const dumping = events();
    order(battle, 'target', binId, false);
    expect(events()).toBe(dumping);
  });

  it('explodes in the automatic battle runner from a rear torso hit only', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { binId } = ac20Bin(battle, 'target');
    order(battle, 'target', binId);
    battle.nextWeaponPhase();
    const state = battle.session.getSession().currentState;
    const events: IGameEvent[] = [];
    const hit = (location: string) =>
      applyDumpingAmmoExplosions(
        {
          events,
          gameId: state.gameId,
          targetId: 'target',
          unitId: 'attacker',
          d6Roller: () => 3,
        },
        state,
        [location],
      );
    expect(hit('center_torso')).toBe(state);
    expect(
      hit('left_torso_rear').units.target.ammoState?.[binId],
    ).toMatchObject({ remainingRounds: 0 });
    expect(events[0]).toMatchObject({
      type: GameEventType.AmmoExplosion,
      payload: { binId, source: 'DumpingHit', damage: 100 },
    });
  });
});

describe('a Demolisher dumping ammunition', () => {
  const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';

  /** A dump is ordered, then the Demolisher takes an AC/20 hit in the rear. */
  function shotInTheRear(hasCase = false) {
    const unit_ = readCatalogUnit(DEMOLISHER);
    const file = {
      ...unit_,
      ...(hasCase && {
        equipment: [
          ...(unit_.equipment as readonly unknown[]),
          { id: 'iscase', name: 'ISCASE', location: 'BODY' },
        ],
      }),
    } as CatalogUnitFile;
    const battle = catalogBattle(ATLAS, 3, file);
    const { binId } = ac20Bin(battle, 'target');
    order(battle, 'target', binId);
    // With CASE the shot is small enough for the structure to hold.
    const laser = battle.attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    )!.id;
    const events = shootInTheBack(battle, hasCase ? laser : ac20(battle));
    return { battle, binId, events };
  }

  it('is offered each loaded bin, and then does not flank', () => {
    const battle = catalogBattle(DEMOLISHER, 3);
    const { binId } = ac20Bin(battle);
    activate(battle);
    expect(dumpOrders(battle)).toHaveLength(bins(battle).length);
    order(battle, 'attacker', binId);
    expect(runMP(battle)).toBe(5);
    battle.nextWeaponPhase();
    expect(runMP(battle)).toBe(0);
  });

  it('is wrecked by a rear hit, its ammunition having no structure', () => {
    const { battle, binId, events } = shotInTheRear();
    expect(explosions(events)).toEqual([
      expect.objectContaining({ binId, source: 'DumpingHit' }),
    ]);
    expect(unit(battle, 'target').ammoState?.[binId]?.remainingRounds).toBe(0);
    expect(unit(battle, 'target').destroyed).toBe(true);
  });

  it('sends the blast to its rear armor with CASE, before the hit', () => {
    const { battle, events } = shotInTheRear(true);
    expect(explosions(events)).toHaveLength(1);
    expect(unit(battle, 'target').destroyed).toBe(false);
    const rear = events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as IDamageAppliedPayload)
      .filter(({ location }) => location === VehicleLocation.REAR);
    // The blast takes the rear armor, so the shot reaches the structure.
    expect(rear).toHaveLength(2);
    expect(rear[0]?.armorRemaining).toBe(0);
  });
});
