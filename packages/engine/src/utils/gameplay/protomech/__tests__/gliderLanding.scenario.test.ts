/**
 * A glider that cannot stay up comes down when the phase ends (MegaMek
 * 48fcb2f64 TWGameManager.java:18347-18357, 19091-19096).
 */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { GamePhase } from '@/types/gameplay';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import {
  createCriticalHitResolvedEvent,
  createPilotHitEvent,
  createUnitEjectedEvent,
} from '@/utils/gameplay/gameEvents';

import { PROTO_WING_HIT_EFFECT } from '../criticalHits';

/** A Svartalfa at altitude 2 in the weapon phase: walk 4, run 6. */
function flying() {
  const { session, attacker } = catalogBattle('protomechs/Svartalfa', 6);
  session.applyRuntimeMovementState(attacker.id, {
    source: 'scenario_setup',
    protoAltitude: 2,
  });
  const altitude = () => {
    const { combatState } = session.getState().units[attacker.id]!;
    return combatState?.kind === 'proto'
      ? combatState.state.altitude
      : undefined;
  };
  expect(session.getState().phase).toBe(GamePhase.WeaponAttack);
  expect(altitude()).toBe(2);
  return { session, id: attacker.id, altitude };
}

function hitWings({ session, id }: ReturnType<typeof flying>, times: number) {
  for (let hit = 0; hit < times; hit++) {
    const { id: gameId, events, currentState } = session.getSession();
    session.appendEvent(
      createCriticalHitResolvedEvent({
        gameId,
        sequence: events.length,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: id,
        location: ProtoLocation.TORSO,
        slotIndex: 0,
        componentType: 'proto_system',
        componentName: 'Wing',
        effect: PROTO_WING_HIT_EFFECT,
        destroyed: false,
      }),
    );
  }
}

it('comes down once it can run fewer than 4 MP', () => {
  for (const [hits, left] of [
    [1, 2],
    [2, 0],
  ] as const) {
    const glider = flying();
    hitWings(glider, hits);
    glider.session.advancePhase();
    expect(glider.altitude()).toBe(left);
  }
});

function knockOut(glider: ReturnType<typeof flying>) {
  const { id, events, currentState } = glider.session.getSession();
  glider.session.appendEvent(
    createPilotHitEvent(
      id,
      events.length,
      currentState.turn,
      currentState.phase,
      glider.id,
      1,
      1,
      'head_hit',
      true,
      false,
    ),
  );
}

it('comes down when its pilot is out', () => {
  const glider = flying();
  knockOut(glider);
  glider.session.advancePhase();
  expect(glider.altitude()).toBe(0);
});

it('does not come down once it has left the battle', () => {
  const glider = flying();
  knockOut(glider);
  const { id, events, currentState } = glider.session.getSession();
  glider.session.appendEvent(
    createUnitEjectedEvent(
      id,
      events.length,
      currentState.turn,
      currentState.phase,
      glider.id,
      'automatic',
    ),
  );
  glider.session.advancePhase();
  expect(glider.altitude()).toBe(2);
});
