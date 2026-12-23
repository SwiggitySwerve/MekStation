/** A fighter does not heat up by flying (Entity.java:3997-4055, MegaMek
 * 48fcb2f64a1b). */
import type { IMovementDeclaredPayload } from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';

import { catalogBattle, catalogUnitFiles } from './catalogBattle';

const fighters = catalogUnitFiles('aerospace');

it.each(['Ahab AHB-443', 'Boeing Jump Bomber', 'Aquarius Escort'])(
  'does not heat a %s that flies at full thrust',
  (name) => {
    const file = fighters.find((path) => path.endsWith(`/${name}`));
    if (!file) throw new Error(`No unit file ${name}`);
    const { session, attacker } = catalogBattle(file, 10);
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Movement);
    const { position } = session.getSession().currentState.units[attacker.id];

    session.applyMovement(
      attacker.id,
      { q: position.q, r: position.r - 1 },
      Facing.North,
      MovementType.Run,
    );
    const move = session
      .getSession()
      .events.findLast((e) => e.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Initiative);

    expect(move).toMatchObject({
      unitId: attacker.id,
      movementType: MovementType.Run,
      heatGenerated: 0,
    });
    expect(session.getSession().currentState.units[attacker.id].heat).toBe(0);
  },
);
