/**
 * Audit 2026-06-09 findings B-5 and B-6 (W1.2): pins the to-hit inputs
 * `declareAttack` feeds into `calculateToHit`.
 *
 * B-5: `targetPartialCover` was passed positionally into the
 * `applyLocalCalledShotAbilityReduction` slot of
 * `buildWeaponAttackAttackerToHitState`, so called shots WITHOUT partial
 * cover silently lost the local Sharpshooter reduction. Partial
 * cover must only ever surface as the target-state Partial Cover modifier.
 *
 * B-6: minimum range must follow MegaMek Compute.java#L1714-L1716 —
 * `(minRange > 0) && (distance <= minRange) && isGroundToGround` with
 * penalty `(minRange - distance) + 1` — and the engine commit path must use
 * the SAME volley semantics as the tactical-map projection (strictest
 * in-effect minimum across the declared weapons, ground-to-ground gated),
 * not just the primary weapon's minimum.
 */
import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  GameEventType,
  RangeBracket,
  type IAttackDeclaredPayload,
  type IGameSession,
} from '@/types/gameplay';

import { declareAttack } from '../gameSessionCore';
import {
  buildLrmAttack,
  buildMediumLaserAttack,
  setupWeaponAttackSession,
} from './declareAttack.test-helpers';

// Returns the AttackDeclared payload appended after `initialEventCount`.
function declaredPayloadSince(
  result: IGameSession,
  initialEventCount: number,
): IAttackDeclaredPayload {
  const declared = result.events
    .slice(initialEventCount)
    .find((event) => event.type === GameEventType.AttackDeclared);
  expect(declared).toBeDefined();
  return declared!.payload as IAttackDeclaredPayload;
}

describe('declareAttack called-shot reduction vs partial cover (audit B-5)', () => {
  function setupSharpshooterCalledShotSession(): IGameSession {
    const session = setupWeaponAttackSession();
    return withUnitState(session, 'attacker', {
      ...session.currentState.units.attacker,
      abilities: ['sharpshooter'],
    });
  }

  it('keeps the called-shot reduction identical when the target HAS partial cover, surfacing cover only as the Partial Cover modifier', () => {
    const session = setupSharpshooterCalledShotSession();
    const initialEventCount = session.events.length;

    const result = declareAttack(
      session,
      'attacker',
      'target',
      [buildMediumLaserAttack({ calledShot: true })],
      3,
      RangeBracket.Short,
      undefined,
      undefined,
      true,
    );

    const payload = declaredPayloadSince(result, initialEventCount);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Called Shot',
          value: 2,
          description: 'Called shot (Sharpshooter): +2',
        }),
        expect.objectContaining({
          name: 'Partial Cover',
          value: 1,
        }),
      ]),
    );
  });
});

describe('declareAttack minimum-range inputs (audit B-6)', () => {
  it('applies +1 at exactly minimum range per MegaMek Compute.java#L1714-L1716', () => {
    const session = setupWeaponAttackSession();
    const initialEventCount = session.events.length;

    const result = declareAttack(
      session,
      'attacker',
      'target',
      [buildLrmAttack()],
      6,
      RangeBracket.Short,
    );

    const payload = declaredPayloadSince(result, initialEventCount);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Minimum Range',
          value: 1,
          source: 'range',
        }),
      ]),
    );
  });

  it('uses the strictest in-effect minimum across the declared volley, matching the projection', () => {
    const session = setupWeaponAttackSession();
    const initialEventCount = session.events.length;

    // Primary weapon has no minimum; the LRM in the same volley is inside
    // its minimum 6 at distance 4. The projection charges the volley the
    // strictest in-effect minimum (+3); the commit path must agree instead
    // of reading only the primary weapon's minimum.
    const result = declareAttack(
      session,
      'attacker',
      'target',
      [buildMediumLaserAttack(), buildLrmAttack()],
      4,
      RangeBracket.Short,
    );

    const payload = declaredPayloadSince(result, initialEventCount);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Minimum Range',
          value: 3,
          source: 'range',
        }),
      ]),
    );
  });
});
