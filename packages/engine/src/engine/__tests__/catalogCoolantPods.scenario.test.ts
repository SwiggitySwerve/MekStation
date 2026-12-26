/**
 * Coolant pods of published units: each sinks one more point of heat for every
 * working heat sink, once. MegaMek 48fcb2f64a1b HeatResolver.java:525-564 and
 * :1089-1128, AmmoType.java:15410-15430, TWGameManager.java:24735.
 */
import { SeededRandom } from '@/simulation/core';
import { runHeatPhase } from '@/simulation/runner/phases/postCombatHeat';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHeatPayload,
} from '@/types/gameplay';
import { selectHeatExplosionBin } from '@/utils/gameplay/ammoTracking/explosions';
import {
  coolantPodOrderId,
  coolantPodOrders,
  coolantPodUse,
} from '@/utils/gameplay/coolantPods';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import {
  createDamageAppliedEvent,
  createHeatGeneratedEvent,
} from '@/utils/gameplay/gameEvents';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

/** 13 double heat sinks and one pod. */
const PENETRATOR = 'battlemechs/6-dark-age/experimental/Penetrator PTR-8D';
/** 13 double heat sinks and six pods. */
const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CL-P3';
/** A fighter with 20 single heat sinks and two pods. */
const GOTH = 'aerospace/Goth D';

/** A battle in its second turn: in the first both units walk for a heat. */
function standing(source: string | CatalogUnitFile): ICatalogBattle {
  const battle = catalogBattle(source, 6);
  battle.nextWeaponPhase();
  return battle;
}

const unit = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

const pods = (battle: ICatalogBattle) =>
  Object.values(unit(battle).ammoState ?? {}).filter(({ weaponType }) =>
    weaponType.includes('coolant-pod'),
  );

const podsLeft = (battle: ICatalogBattle) =>
  pods(battle).reduce((sum, { remainingRounds }) => sum + remainingRounds, 0);

const order = (
  battle: ICatalogBattle,
  mode: Parameters<typeof coolantPodOrderId>[0],
) => {
  if (battle.session.getSession().currentState.phase === GamePhase.WeaponAttack)
    battle.session.applyAttack('target', 'attacker', []);
  battle.session.switchEquipment('attacker', true, coolantPodOrderId(mode));
};

function heatUp(battle: ICatalogBattle, heat: number): void {
  recordEvent(battle.session, (game, sequence) =>
    createHeatGeneratedEvent(
      game.id,
      sequence,
      game.currentState.turn,
      GamePhase.WeaponAttack,
      'attacker',
      heat - unit(battle).heat,
      'external',
      heat,
    ),
  );
}

/** Heat left when a turn that ends with `heat` is over. No die sets anything off. */
function coolFrom(battle: ICatalogBattle, heat: number): number {
  heatUp(battle, heat);
  battle.load(Array(12).fill(6));
  battle.nextWeaponPhase();
  return unit(battle).heat;
}

/** The unit with infernos in the free slot of its head. */
function withInfernoBin(file: string): CatalogUnitFile {
  const source = readCatalogUnit(file);
  return {
    ...source,
    criticalSlots: {
      ...source.criticalSlots,
      HEAD: (source.criticalSlots?.HEAD ?? []).map(
        (slot) => slot ?? 'SRM Inferno Ammo',
      ),
    },
  };
}

describe('a coolant pod', () => {
  it('is used by itself when more than 13 heat would be left', () => {
    const cool = standing(PENETRATOR);
    expect(coolFrom(cool, 39)).toBe(13);
    expect(podsLeft(cool)).toBe(1);

    const hot = standing(PENETRATOR);
    expect(coolFrom(hot, 40)).toBe(1);
    expect(podsLeft(hot)).toBe(0);
    expect(coolFrom(hot, 40)).toBe(14);
  });

  it('is used from 10 heat on by a unit that carries infernos', () => {
    const battle = standing(withInfernoBin(PENETRATOR));
    expect(
      Object.values(unit(battle).ammoState ?? {}).some(
        ({ weaponType }) => weaponType === 'srm-inferno',
      ),
    ).toBe(true);
    expect(coolFrom(battle, 35)).toBe(9);
    expect(coolFrom(battle, 36)).toBe(0);
    expect(podsLeft(battle)).toBe(0);
  });

  it('is kept, used at once or used only in full, as ordered', () => {
    const kept = standing(PENETRATOR);
    order(kept, 'off');
    expect(coolFrom(kept, 40)).toBe(14);
    expect(podsLeft(kept)).toBe(1);

    const now = standing(PENETRATOR);
    order(now, 'dump');
    expect(coolFrom(now, 27)).toBe(0);
    expect(podsLeft(now)).toBe(0);

    const full = standing(PENETRATOR);
    order(full, 'efficient');
    expect(coolFrom(full, 38)).toBe(12);
    expect(podsLeft(full)).toBe(1);
    expect(coolFrom(full, 39)).toBe(0);
    expect(podsLeft(full)).toBe(0);
  });

  it('gives way to the next one, one a turn', () => {
    const battle = standing(COLOSSUS);
    expect(podsLeft(battle)).toBe(6);
    order(battle, 'dump');
    expect(coolFrom(battle, 27)).toBe(0);
    expect(podsLeft(battle)).toBe(5);
    // The order was for one pod only; the others wait until they are needed.
    expect(coolFrom(battle, 27)).toBe(1);
    expect(podsLeft(battle)).toBe(5);
  });

  it('is lost with its location', () => {
    const battle = standing(PENETRATOR);
    const [{ location }] = pods(battle);
    recordEvent(battle.session, (game, sequence) =>
      createDamageAppliedEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        unitId: 'attacker',
        location,
        damage: 40,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    const { destroyedLocations } = unit(battle);
    expect(destroyedLocations).toContain(location);
    expect(coolantPodUse(unit(battle), 40, 13)).toBeUndefined();
    expect(coolantPodOrders(unit(battle))).toEqual([]);
  });

  it('offers what it does not already do, and no dump of its coolant', () => {
    const battle = standing(PENETRATOR);
    const offered = () =>
      equipmentOrders(battle.session.getSession(), 'attacker')
        .map(({ weaponId }) => weaponId)
        .filter((weaponId) => weaponId?.includes('coolant'));
    battle.session.applyAttack('target', 'attacker', []);
    expect(offered()).toEqual(
      (['dump', 'efficient', 'off'] as const).map(coolantPodOrderId),
    );
    battle.session.switchEquipment('attacker', true, coolantPodOrderId('off'));
    expect(offered()).toEqual(
      (['dump', 'safe', 'efficient'] as const).map(coolantPodOrderId),
    );
  });

  it('tells its share of the cooling', () => {
    const battle = standing(PENETRATOR);
    coolFrom(battle, 40);
    const told = battle.session
      .getSession()
      .events.filter(
        ({ type, actorId }) =>
          type === GameEventType.HeatDissipated && actorId === 'attacker',
      )
      .map(({ payload }) => payload as IHeatPayload);
    expect(told.at(-1)).toEqual(
      expect.objectContaining({
        amount: -39,
        breakdown: expect.objectContaining({
          baseDissipation: 26,
          coolantPod: 13,
        }),
      }),
    );
  });

  it('cools a fighter too', () => {
    const battle = standing(GOTH);
    expect(podsLeft(battle)).toBe(2);
    order(battle, 'dump');
    expect(coolFrom(battle, 41)).toBe(1);
    expect(podsLeft(battle)).toBe(1);
  });

  it('is used in a battle the computer plays alone', () => {
    const battle = standing(PENETRATOR);
    heatUp(battle, 40);
    const state = battle.session.getSession().currentState;
    const events: IGameEvent[] = [];
    const after = runHeatPhase({
      state: { ...state, phase: GamePhase.Heat },
      events,
      gameId: state.gameId,
      random: new SeededRandom(3),
    });
    expect(after.units.attacker.heat).toBe(1);
    expect(
      Object.values(after.units.attacker.ammoState ?? {}).find(
        ({ binId }) => binId === pods(battle)[0].binId,
      )?.remainingRounds,
    ).toBe(0);
    expect(
      events.filter(({ type }) => type === GameEventType.AmmoConsumed),
    ).toHaveLength(1);
  });

  it('explodes for 10 when hit, and never from heat', () => {
    const battle = standing(PENETRATOR);
    const [pod] = pods(battle);
    const game = battle.session.getSession();
    // 4 + 4 is one critical hit; 1 and 4 pick the pod, fourth in its torso.
    const dice = [4, 4, 1, 4];
    const hit = appendPhysicalCriticalChecks(game, {
      unitId: 'attacker',
      sourceUnitId: 'target',
      locations: ['left_torso'],
      d6Roller: () => dice.shift() ?? 1,
    });
    expect(
      hit.events
        .slice(game.events.length)
        .find(({ type }) => type === GameEventType.AmmoExplosion)?.payload,
    ).toMatchObject({ location: 'left_torso', damage: 10 });
    expect(
      hit.currentState.units.attacker.ammoState?.[pod.binId].remainingRounds,
    ).toBe(0);
    expect(selectHeatExplosionBin([pod], () => 10)).toBeUndefined();
  });
});
