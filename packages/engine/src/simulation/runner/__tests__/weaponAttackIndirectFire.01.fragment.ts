import type { IIndirectFireSpotterSelectedPayload } from '@/types/gameplay/IndirectFireInterfaces';

import { type IAttackDeclaredPayload, GameEventType } from '@/types/gameplay';

import {
  makeBlockedGrid,
  buildScenario,
  runPhase,
} from './weaponAttackIndirectFire.test-helpers';

// =============================================================================
// Tests
// =============================================================================

it('POSITIVE: no LOS + spotter → Indirect fire modifier + IndirectFireSpotterSelected event', () => {
  const { state, weaponsByUnit } = buildScenario({ includeSpotter: true });
  const events = runPhase({ state, weaponsByUnit, grid: makeBlockedGrid() });

  const declared = events.find(
    (e) =>
      e.type === GameEventType.AttackDeclared &&
      (e.payload as IAttackDeclaredPayload).attackerId === 'player-1',
  );
  expect(declared).toBeDefined();
  const declaredPayload = declared!.payload as IAttackDeclaredPayload;
  const indirectMod = declaredPayload.modifiers.find(
    (m) => m.name === 'Indirect fire',
  );
  expect(indirectMod).toBeDefined();
  expect(indirectMod!.value).toBeGreaterThanOrEqual(1);

  const spotterEvent = events.find(
    (e) => e.type === GameEventType.IndirectFireSpotterSelected,
  );
  expect(spotterEvent).toBeDefined();
  const spotterPayload = spotterEvent!
    .payload as IIndirectFireSpotterSelectedPayload;
  expect(spotterPayload.attackerId).toBe('player-1');
  expect(spotterPayload.spotterId).toBe('player-2');
  expect(spotterPayload.weaponId).toBe('lrm-15-1');
  expect(spotterPayload.basis).toBe('los');
});
