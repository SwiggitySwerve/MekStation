import {
  buildScenario,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
/**
 * The improved ATM's special rounds, loaded as the customizer writes them.
 * Improved Inferno heats by 2 a missile and does no damage (MegaMek 48fcb2f64
 * CLIATMHandler.java:526-640). Improved Magnetic Pulse does 1 a missile at
 * high-explosive ranges and, for every 3 warheads, +1 to hit, -1 MP, a point of
 * heat and hostile ECM until the end of the next turn (CLIATMHandler.java:
 * 929-975, MagneticPulseState.java).
 */
import {
  GameEventType,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { electronicWarfareFromUnits } from '@/utils/gameplay/electronicWarfare';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { buildWeaponAttackAttackerToHitState } from '@/utils/gameplay/toHit/stateHydration';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattleSetting,
} from './catalogBattle';

const KOSHI = 'battlemechs/5-civil-war/standard/Koshi Z';

/** The Koshi with every bin of its iATM 3s replaced. */
function withRounds(slotName: string): CatalogUnitFile {
  const unit = readCatalogUnit(KOSHI);
  const criticalSlots = Object.fromEntries(
    Object.entries(unit.criticalSlots!).map(([location, slots]) => [
      location,
      slots.map((slot) => (/Ammo iATM/i.test(slot ?? '') ? slotName : slot)),
    ]),
  );
  return { ...unit, criticalSlots };
}

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

function fire(
  slotName: string,
  dice: readonly number[],
  { distance = 8, indirect = false } = {},
) {
  const setting: ICatalogBattleSetting = indirect
    ? {
        friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
        woods: [
          { q: -2, r: 1 },
          { q: -2, r: 2 },
        ],
      }
    : {};
  const battle = catalogBattle(
    withRounds(slotName),
    distance,
    undefined,
    [],
    setting,
  );
  if (indirect) battle.nextWeaponPhase();
  const launcher = battle.attacker.weapons.find((w) => /iatm/i.test(w.name))!;
  const { events } = battle.fire(
    [launcher.id],
    dice,
    indirect ? { [launcher.id]: 'Indirect' } : undefined,
  );
  return {
    battle,
    events,
    shots: of<IAttackResolvedPayload>(events, GameEventType.AttackResolved),
    damage: of<IDamageAppliedPayload>(
      events,
      GameEventType.DamageApplied,
    ).reduce((sum, hit) => sum + hit.damage, 0),
  };
}

const IIW = 'Improved Inferno iATM/3 Ammo';

describe('iATM Improved Inferno rounds', () => {
  it('heat the target by two a missile instead of damaging it', () => {
    const shot = fire(IIW, [6, 6, 3, 4]);

    expect(shot.damage).toBe(0);
    expect(shot.shots).toEqual([
      expect.objectContaining({ damage: 0, targetHeat: 6 }),
    ]);
  });

  // One missile of three on a cluster roll of 3.
  it('keep no lock on an indirect shot', () => {
    const shot = fire(IIW, [6, 6, 1, 2], { indirect: true });

    expect(shot.shots).toEqual([
      expect.objectContaining({ damage: 0, targetHeat: 2 }),
    ]);
  });
});

const IMP = 'Improved Magnetic Pulse iATM/3 Ammo';

describe('iATM Improved Magnetic Pulse rounds', () => {
  /** What the pulse has left on the target. */
  function effects({ session }: ReturnType<typeof fire>['battle']) {
    const { units } = session.getSession().currentState;
    const { target } = units;
    const walk = { walkMP: 3, runMP: 5, jumpMP: 2 };
    return {
      toHit: buildWeaponAttackAttackerToHitState(target, 4).damageModifiers.map(
        ({ value }) => value,
      ),
      move: resolveRuntimeMovementCapability(target, walk),
      ecm: electronicWarfareFromUnits(units).ecmSuites.filter(
        (suite) => suite.entityId === 'imp:target',
      ).length,
    };
  }

  it('do a point a missile and hamper the target into the next turn', () => {
    const shot = fire(IMP, [6, 6, 3, 4]);

    expect(shot.damage).toBe(3);
    expect(shot.shots).toEqual([
      expect.objectContaining({ damage: 3, hit: true }),
    ]);
    const hampered = {
      toHit: [1],
      move: expect.objectContaining({ walkMP: 2, runMP: 3, jumpMP: 1 }),
      ecm: 1,
    };
    expect(effects(shot.battle)).toEqual(hampered);
    expect(
      shot.battle.session.getSession().currentState.units.target
        .pendingExternalHeat,
    ).toBe(1);

    shot.battle.nextWeaponPhase();
    expect(effects(shot.battle)).toEqual(hampered);
    shot.battle.nextWeaponPhase();
    expect(effects(shot.battle)).toEqual({
      toHit: [],
      move: expect.objectContaining({ walkMP: 3, runMP: 5, jumpMP: 2 }),
      ecm: 0,
    });
  });

  // Standard rounds have a long range of 15; these have 9.
  it('reach only as far as high-explosive rounds', () => {
    const { events } = fire(IMP, [6, 6, 3, 4], { distance: 10 });

    expect(of(events, GameEventType.AttackInvalid)).toHaveLength(1);
  });
});

describe('the same rounds in the simulator', () => {
  it.each([
    [IIW, { damage: 0, targetHeat: 6 }],
    [IMP, { damage: 3, ammoBinId: expect.any(String) }],
  ])('%s', (slotName, expected) => {
    const battle = catalogBattle(withRounds(slotName), 8);
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    const launcher = battle.attacker.weapons.find((w) => /iatm/i.test(w.name))!;
    const events = runPhase({
      ...buildScenario({
        includeSpotter: false,
        attackerWeapon: launcher,
        // Eight hexes from the target.
        attackerOverrides: {
          gunnery: 0,
          ammoState: { ...ammoState },
          position: { q: 2, r: 0 },
        },
      }),
      botPlayer: new ScriptedAttackAI(launcher.id),
      random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
    });

    expect(
      of<IAttackResolvedPayload>(events, GameEventType.AttackResolved),
    ).toEqual([expect.objectContaining({ hit: true, ...expected })]);
  });
});
