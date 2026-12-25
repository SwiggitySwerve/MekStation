/**
 * "Active Probes See Through Woods" (MegaMek `tacops_bap`), off by default:
 * -1 to hit through woods, or at a target in woods, with a probe that reaches
 * the target (MegaMek 48fcb2f64a1b ComputeTerrainMods.java:311-336, :400-409;
 * ranges Entity.java:6913-7015). Units are the published catalog's.
 */
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  IGameEvent,
  IGameState,
  IHexCoordinate,
  IWeaponStatus,
} from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { getSPADefinition, isOfferedSPA } from '@/lib/spa';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType, TerrainType } from '@/types/gameplay';
import { probeRange } from '@/utils/gameplay/electronicWarfare/probe';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { probeWoodsRelief } from '@/utils/gameplay/toHit/probeRelief';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { payloads, plain, unit } from './catalogQuirks.test-helpers';

/** Improved Sensors and no probe; Inner Sphere. */
const QUIRK = 'Ostsol OTL-4D';
/** Improved Sensors and no probe; Clan. */
const CLAN_QUIRK = 'Fenris E';
/** Improved Sensors beside a Beagle probe. */
const QUIRK_AND_PROBE = 'Ostscout OTT-7Jb';
/** A Beagle probe and no quirk. */
const BEAGLE = 'Black Knight BL-6-KNT';
/** A C3i computer and a probe; a C3i computer and none. */
const C3I_PROBE = 'Ostscout OTT-9CS';
const C3I_BLIND = 'Avatar AV1-OE';
const GUARDIAN = 'battlemechs/2-star-league/advanced/Griffin GRF-2N';
const ANGEL = 'battlemechs/4-clan-invasion/standard/Nightstar NSR-9J (Holt)';

const RULE_ON = ['probes_see_through_woods'];

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

interface IShotSetting extends ICatalogBattleSetting {
  readonly distance?: number;
  /** Heavy woods on the line, in the target's hex, or nowhere. */
  readonly woodsAt?: 'line' | 'target' | 'clear';
}

/** Where the two stand after the walk, which woods between them do not touch. */
function positions(shooter: CatalogUnitFile, distance: number) {
  const { attacker, target } = stateOf(catalogBattle(shooter, distance)).units;
  return { attacker: attacker.position, target: target.position };
}

function battleWith(
  shooter: CatalogUnitFile,
  rules: readonly string[],
  { distance = 4, woodsAt = 'line', ...setting }: IShotSetting = {},
): ICatalogBattle {
  const at = positions(shooter, distance);
  const woods: IHexCoordinate[] =
    woodsAt === 'clear'
      ? []
      : woodsAt === 'target'
        ? [at.target]
        : [{ q: at.target.q, r: at.target.r + 1 }];
  return catalogBattle(shooter, distance, undefined, rules, {
    ...setting,
    woods,
  });
}

const laserOf = (battle: ICatalogBattle) =>
  battle.attacker.weapons.find(({ id }) => id.includes('medium-laser'))!;

/** The number and the probe line a player's declaration records. */
function declared(battle: ICatalogBattle) {
  battle.session.applyAttack('attacker', 'target', [laserOf(battle).id]);
  const shot = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1)!;
  return {
    toHit: shot.toHitNumber,
    probe: shot.modifiers
      .filter(({ name }) => name.startsWith('Active Probe'))
      .map(({ value }) => value),
  };
}

const shot = (
  shooter: CatalogUnitFile,
  rules: readonly string[],
  setting?: IShotSetting,
) => declared(battleWith(shooter, rules, setting));

const offered = (id: string) => {
  const spa = getSPADefinition(id);
  return spa !== null && isOfferedSPA(spa);
};

describe('how far a probe reaches', () => {
  const range = (name: string, abilities?: readonly string[]) => {
    const state = stateOf(catalogBattle(unit(name), 10)).units.attacker;
    return probeRange({ ...state, ...(abilities && { abilities }) });
  };

  it.each([
    [QUIRK, 4],
    [CLAN_QUIRK, 5],
    [BEAGLE, 4],
    [QUIRK_AND_PROBE, 6],
    [C3I_BLIND, 0],
  ])('%s reaches %i hexes', (name, hexes) => {
    expect(range(name)).toBe(hexes);
  });

  it("is two hexes with battle armor's Improved Sensors", () => {
    const squad = catalogBattle(
      'battlearmor/Gray Death Infiltrator Suit (Sensors)(Sqd4)',
      10,
    );
    expect(probeRange(stateOf(squad).units.attacker)).toBe(2);
  });

  // Entity.java:6923-6949.
  it('is what the sensory implants of a platoon give', () => {
    const platoon = stateOf(catalogBattle('infantry/foot-platoon-rifle', 10))
      .units.attacker;
    const reach = (...abilities: string[]) =>
      probeRange({ ...platoon, abilities });
    expect(reach()).toBe(0);
    expect(reach('cyber_imp_audio')).toBe(2);
    expect(reach('cyber_imp_visual')).toBe(2);
    expect(reach('mm_implants')).toBe(2);
    expect(reach('enh_mm_implants')).toBe(3);
    expect(['cyber_imp_audio', 'cyber_imp_visual'].every(offered)).toBe(true);
  });

  it('gains a hex from Eagle Eyes, which alone reaches one', () => {
    expect(range(BEAGLE, ['eagle_eyes'])).toBe(5);
    expect(range(C3I_BLIND, ['eagle_eyes'])).toBe(1);
  });
});

describe('a shot with an active probe in range of the target', () => {
  it.each(['line', 'target'] as const)(
    'gets -1 with woods on the %s, only with the rule on',
    (woodsAt) => {
      const on = shot(unit(BEAGLE), RULE_ON, { woodsAt });
      const off = shot(unit(BEAGLE), [], { woodsAt });
      expect(on.probe).toEqual([-1]);
      expect(off.probe).toEqual([]);
      expect(on.toHit).toBe(off.toHit - 1);
    },
  );

  it('gets nothing in the clear or beyond the probe', () => {
    expect(shot(unit(BEAGLE), RULE_ON, { woodsAt: 'clear' }).probe).toEqual([]);
    expect(shot(unit(BEAGLE), RULE_ON, { distance: 5 }).probe).toEqual([]);
  });

  it('counts the Improved Sensors quirk as a probe', () => {
    expect(shot(unit(QUIRK), RULE_ON).probe).toEqual([-1]);
    expect(shot(plain(QUIRK), RULE_ON).probe).toEqual([]);
    expect(shot(unit(CLAN_QUIRK), RULE_ON, { distance: 5 }).probe).toEqual([
      -1,
    ]);
    expect(shot(unit(QUIRK), RULE_ON, { distance: 5 }).probe).toEqual([]);
  });
});

/** The relief on a shot through light woods, with units stood as asked. */
function relief(
  battle: ICatalogBattle,
  at: Readonly<Record<string, IHexCoordinate>>,
  change: (state: IGameState) => IGameState = (state) => state,
) {
  const state = stateOf(battle);
  const units = { ...state.units };
  for (const [id, position] of Object.entries(at)) {
    units[id] = { ...units[id], position };
  }
  return probeWoodsRelief({
    state: change({ ...state, units }),
    attackerId: 'attacker',
    targetId: 'target',
    interveningEffects: [
      { coord: { q: 0, r: 0 }, terrain: TerrainType.LightWoods, modifier: 1 },
    ],
    targetTerrain: [],
  })?.name;
}

const NEAR = { q: 0, r: 2 };
const FAR = { q: 0, r: -2 };

describe('the probe under enemy ECM', () => {
  const jammed = (foe: string, ecm: IHexCoordinate) =>
    relief(catalogBattle(unit(BEAGLE), 4, undefined, RULE_ON, { foe }), {
      attacker: NEAR,
      target: FAR,
      foe: ecm,
    });

  // ECM on the shooter's own hex is on the line, a Beagle's too
  // (ComputeTerrainMods.java:400-409 asks about the whole line).
  it.each([
    ['Guardian', GUARDIAN],
    ['Angel', ANGEL],
  ])('gives nothing through %s ECM, and again out of it', (_, foe) => {
    expect(jammed(foe, { q: 6, r: -3 })).toBeUndefined();
    expect(jammed(foe, { q: 14, r: -7 })).toBe('Active Probe');
  });
});

describe('a C3 network', () => {
  const linked = (friendAt: IHexCoordinate, ecm?: IHexCoordinate) =>
    relief(
      catalogBattle(unit(C3I_BLIND), 4, undefined, RULE_ON, {
        friend: `battlemechs/4-clan-invasion/advanced/${C3I_PROBE}`,
        ...(ecm && { foe: GUARDIAN }),
      }),
      {
        attacker: NEAR,
        target: FAR,
        friend: friendAt,
        ...(ecm && { foe: ecm }),
      },
    );

  it('lends the reach of a mate’s probe', () => {
    expect(linked({ q: 2, r: -2 })).toBe('Active Probe (C3)');
    expect(linked({ q: 12, r: -2 })).toBeUndefined();
  });

  it('lends nothing from a mate that enemy ECM cuts off', () => {
    // Six hexes from the middle of the link, farther from both lines to the
    // target.
    expect(linked({ q: 2, r: -2 }, { q: 7, r: 0 })).toBeUndefined();
  });
});

/** The composer's number for the same laser, before it is declared. */
function forecast(battle: ICatalogBattle): number | undefined {
  const weapon = laserOf(battle);
  const { forecasts } = projectComposerAssignments(
    {
      attackerId: 'attacker',
      focusedTargetId: 'target',
      composedTwist: null,
      assignments: [{ weaponId: weapon.id, targetId: 'target' }],
    } as unknown as IAttackIntentState,
    {
      active: true,
      attackerId: 'attacker',
      unit: stateOf(battle).units.attacker,
      weapons: [
        {
          ...weapon,
          ranges: {
            short: weapon.shortRange,
            medium: weapon.mediumRange,
            long: weapon.longRange,
          },
        } as unknown as IWeaponStatus,
      ],
      session: battle.session.getSession(),
      grid: battle.session.getGrid(),
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  return forecasts.get(weapon.id)?.finalToHit;
}

/** The number the computer player plans with. */
function estimate(battle: ICatalogBattle): number {
  const live = battle.session.getSession();
  const grid = createRecoveredGridFromSession(live)!;
  const [shooter, target] = (['attacker', 'target'] as const).map((id) =>
    toAIUnitState(
      live.currentState.units[id],
      (id === 'attacker' ? battle.attacker : battle.target).weapons,
      4,
    ),
  );
  const seeing = withAttackSight(shooter, [target], grid, {
    currentState: live.currentState,
    events: live.events,
    optionalRules: live.config.optionalRules,
  });
  return estimateAIAttackToHit(seeing, target, {
    weapon: laserOf(battle),
    grid,
  }).finalToHit;
}

/** The number the simulator declares for the same shot. */
function simulated(battle: ICatalogBattle): number {
  const { session, attacker } = battle;
  const live = session.getSession();
  const events: IGameEvent[] = [];
  const bot = new BotPlayer(new SeededRandom(1));
  bot.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: [laserOf(battle).id],
    },
  });
  runWeaponAttackForUnit({
    unitId: 'attacker',
    events,
    gameId: live.id,
    grid: createRecoveredGridFromSession(live),
    currentState: live.currentState,
    botPlayer: bot,
    allAIUnits: [
      toAIUnitState(live.currentState.units.attacker, attacker.weapons, 4),
    ],
    d6Roller: () => 3,
    weaponsByUnit: new Map([['attacker', attacker.weapons]]),
    getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
  });
  return (
    events.find(({ type }) => type === GameEventType.AttackDeclared)!
      .payload as IAttackDeclaredPayload
  ).toHitNumber;
}

describe('one number for the shot', () => {
  it.each([
    ['on', RULE_ON],
    ['off', []],
  ])(
    'forecast, computer and simulator match it with the rule %s',
    (_, rules) => {
      const battle = battleWith(unit(QUIRK), rules);
      const numbers = {
        forecast: forecast(battle),
        computer: estimate(battle),
        simulator: simulated(battle),
      };
      const { toHit } = declared(battle);
      expect(numbers).toEqual({
        forecast: toHit,
        computer: toHit,
        simulator: toHit,
      });
    },
  );
});
