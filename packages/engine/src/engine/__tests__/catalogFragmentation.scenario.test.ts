/**
 * Fragmentation LRMs and SRMs (MegaMek 48fcb2f64a1b LRMFragHandler.java,
 * SRMFragHandler.java): one hit of the whole rack on a platoon, nothing to any
 * other unit or to a building, and double damage to woods.
 */
import type { IAIUnitState } from '@/simulation/ai/types';
import type {
  IAttackResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { ammoFeedsAt } from '@/simulation/ai/AILoadedWeapon';
import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
import {
  buildScenario,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { roundsInBin } from '@/utils/gameplay/ammoTracking/state';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/clan-foot-point-flamer';
const TANK = 'vehicles/Bardiche Heavy Strike Tank C';
const SQUAD = 'battlearmor/Fa Shih Battle Armor [MG](Sqd4)';
const PROTO = 'protomechs/Basilisk';
const FIGHTER = 'aerospace/Lancer LX-2';

type Family = 'LRM' | 'SRM';

/** The Atlas with its first ton of one kind of missile, or all, exchanged. */
function loaded(family: Family, all = true): CatalogUnitFile {
  const unit = readCatalogUnit(ATLAS);
  let left = all ? Infinity : 1;
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot?.startsWith(`IS Ammo ${family}-`) && left-- > 0
            ? `${family} Fragmentation Ammo`
            : slot,
        ),
      ]),
    ),
  };
}

const RACK = { LRM: 20, SRM: 6 } as const;

const launcherOf = (battle: ICatalogBattle, family: Family) =>
  battle.attacker.weapons.find(({ name }) =>
    name.includes(`${family} ${RACK[family]}`),
  )!;

const ammoOf = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units.attacker.ammoState!;

/** Damage of the whole rack. */
const SALVO = { LRM: 20, SRM: 12 } as const;

const DISTANCE = { LRM: 7, SRM: 3 } as const;

/** An attack roll of 12 and a cluster roll of 11; location dice follow. */
function fire(family: Family, target: string, rounds = loaded(family)) {
  const battle = catalogBattle(rounds, DISTANCE[family], target);
  const { events } = battle.fire([launcherOf(battle, family).id], [6, 6, 6, 5]);
  return { battle, events };
}

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as T);

const damageTo = (events: readonly IGameEvent[]) =>
  payloads<IDamageAppliedPayload>(events, GameEventType.DamageApplied).filter(
    ({ unitId }) => unitId !== 'attacker',
  );

describe.each(['LRM', 'SRM'] as const)('fragmentation %ss', (family) => {
  it('come loose, a missile for each tube', () => {
    const { battle, events } = fire(family, ATLAS);
    const [bin] = Object.values(ammoOf(battle)).filter(
      ({ munition }) => munition === 'fragmentation',
    );
    const perTon = { LRM: 120, SRM: 100 }[family];
    expect(bin).toMatchObject({
      maxRounds: perTon,
      remainingRounds: perTon - RACK[family],
    });
    expect(roundsInBin(bin, launcherOf(battle, family).name)).toBe(
      Math.floor((perTon - RACK[family]) / RACK[family]),
    );
    expect(
      events.filter(({ type }) => type === GameEventType.AmmoConsumed),
    ).toHaveLength(1);
  });

  // The rack's damage all at once, not by a table row. Doubled in the open and
  // halved by this point's damage divisor of 2; it has 25 troopers.
  it('strike a platoon with the whole rack', () => {
    const { battle, events } = fire(family, PLATOON);
    const { combatState } =
      battle.session.getSession().currentState.units.target;
    expect(combatState).toMatchObject({
      state: { survivingTroopers: 25 - SALVO[family] },
    });
    expect(damageTo(events)).toHaveLength(1);
  });

  // A fighter overhead is out of an SRM's reach.
  it.each([ATLAS, TANK, SQUAD, PROTO, ...(family === 'LRM' ? [FIGHTER] : [])])(
    'do nothing to %s',
    (target) => {
      const { events } = fire(family, target);
      const [shot] = payloads<IAttackResolvedPayload>(
        events,
        GameEventType.AttackResolved,
      );
      expect(shot).toMatchObject({ hit: true, damage: 0 });
      expect(shot.location).toBeUndefined();
      expect(
        events
          .map(({ type }) => type)
          .filter(
            (type) =>
              type !== GameEventType.AttackResolved &&
              type !== GameEventType.AmmoConsumed &&
              type !== GameEventType.AttackDeclared &&
              type !== GameEventType.AttackLocked &&
              type !== GameEventType.AttacksRevealed &&
              type !== GameEventType.PhaseChanged,
          ),
      ).toEqual([]);
    },
  );

  it.each([
    [ATLAS, 0],
    [PLATOON, SALVO[family]],
  ])('do the same in the simulator: %s', (target, lost) => {
    const battle = catalogBattle(loaded(family), DISTANCE[family], target);
    const launcher = launcherOf(battle, family);
    const scene = buildScenario({
      includeSpotter: false,
      attackerWeapon: launcher,
      attackerOverrides: { ammoState: { ...ammoOf(battle) } },
    });
    const { units } = scene.state;
    const events = runPhase({
      ...scene,
      state: {
        ...scene.state,
        units: {
          ...units,
          'opponent-1': {
            ...battle.session.getSession().currentState.units.target,
            id: 'opponent-1',
            position: { q: DISTANCE[family], r: 0 },
          },
        },
      },
      botPlayer: new ScriptedAttackAI(launcher.id),
      random: new SequenceRandom([6, 6, 6, 5]),
    });
    expect(damageTo(events).reduce((sum, { damage }) => sum + damage, 0)).toBe(
      lost,
    );
    expect(
      payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved),
    ).toEqual([expect.objectContaining({ hit: true, damage: lost })]);
    expect(
      events.filter(({ type }) => type === GameEventType.AmmoConsumed),
    ).toHaveLength(1);
  });

  it.each([
    ['woods', 2],
    ['building', 0],
  ] as const)('do %s %i times the usual damage', (targetKind, factor) => {
    const strike = (rounds: CatalogUnitFile | string) => {
      const { q, r } = catalogBattle(ATLAS, 10).session.getSession()
        .currentState.units.attacker.position;
      const hex = { q, r: r - DISTANCE[family] };
      const battle = catalogBattle(rounds, 10, ATLAS, [], {
        ...(targetKind === 'woods' && { woods: [hex] }),
        ...(targetKind === 'building' && { buildings: [{ ...hex, cf: 90 }] }),
      });
      battle.session.applyHexAttack({
        attackerId: 'attacker',
        hex,
        targetKind,
        weaponIds: [launcherOf(battle, family).id],
      });
      battle.load([6, 6, 6, 5]);
      battle.session.advancePhase();
      const [shot] = payloads<IHexAttackResolvedPayload>(
        battle.session.getSession().events,
        GameEventType.HexAttackResolved,
      );
      return shot;
    };
    const usual = strike(ATLAS);
    expect(usual.damage).toBeGreaterThan(0);
    expect(strike(loaded(family))).toMatchObject({
      hit: true,
      damage: usual.damage * factor,
    });
  });
});

describe('fragmentation missiles, the computer player', () => {
  const targetOf = (kind: 'platoon' | 'mek') => {
    const { currentState } = catalogBattle(
      ATLAS,
      7,
      kind === 'platoon' ? PLATOON : ATLAS,
    ).session.getSession();
    const { combatState } = currentState.units.target;
    return {
      unitId: 'target',
      heat: 0,
      combatStateKind: combatState?.kind,
      estimatedShotContext: { unit: {}, terrainUnit: { combatState } },
    } as unknown as IAIUnitState;
  };

  it('counts them against infantry alone', () => {
    const battle = catalogBattle(loaded('LRM'), 7);
    const launcher = launcherOf(battle, 'LRM');
    const attacker = { ammoState: ammoOf(battle) };
    expect(damageAgainst(launcher, targetOf('mek'), attacker)).toBe(0);
    expect(damageAgainst(launcher, targetOf('platoon'), attacker)).toBe(
      SALVO.LRM,
    );
  });

  it('fires them at infantry and ordinary missiles at the rest', () => {
    const battle = catalogBattle(loaded('LRM', false), 7);
    const launcher = launcherOf(battle, 'LRM');
    const ammoState = ammoOf(battle);
    const firedAt = (kind: 'platoon' | 'mek') => {
      const [order] = ammoFeedsAt({ ammoState }, targetOf(kind), [launcher], 7);
      const first = Object.values(ammoState).find(
        ({ munition, weaponType }) => !munition && /lrm-20/.test(weaponType),
      )!;
      return ammoState[order?.split(':').at(-1) ?? first.binId]?.munition;
    };
    expect(firedAt('platoon')).toBe('fragmentation');
    expect(firedAt('mek')).toBeUndefined();
  });
});
