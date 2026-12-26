/**
 * The Core house rules about electronics, off by default, MegaMek 48fcb2f64:
 * C3 under enemy ECM keeps half its help (CoreRulesC3.java), active probes see
 * through smoke (CoreRulesTarget.getBAPSmokeReduction) and a Bloodhound probe
 * resists ECM in place of a Beagle (CoreRulesEquipment.isBAPActive).
 */
import type {
  IAttackDeclaredPayload,
  IGameSession,
  IHexCoordinate,
} from '@/types/gameplay';

import { createRunnerOpening } from '@/simulation/runner/SimulationRunnerOpening';
import { GameEventType, TerrainType } from '@/types/gameplay';
import {
  CORE_C3_UNDER_ECM,
  CORE_PROBE_ECM,
  CORE_PROBE_SMOKE,
} from '@/utils/gameplay/coreRules';
import { hasWorkingProbe } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { deriveState } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { probeRelief } from '@/utils/gameplay/toHit/probeRelief';

import {
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { find, payloads, plain } from './catalogQuirks.test-helpers';
import {
  estimate,
  forecast,
  laserOf,
  simulated,
} from './catalogShotNumbers.test-helpers';

const C3_SLAVE = plain('Hermes HER-4K');
const C3_MASTER = find('BattleMaster BLR-CM');
const GUARDIAN = find('Griffin GRF-2N');
const ANGEL = find('Nightstar NSR-9J (Holt)');
const BEAGLE = plain('Black Knight BL-6-KNT');
/** Carries a Bloodhound probe, which the 'Mech of that name does not. */
const BLOODHOUND = plain('Warlord BLR-2XC');
const NO_PROBE = plain('Ostsol OTL-4D');

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

/** Stand units elsewhere, as if they had walked there. */
function stand(
  battle: ICatalogBattle,
  at: Readonly<Record<string, IHexCoordinate>>,
): void {
  const held = battle.session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const units = { ...currentState.units };
  for (const [id, position] of Object.entries(at))
    units[id] = { ...units[id], position };
  const moved = { ...currentState, units };
  stampFoldRevision(moved, events);
  held.session = { ...held.session, currentState: moved };
}

const from = ({ q, r }: IHexCoordinate, dq: number, dr: number) => ({
  q: q + dq,
  r: r + dr,
});

/** Every place's number for the same shot; the declaration comes last. */
function numbers(battle: ICatalogBattle) {
  const planned = {
    forecast: forecast(battle),
    computer: estimate(battle),
    simulator: simulated(battle),
  };
  battle.session.applyAttack('attacker', 'target', [laserOf(battle).id]);
  const { toHitNumber: declared, modifiers } = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1)!;
  expect(planned).toEqual({
    forecast: declared,
    computer: declared,
    simulator: declared,
  });
  return {
    toHit: declared,
    named: (name: string) =>
      modifiers.filter((m) => m.name === name).map(({ value }) => value),
  };
}

describe('C3 under enemy ECM', () => {
  interface IC3Setting {
    readonly rules?: readonly string[];
    readonly jammed?: boolean;
    readonly distance?: number;
    /** A hill hides the target from the spotter. */
    readonly hidden?: boolean;
    readonly abilities?: readonly string[];
  }
  /** A long shot; the spotter stands two hexes from the target. */
  const shot = ({
    rules = [CORE_C3_UNDER_ECM],
    jammed = true,
    distance = 9,
    hidden = false,
    abilities = [],
  }: IC3Setting) => {
    const { target } = stateOf(catalogBattle(C3_SLAVE, distance)).units;
    const battle = catalogBattle(C3_SLAVE, distance, undefined, rules, {
      friend: C3_MASTER,
      foe: GUARDIAN,
      abilities: { attacker: abilities },
      hills: hidden ? [{ ...from(target.position, 1, 0), level: 4 }] : [],
    });
    stand(battle, {
      friend: from(target.position, 2, 0),
      foe: from(target.position, jammed ? 4 : -12, jammed ? 0 : 6),
    });
    return numbers(battle);
  };

  it('keeps half the bonus with the rule on, none without it', () => {
    const clear = shot({ jammed: false });
    const half = shot({});
    const none = shot({ rules: [] });
    // Long range is +4, the spotter's short range 0.
    expect(half.toHit).toBe(clear.toHit + 2);
    expect(none.toHit).toBe(clear.toHit + 4);
    expect(half.named('C3 Under ECM')).toEqual([2]);
    expect(clear.named('C3 Under ECM')).toEqual([]);
    expect(none.named('C3 Network')).toEqual([]);
  });

  it('changes nothing for a clear link', () => {
    expect(shot({ jammed: false }).toHit).toBe(
      shot({ jammed: false, rules: [] }).toHit,
    );
  });

  it('rounds half of a medium shot down', () => {
    const clear = shot({ jammed: false, distance: 7 });
    expect(shot({ distance: 7 }).toHit).toBe(clear.toHit + 1);
  });

  it('halves what a sniper pays for the range', () => {
    const abilities = ['sniper'];
    const clear = shot({ jammed: false, abilities });
    expect(shot({ rules: [], abilities }).toHit).toBe(clear.toHit + 2);
    expect(shot({ abilities }).toHit).toBe(clear.toHit + 1);
  });

  it('needs a spotter that sees the target, which a clear link does not', () => {
    const plainShot = shot({ rules: [] });
    expect(shot({ hidden: true }).toHit).toBe(plainShot.toHit);
    expect(shot({ hidden: true, jammed: false }).toHit).toBe(
      shot({ jammed: false }).toHit,
    );
  });
});

describe('an active probe and smoke', () => {
  const smoke = (
    level: number,
    {
      shooter = BEAGLE,
      rules = [CORE_PROBE_SMOKE],
      distance = 4,
      onTarget = false,
      setting = {},
      ecm,
    }: {
      readonly shooter?: CatalogUnitFile;
      readonly rules?: readonly string[];
      readonly distance?: number;
      readonly onTarget?: boolean;
      readonly setting?: ICatalogBattleSetting;
      readonly ecm?: string;
    } = {},
  ) => {
    const { target } = stateOf(catalogBattle(shooter, distance)).units;
    const battle = catalogBattle(shooter, distance, undefined, rules, {
      ...setting,
      ...(ecm && { foe: ecm }),
      terrain: [
        {
          ...from(target.position, 0, onTarget ? 0 : 1),
          features: [{ type: TerrainType.Smoke, level }],
        },
      ],
    });
    if (ecm)
      stand(battle, {
        foe: from(stateOf(battle).units.attacker.position, 3, 0),
      });
    return numbers(battle);
  };
  const relief = (shot: ReturnType<typeof smoke>) =>
    shot.named('Active Probe (Smoke)');

  it.each([
    ['light', 1, 1],
    ['heavy', 2, 2],
  ])('takes %s smoke on the line off the shot', (_, level, worth) => {
    const on = smoke(level);
    const off = smoke(level, { rules: [] });
    expect(relief(on)).toEqual([-worth]);
    expect(relief(off)).toEqual([]);
    expect(on.toHit).toBe(off.toHit - worth);
  });

  it('leaves smoke past its reach, on the target or without a probe', () => {
    // A Beagle reaches four hexes.
    expect(relief(smoke(1, { distance: 5 }))).toEqual([-1]);
    expect(relief(smoke(1, { distance: 6 }))).toEqual([]);
    expect(relief(smoke(1, { onTarget: true }))).toEqual([]);
    expect(relief(smoke(1, { shooter: C3_SLAVE }))).toEqual([]);
  });

  it('stops under ECM on the unit that the probe does not resist', () => {
    const both = [CORE_PROBE_SMOKE, CORE_PROBE_ECM];
    const under = (
      shooter: CatalogUnitFile,
      ecm: string,
      rules: readonly string[] = [CORE_PROBE_SMOKE],
    ) => relief(smoke(1, { shooter, ecm, rules }));
    expect(under(BEAGLE, GUARDIAN)).toEqual([-1]);
    expect(under(BEAGLE, GUARDIAN, both)).toEqual([]);
    expect(under(BLOODHOUND, GUARDIAN)).toEqual([]);
    expect(under(BLOODHOUND, GUARDIAN, both)).toEqual([-1]);
    expect(under(BEAGLE, ANGEL)).toEqual([]);
    expect(under(BLOODHOUND, ANGEL, both)).toEqual([]);
  });

  // The line of an indirect shot is its spotter's.
  it('measures an indirect shot from the spotter, and asks for both probes', () => {
    const indirect = (
      shooter: CatalogUnitFile,
      spotter: string,
      lineFrom: string | null = 'friend',
    ) => {
      const battle = catalogBattle(shooter, 10, undefined, [CORE_PROBE_SMOKE], {
        friend: find(spotter),
      });
      const { target } = stateOf(battle).units;
      stand(battle, { friend: from(target.position, 0, 3) });
      return probeRelief({
        state: stateOf(battle),
        attackerId: 'attacker',
        targetId: 'target',
        interveningEffects: [
          {
            coord: from(target.position, 0, 1),
            terrain: TerrainType.Smoke,
            modifier: 1,
          },
        ],
        targetTerrain: [],
        lineFrom,
      }).map(({ value }) => value);
    };
    expect(indirect(BEAGLE, 'Black Knight BL-6-KNT')).toEqual([-1]);
    expect(indirect(BEAGLE, 'Atlas AS7-D')).toEqual([]);
    expect(indirect(C3_SLAVE, 'Black Knight BL-6-KNT')).toEqual([]);
    expect(indirect(BEAGLE, 'Black Knight BL-6-KNT', null)).toEqual([]);
  });
});

describe('which probe resists ECM', () => {
  const works = (
    shooter: CatalogUnitFile,
    ecm: string,
    rules: readonly string[],
  ) => {
    const battle = catalogBattle(shooter, 9, undefined, rules, { foe: ecm });
    const { position } = stateOf(battle).units.attacker;
    stand(battle, { foe: from(position, 3, 0) });
    const state = stateOf(battle);
    return hasWorkingProbe(state, state.units.attacker);
  };

  it.each([
    ['Total Warfare', [], true, false],
    ['the Core rule', [CORE_PROBE_ECM], false, true],
  ])('is by %s', (_, rules, beagle, bloodhound) => {
    expect(works(BEAGLE, GUARDIAN, rules)).toBe(beagle);
    expect(works(BLOODHOUND, GUARDIAN, rules)).toBe(bloodhound);
    expect(works(BEAGLE, ANGEL, rules)).toBe(false);
    expect(works(BLOODHOUND, ANGEL, rules)).toBe(false);
  });
});

describe('the battle keeps the switches', () => {
  const rules = [CORE_C3_UNDER_ECM, CORE_PROBE_SMOKE, CORE_PROBE_ECM];
  const marks = {
    coreC3UnderEcm: true,
    coreProbeSmoke: true,
    coreProbeEcm: true,
  };

  it('in its log, so a replay follows them', () => {
    const { session } = catalogBattle(NO_PROBE, 9, undefined, rules);
    const { id, events } = session.getSession();
    expect(deriveState(id, events)).toMatchObject(marks);
  });

  it('and adds nothing with all of them off', () => {
    const { session } = catalogBattle(NO_PROBE, 9);
    expect(Object.keys(session.getSession().currentState)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^core/)]),
    );
  });
});
