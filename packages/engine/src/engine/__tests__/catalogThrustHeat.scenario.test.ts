/** A fighter does not heat up by flying (Entity.java:3997-4055, MegaMek
 * 48fcb2f64a1b). */
import type { IMovementDeclaredPayload } from '@/types/gameplay';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { flyingAircraft } from '@/utils/gameplay/aerospace/flightState';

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
    const unit = session.getSession().currentState.units[attacker.id];
    const aircraft = flyingAircraft(unit);
    if (!aircraft) throw new Error('Not in flight');
    const { maxThrust: thrust, altitude } = aircraft;
    session.fly(attacker.id, { velocity: thrust, altitude, turns: [] });
    const move = session
      .getSession()
      .events.findLast((e) => e.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Initiative);

    expect(move).toMatchObject({
      unitId: attacker.id,
      movementType: MovementType.Run,
      mpUsed: thrust,
      heatGenerated: 0,
    });
    expect(session.getSession().currentState.units[attacker.id].heat).toBe(0);
  },
);
