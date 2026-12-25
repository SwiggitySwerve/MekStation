/**
 * The pilot abilities that reach piloting rolls, pilot wounds, heat rolls and
 * initiative, each read from a player's battle on catalog units.
 * Forward Observer is proved by InteractiveSession.indirectFire*.test.ts, the
 * comm implant by the indirect-fire resolver and runner tests, Street Fighter by
 * InteractiveSession.sequencedPhysicalWindows.test.ts.
 */
import type {
  IGameEvent,
  IGameUnit,
  IHex,
  IPilotHitPayload,
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  createHeatGeneratedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';
import { appendAmmoBinExplosionEvents } from '@/utils/gameplay/gameSessionAttackResolution.ammoExplosions';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSR';
import { calculateTripleCoreProcessorInitiativeBonus } from '@/utils/gameplay/initiativeModifiers';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { appendUnitFall } from '@/utils/gameplay/unitFall';

import { catalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const QUAD = 'battlemechs/6-dark-age/standard/Sarath SRTH-1OB';
const SMALL_COCKPIT =
  'battlemechs/4-clan-invasion/standard/Copperhead CPR-HD-003';

const able = (...abilities: string[]): Partial<IGameUnit> => ({ abilities });

function battle(unit: string, attackerPilot: Partial<IGameUnit>) {
  return catalogBattle(unit, 3, undefined, [], { attackerPilot });
}

/** The number a check of this kind is rolled against in the session. */
function psrTarget(
  unit: string,
  pilot: Partial<IGameUnit>,
  reasonCode: PSRTrigger,
  extra: Partial<IPSRTriggeredPayload> = {},
): number {
  const { session, attacker } = battle(unit, pilot);
  recordEvent(session, (game, sequence) =>
    createPSRTriggeredEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      phase: game.currentState.phase,
      unitId: attacker.id,
      reason: reasonCode,
      additionalModifier: 0,
      triggerSource: reasonCode,
      reasonCode,
      ...extra,
    }),
  );
  const { events } = resolvePendingPSRs(
    session.getSession(),
    diceRollerFromD6(() => 6),
  );
  return (
    events.find(({ type }) => type === GameEventType.PSRResolved)!
      .payload as IPSRResolvedPayload
  ).targetNumber as number;
}

describe('a piloting roll', () => {
  it.each([
    ['animal_mimic', QUAD, PSRTrigger.PhaseDamage20Plus, {}, -1],
    ['maneuvering_ace', ATLAS, PSRTrigger.Skidding, {}, -1],
    ['tm_mountaineer', ATLAS, PSRTrigger.EnteringRubble, {}, -1],
    ['tm_swamp_beast', ATLAS, PSRTrigger.SwampBogDown, {}, -1],
    ['tm_frogman', ATLAS, PSRTrigger.EnteringWater, { terrainLevel: 2 }, -1],
    ['tm_frogman', ATLAS, PSRTrigger.EnteringWater, { terrainLevel: 1 }, 0],
    ['small_pilot', SMALL_COCKPIT, PSRTrigger.PhaseDamage20Plus, {}, -1],
    ['vdni', ATLAS, PSRTrigger.PhaseDamage20Plus, {}, -1],
    ['bvdni', ATLAS, PSRTrigger.PhaseDamage20Plus, {}, 0],
    ['proto_dni', ATLAS, PSRTrigger.PhaseDamage20Plus, {}, -3],
  ])('%s on %s: %s %o', (ability, unit, trigger, extra, change) => {
    expect(psrTarget(unit, able(ability), trigger, extra)).toBe(
      psrTarget(unit, {}, trigger, extra) + change,
    );
  });

  it('records the depth of water a move walks into', () => {
    const { session, attacker } = battle(SMALL_COCKPIT, {});
    while (session.getSession().currentState.phase !== GamePhase.Movement) {
      session.advancePhase();
    }
    const { position, facing } =
      session.getSession().currentState.units[attacker.id];
    const ahead = { q: position.q, r: position.r - 1 };
    const hexes = session.getGrid().hexes as Map<string, IHex>;
    hexes.set(`${ahead.q},${ahead.r}`, {
      ...hexes.get(`${ahead.q},${ahead.r}`)!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Water, level: 2 },
      ]),
    });
    session.applyMovement(attacker.id, ahead, facing, MovementType.Walk);
    const check = session
      .getSession()
      .events.find(({ type }) => type === GameEventType.PSRTriggered);
    expect(check?.payload).toMatchObject({
      reasonCode: PSRTrigger.EnteringWater,
      terrainLevel: 2,
    });
  });
});

describe('an ammunition explosion', () => {
  function explode(abilities: readonly string[]) {
    const { session, attacker } = battle(ATLAS, { abilities });
    const game = session.getSession();
    const bin = Object.values(
      game.currentState.units[attacker.id].ammoState ?? {},
    )[0];
    let drawn = 0;
    const { events } = appendAmmoBinExplosionEvents({
      session: game,
      unitId: attacker.id,
      bin: { ...bin, damagePerRound: 1, remainingRounds: 1 },
      source: 'HeatInduced',
      phase: GamePhase.Heat,
      d6Roller: () => {
        drawn += 1;
        return 3;
      },
    });
    const hit = events.find(({ type }) => type === GameEventType.PilotHit)
      ?.payload as IPilotHitPayload | undefined;
    return { hit, drawn };
  }

  it.each([
    ['no ability', [], 2],
    ['iron_man', ['iron_man'], 1],
    ['pain_resistance', ['pain_resistance'], 1],
    ['artificial_pain_shunt', ['artificial_pain_shunt'], 0],
  ])('wounds a pilot with %s %s', (_name, abilities, wounds) => {
    expect(explode(abilities).hit?.wounds ?? 0).toBe(wounds);
  });
});

describe('a pilot wound from anything else', () => {
  /** A head hit from the AC/20, then four dice for consciousness. */
  function headHit(targetPilot: Partial<IGameUnit>) {
    const { attacker, fire } = catalogBattle(ATLAS, 3, undefined, [], {
      targetPilot,
    });
    const cannon = attacker.weapons.find((w) => /AC\/20/i.test(w.name))!;
    const { events } = fire([cannon.id], [6, 6, 6, 6]);
    return events
      .filter(({ type }) => type === GameEventType.PilotHit)
      .map((event: IGameEvent) => event.payload as IPilotHitPayload);
  }

  it('comes from a head hit', () => {
    expect(headHit({})).toEqual([
      expect.objectContaining({
        wounds: 1,
        consciousnessCheckRequired: true,
      }),
    ]);
  });

  it.each(['dermal_armor', 'dermal_camo_armor'])(
    'is stopped on a head hit by %s',
    (ability) => {
      expect(headHit(able(ability))).toEqual([]);
    },
  );

  // TWGameManager.java:19150.
  it('asks no consciousness roll of a pilot with a pain shunt', () => {
    expect(headHit(able('artificial_pain_shunt'))).toEqual([
      expect.objectContaining({
        wounds: 1,
        consciousnessCheckRequired: false,
      }),
    ]);
  });

  it.each(['dermal_armor', 'dermal_camo_armor', 'tsm_implant', ''])(
    'comes from a fall unless %s stops it',
    (ability) => {
      const { session, attacker } = battle(ATLAS, able(ability));
      const { events } = appendUnitFall(session.getSession(), {
        unitId: attacker.id,
        pilotingTarget: 13,
        d6Roller: () => 3,
      });
      expect(events.some(({ type }) => type === GameEventType.PilotHit)).toBe(
        ability === '',
      );
    },
  );
});

describe('the heat phase', () => {
  /** End a turn at 22 heat, 1 of it from the walk, rolling these dice and then sixes. */
  function hotTurn(pilot: Partial<IGameUnit>, dice: readonly number[]) {
    const { session, attacker, load } = battle(ATLAS, pilot);
    const from = session.getSession().events.length;
    recordEvent(session, (game, sequence) =>
      createHeatGeneratedEvent(
        game.id,
        sequence,
        game.currentState.turn,
        game.currentState.phase,
        attacker.id,
        41,
        'external',
        41,
      ),
    );
    load([...dice, ...Array<number>(40).fill(6)]);
    // Weapon, physical and heat; an explosion can end the battle here.
    for (let phase = 0; phase < 3; phase++) session.advancePhase();
    return session.getSession().events.slice(from);
  }

  it('asks one less of a Hot Dog pilot to avoid shutdown', () => {
    const target = (pilot: Partial<IGameUnit>) =>
      hotTurn(pilot, []).find(
        ({ type }) => type === GameEventType.ShutdownCheck,
      )?.payload as { targetNumber: number };
    expect(target({}).targetNumber).toBe(8);
    expect(target(able('hot_dog')).targetNumber).toBe(7);
  });

  it('lets a Hot Dog pilot avoid an ammunition explosion on a 3', () => {
    const exploded = (pilot: Partial<IGameUnit>) =>
      hotTurn(pilot, [6, 6, 1, 2]).some(
        ({ type }) => type === GameEventType.AmmoExplosion,
      );
    expect(exploded({})).toBe(true);
    expect(exploded(able('hot_dog'))).toBe(false);
  });
});

describe('initiative', () => {
  it('gives a Triple-Core Processor with VDNI 2', () => {
    const bonus = (...abilities: string[]) => {
      const { session, attacker } = battle(ATLAS, able(...abilities));
      const state = session.getSession().currentState;
      return calculateTripleCoreProcessorInitiativeBonus(
        state.units[attacker.id],
        state,
      );
    };
    expect(bonus('triple_core_processor', 'vdni')).toBe(2);
    expect(bonus('triple_core_processor')).toBe(0);
  });
});
