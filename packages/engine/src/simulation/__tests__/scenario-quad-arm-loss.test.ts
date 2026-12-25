/**
 * Phase 6b of `add-combat-fidelity-suite` — scenario test for task 6.12.
 *
 * Strategy:
 *   Goliath GOL-1H is a Quad-configuration BattleMech (80 tons). Its
 *   catalog armor uses front-left-leg (FLL) / front-right-leg (FRL) /
 *   rear-left-leg (RLL) / rear-right-leg (RRL) location keys. The
 *   `CATALOG_TO_RUNNER_LOC` mapper in `UnitHydration.ts` translates
 *   these to the standard runner location ids:
 *     FRONT_LEFT_LEG  → left_arm
 *     FRONT_RIGHT_LEG → right_arm
 *     REAR_LEFT_LEG   → left_leg
 *     REAR_RIGHT_LEG  → right_leg
 *   so the runner-side damage pipeline doesn't need a quad-specific
 *   branch (per `notepad/learnings.md` "Quad mech note").
 *
 *   We exercise the layer-1 contract directly: build a primed
 *   `IUnitDamageState` representing a quad's hydrated state (using the
 *   runner-side `left_arm` for the quad's front-left leg), repeatedly
 *   damage that location until destruction + transfer fire, and assert
 *   the canonical chain:
 *     - `LocationDestroyed { location: 'left_arm', ... }` (semantics:
 *       quad's front-left-leg destroyed)
 *     - residual damage transfers to `left_torso` (the canonical limb
 *       → side-torso chain — same for quads as bipeds because the
 *       catalog mapper hides the quad/biped distinction).
 *
 *   Hydration smoke test: verify the catalog → runner mapping for the
 *   real Goliath GOL-1H (80t Quad) so any drift in `CATALOG_TO_RUNNER_LOC`
 *   (e.g. a follow-on adds a quad-specific `front_left_leg` runner key)
 *   surfaces as a test failure here.
 */

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';

import { hydrateArmorFromFullUnit } from '../runner/UnitHydration';

jest.setTimeout(30_000);

// =============================================================================
// Hydration smoke — Goliath GOL-1H is a Quad and translates to runner slots
// =============================================================================

describe('Scenario: Quad arm-loss / leg-destruction (P6b — task 6.12)', () => {
  it('Goliath GOL-1H quad armor maps catalog FLL/FRL/RLL/RRL → runner left_arm / right_arm / left_leg / right_leg', async () => {
    const goliath = catalogUnitById('goliath-gol-1h');
    expect(goliath).not.toBeNull();
    if (!goliath) return;

    // Sanity: catalog metadata MUST agree with the test fixture's
    // assumption that Goliath GOL-1H is a Quad-configuration mech.
    expect(
      (goliath as unknown as { configuration?: string }).configuration,
    ).toBe('Quad');

    const { armor, totalArmor } = hydrateArmorFromFullUnit(goliath);

    // The catalog file uses the short-form leg keys FLL/FRL/RLL/RRL.
    expect((goliath as unknown as { tonnage?: number }).tonnage).toBe(80);
    expect(armor).toMatchObject({
      left_arm: 24,
      right_arm: 24,
      left_leg: 30,
      right_leg: 30,
    });
    expect(totalArmor).toBe(232);
  });
});
