import {
  GameEventType,
  PSRTrigger,
  type IPSRResolvedPayload,
} from '@/types/gameplay';

import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  fixedRandom,
  runScriptedMove,
} from './movementPhase.behavior.test-helpers';

it('applies No Arms to runner stand-up PSRs', () => {
  const { events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 1, r: 0 },
    {
      piloting: 5,
      prone: true,
      unitQuirks: ['no_arms'],
    },
    { random: fixedRandom(0.99) },
  );
  const resolved = events.find(
    (event) => event.type === GameEventType.PSRResolved,
  )?.payload as IPSRResolvedPayload | undefined;

  expect(resolved).toMatchObject({
    unitId: 'player-1',
    reasonCode: PSRTrigger.StandingUp,
    targetNumber: 7,
    modifiers: 2,
    roll: 12,
    passed: true,
  });
});

it('drops a unit again when the stand-up PSR fails', () => {
  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 1, r: 0 },
    {
      prone: true,
      piloting: 5,
    },
    { random: fixedRandom(0) },
  );
  const resolved = events.find(
    (event) => event.type === GameEventType.PSRResolved,
  )?.payload as IPSRResolvedPayload | undefined;

  expect(resolved).toMatchObject({
    unitId: 'player-1',
    reasonCode: PSRTrigger.StandingUp,
    targetNumber: 5,
    roll: 2,
    passed: false,
  });
  expect(events.some((event) => event.type === GameEventType.UnitStood)).toBe(
    false,
  );
  expect(
    events.find((event) => event.type === GameEventType.UnitFell)?.payload,
  ).toMatchObject({
    unitId: 'player-1',
    // The state carries no mass, so the fall uses 65 tons.
    fallDamage: 7,
    pilotDamage: 1,
    reasonCode: PSRTrigger.StandingUp,
  });
  expect(
    events.find((event) => event.type === GameEventType.PilotHit)?.payload,
  ).toMatchObject({ unitId: 'player-1', wounds: 1, source: 'fall' });
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(next.units['player-1'].prone).toBe(true);
  expect(next.units['player-1'].pendingPSRs ?? []).toEqual([]);
});
