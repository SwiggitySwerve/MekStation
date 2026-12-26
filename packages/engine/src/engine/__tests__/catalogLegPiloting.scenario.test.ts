/**
 * What leg damage does to a 'Mech's piloting rolls in a player's battle
 * (TWRulesPSR.java:98-125, TripodMek.java:276-314, QuadMek.java:323-372,
 * Entity.java:8857-8935, MegaMek 48fcb2f64a1b, Total Warfare rules).
 */
import type { IPSRResolvedPayload } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { GameEventType, PSRTrigger } from '@/types/gameplay';
import {
  createPilotHitEvent,
  createPSRTriggeredEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSR';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';
import { loseLocation, loseSystem } from './damagedUnit';
import { recordEvent } from './recordEvent';

const files = catalogUnitFiles('battlemechs');
const { HIP, UPPER_LEG, LOWER_LEG, FOOT } = ActuatorType;

const ATLAS = 'Atlas AS7-D';
const SCORPION = 'Scorpion SCP-1N';
const TRIPOD = "'Scout Tripod' R-H3L-1X";

type Damage = string | readonly [location: string, actuator: ActuatorType];

/** The roll owed after 20 damage, by a pilot with piloting 5 who rolls 12. */
function check(name: string, damage: readonly Damage[], wounds = 0) {
  const file = files.find((path) => path.endsWith(`/${name}`));
  if (!file) throw new Error(`No unit file ${name}`);
  const { session, attacker } = catalogBattle(readCatalogUnit(file), 10);
  for (const hit of damage) {
    if (typeof hit === 'string') loseLocation(session, attacker.id, hit);
    else loseSystem(session, attacker.id, ...hit);
  }
  // It fell for a lost leg and is up again; this is about its next roll.
  recordEvent(session, (game, sequence) =>
    createUnitStoodEvent(
      game.id,
      sequence,
      game.currentState.turn,
      game.currentState.phase,
      attacker.id,
      12,
      10,
    ),
  );
  if (wounds > 0) {
    recordEvent(session, (game, sequence) =>
      createPilotHitEvent(
        game.id,
        sequence,
        game.currentState.turn,
        game.currentState.phase,
        attacker.id,
        wounds,
        wounds,
        'head_hit',
        true,
        true,
      ),
    );
  }
  recordEvent(session, (game, sequence) =>
    createPSRTriggeredEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      phase: game.currentState.phase,
      unitId: attacker.id,
      reason: '20+ damage this phase',
      additionalModifier: 0,
      triggerSource: PSRTrigger.PhaseDamage20Plus,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    }),
  );
  const resolved = resolvePendingPSRs(session.getSession(), () =>
    createDiceRoll(6, 6),
  ).events.find((event) => event.type === GameEventType.PSRResolved);
  const payload = resolved?.payload as IPSRResolvedPayload;
  return payload.automaticFailure ? 'fails' : payload.targetNumber;
}

const FRONT = ['left_arm', 'right_arm'];

describe("leg damage makes a 'Mech harder to pilot", () => {
  it.each<[string, readonly Damage[], number | 'fails']>([
    [ATLAS, [], 5],
    [ATLAS, [['left_leg', FOOT]], 6],
    // Each leg counts on its own.
    [
      ATLAS,
      [
        ['left_leg', FOOT],
        ['right_leg', FOOT],
      ],
      7,
    ],
    [
      ATLAS,
      [
        ['left_leg', HIP],
        ['right_leg', HIP],
      ],
      9,
    ],
    // A hip stands for the rest of its leg.
    [
      ATLAS,
      [
        ['left_leg', HIP],
        ['left_leg', UPPER_LEG],
        ['left_leg', LOWER_LEG],
      ],
      7,
    ],
    // A lost leg stands for everything in it.
    [ATLAS, ['left_leg'], 10],
    [ATLAS, [['left_leg', FOOT], 'left_leg'], 10],
    [ATLAS, ['left_leg', ['right_leg', FOOT]], 11],
    [ATLAS, ['left_leg', 'right_leg'], 'fails'],
    [ATLAS, ['left_arm'], 5],

    // A Scorpion is hard to pilot (+1); four whole legs give -2.
    [SCORPION, [], 4],
    [SCORPION, [['left_arm', FOOT]], 5],
    // One leg lost costs the bonus only.
    [SCORPION, ['left_arm'], 6],
    [SCORPION, FRONT, 11],
    [SCORPION, [...FRONT, 'left_leg'], 'fails'],

    // A tripod's dedicated pilot gives -1; three whole legs give -1 more.
    [TRIPOD, [], 3],
    [TRIPOD, [['center_leg', FOOT]], 4],
    [TRIPOD, ['center_leg'], 9],
  ])('%s with %j lost: %s', (name, damage, expected) => {
    expect(check(name, damage)).toBe(expected);
  });

  it('does not make a wounded pilot worse at it', () => {
    expect(check(ATLAS, [], 2)).toBe(5);
  });
});
