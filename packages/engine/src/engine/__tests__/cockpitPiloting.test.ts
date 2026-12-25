/**
 * A small or torso-mounted cockpit makes every piloting roll harder (MegaMek
 * 48fcb2f64 Mek.java:4166-4188), from the catalog Mek a player launches to
 * the number the battle rolls against. So do the unlike legs of a FrankenMek
 * (Mek.java:4119-4128).
 */
import type { IPSRResolvedPayload } from '@/types/gameplay';

import { GameEventType, GameSide, PSRTrigger } from '@/types/gameplay';
import {
  createCriticalHitResolvedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSR';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import { projectRosterStandUpPsr } from '@/utils/gameplay/standUpRules';

import { catalogTurnUnit } from '../adapters/__tests__/catalogTurnUnit.test-support';
import { GameEngine } from '../GameEngine';

const SMALL = 'battlemechs/4-clan-invasion/standard/Copperhead CPR-HD-004.json';
const TORSO = 'battlemechs/4-clan-invasion/standard/Hunchback HBK-7X-4.json';
const STANDARD = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json';
/** Its left leg is a 65-ton 'Mech's and its right leg a 90-ton one's. */
const FRANKEN =
  'battlemechs/5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json';
const PILOTING = 5;

function launch(rel: string, abilities: readonly string[] = []) {
  const units = [
    { ...catalogTurnUnit(rel), id: 'p' },
    { ...catalogTurnUnit(STANDARD, GameSide.Opponent), id: 'o' },
  ];
  return new GameEngine({ seed: 3 })
    .createInteractiveSession(
      [units[0]],
      [units[1]],
      units.map(({ id, side }) => ({
        id,
        name: id,
        side,
        unitRef: id,
        pilotRef: id,
        gunnery: 4,
        piloting: PILOTING,
        ...(id === 'p' ? { abilities } : {}),
      })),
    )
    .getSession();
}

type Session = ReturnType<typeof launch>;

function rolledTarget(session: Session): number | undefined {
  const owed = appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      unitId: 'p',
      reason: '20+ damage this phase',
      additionalModifier: 0,
      triggerSource: PSRTrigger.PhaseDamage20Plus,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    }),
  );
  const resolved = resolvePendingPSRs(owed, () =>
    createDiceRoll(6, 6),
  ).events.find((event) => event.type === GameEventType.PSRResolved);
  return (resolved?.payload as IPSRResolvedPayload | undefined)?.targetNumber;
}

function withSensorHits(session: Session, location: string, slots: number[]) {
  return slots.reduce(
    (next, slotIndex) =>
      appendEvent(
        next,
        createCriticalHitResolvedEvent({
          gameId: next.id,
          sequence: next.events.length,
          turn: next.currentState.turn,
          phase: next.currentState.phase,
          unitId: 'p',
          location,
          slotIndex,
          componentType: 'sensor',
          componentName: 'Sensors',
          effect: 'Sensor hit',
          destroyed: true,
        }),
      ),
    session,
  );
}

it.each([
  ['a standard cockpit', STANDARD, [], PILOTING],
  ['a small cockpit', SMALL, [], PILOTING + 1],
  ['a small cockpit and Small Pilot', SMALL, ['small_pilot'], PILOTING],
  ['a torso-mounted cockpit', TORSO, [], PILOTING + 1],
  ['a torso cockpit and Small Pilot', TORSO, ['small_pilot'], PILOTING + 1],
  ['a FrankenMek with legs of two tonnages', FRANKEN, [], PILOTING + 2],
])('rolls %s against the right number', (_name, rel, abilities, expected) => {
  const session = launch(rel, abilities);
  expect(rolledTarget(session)).toBe(expected);
  expect(
    projectRosterStandUpPsr(
      session.currentState.units.p,
      session.units[0],
      undefined,
      'normal',
      [],
      undefined,
    ).targetNumber,
  ).toBe(expected);
});

it('adds 4 once a torso-mounted cockpit loses both head sensors', () => {
  const session = launch(TORSO);
  const head = (session.units[0].criticalSlotManifest?.head ?? [])
    .filter((slot) => slot.componentType === 'sensor')
    .map((slot) => slot.slotIndex);
  expect(head).toHaveLength(2);

  expect(rolledTarget(withSensorHits(session, 'head', head.slice(1)))).toBe(6);
  expect(rolledTarget(withSensorHits(session, 'head', head))).toBe(10);
});
