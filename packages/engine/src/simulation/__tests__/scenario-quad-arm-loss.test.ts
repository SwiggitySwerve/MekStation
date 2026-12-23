/**
 * Phase 6b of `add-combat-fidelity-suite` — scenario test for task 6.12.
 *
 * Spec contract:
 *   openspec/changes/add-combat-fidelity-suite/specs/damage-system/spec.md
 *     - "Damage Transfer Chain" (limb → linked side torso)
 *   openspec/changes/add-combat-fidelity-suite/specs/combat-resolution/spec.md
 *     - "Location Destruction and Damage Transfer Events"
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

import type { CombatLocation } from '@/types/gameplay';
import type { IUnitDamageState } from '@/utils/gameplay/damage';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { applyDamageWithTransfer } from '@/utils/gameplay/damage/location';

import { hydrateArmorFromFullUnit } from '../runner/UnitHydration';

jest.setTimeout(30_000);

// =============================================================================
// Hydration smoke — Goliath GOL-1H is a Quad and translates to runner slots
// =============================================================================

describe('Scenario: Quad arm-loss / leg-destruction (P6b — task 6.12)', () => {
  it('Goliath GOL-1H quad armor maps catalog FLL/FRL/RLL/RRL → runner left_arm / right_arm / left_leg / right_leg', async () => {
    const service = getNodeCanonicalUnitService();
    const goliath = await service.getById('goliath-gol-1h');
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

  it('repeated left_arm (quad FLL) damage → LocationDestroyed { location: left_arm } + transfer to left_torso', () => {
    // Build a primed quad-shaped state. Tonnage 80 → structure table
    // gives arm=13, sideTorso=17. We strip armor on left_arm to
    // accelerate the structure phase; other locations stay full so
    // the transfer cascade is bounded.
    const state: IUnitDamageState = {
      armor: {
        head: 9,
        center_torso: 30,
        center_torso_rear: 19,
        left_torso: 20,
        left_torso_rear: 13,
        right_torso: 20,
        right_torso_rear: 13,
        left_arm: 0, // FLL armor stripped — every hit reaches structure.
        right_arm: 24,
        left_leg: 30,
        right_leg: 30,
      },
      rearArmor: { center_torso: 19, left_torso: 13, right_torso: 13 },
      structure: {
        head: 3,
        center_torso: 25,
        center_torso_rear: 0,
        left_torso: 17,
        left_torso_rear: 0,
        right_torso: 17,
        right_torso_rear: 0,
        left_arm: 13,
        right_arm: 13,
        left_leg: 17,
        right_leg: 17,
      },
      destroyedLocations: [],
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
    };

    // 13 damage to left_arm (= remaining structure) destroys the location.
    // Add 5 more for transfer to left_torso. Total damage = 18.
    const result = applyDamageWithTransfer(
      state,
      'left_arm' as CombatLocation,
      18,
    );

    // The applyDamageWithTransfer function returns one entry per
    // location it touched, in transfer order.
    expect(result.results.length).toBeGreaterThanOrEqual(2);

    // First entry: left_arm destroyed (FLL on the quad).
    const firstHit = result.results[0];
    expect(firstHit.location).toBe('left_arm');
    expect(firstHit.destroyed).toBe(true);
    // Structure damage equals the structure that absorbed the hit
    // (= 13 — the full pre-hit structure).
    expect(firstHit.structureDamage).toBe(13);
    // Transferred damage = total - armor - structure = 18 - 0 - 13 = 5.
    expect(firstHit.transferredDamage).toBe(5);
    expect(firstHit.transferLocation).toBe('left_torso');

    // Second entry: damage flowed to left_torso. The amount is 5
    // (transferred residual). LT had 20 armor → 5 absorbed by armor,
    // LT not destroyed.
    const secondHit = result.results[1];
    expect(secondHit.location).toBe('left_torso');
    expect(secondHit.armorDamage).toBe(5);
    expect(secondHit.destroyed).toBe(false);

    // Final state: left_arm is in destroyedLocations; left_torso
    // armor decremented; nothing else destroyed.
    expect(result.state.destroyedLocations).toContain('left_arm');
    expect(result.state.destroyedLocations).not.toContain('left_torso');
    expect(result.state.armor.left_torso).toBe(20 - 5);
  });

  it('damage equal to remaining structure destroys the limb cleanly with no transfer residual', () => {
    // Edge case — the brief's "LocationDestroyed without TransferDamage"
    // path. 13 damage with stripped armor fully consumes the 13 structure
    // points and the residual is 0 → no transfer record beyond the
    // destruction entry itself.
    const state: IUnitDamageState = {
      armor: {
        head: 9,
        center_torso: 30,
        center_torso_rear: 19,
        left_torso: 20,
        left_torso_rear: 13,
        right_torso: 20,
        right_torso_rear: 13,
        left_arm: 0,
        right_arm: 24,
        left_leg: 30,
        right_leg: 30,
      },
      rearArmor: { center_torso: 19, left_torso: 13, right_torso: 13 },
      structure: {
        head: 3,
        center_torso: 25,
        center_torso_rear: 0,
        left_torso: 17,
        left_torso_rear: 0,
        right_torso: 17,
        right_torso_rear: 0,
        left_arm: 13,
        right_arm: 13,
        left_leg: 17,
        right_leg: 17,
      },
      destroyedLocations: [],
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
    };

    const result = applyDamageWithTransfer(
      state,
      'left_arm' as CombatLocation,
      13,
    );

    // Exactly one entry — the destroyed left_arm with zero transfer.
    expect(result.results).toHaveLength(1);
    const only = result.results[0];
    expect(only.location).toBe('left_arm');
    expect(only.destroyed).toBe(true);
    expect(only.transferredDamage).toBe(0);
    expect(only.transferLocation).toBeUndefined();
  });

  it('quad rear-leg (REAR_LEFT_LEG → left_leg) destruction transfers to left_torso (canonical chain)', () => {
    // The REAR-leg → LT transfer is the same chain as a biped's leg
    // → side-torso transfer. The quad mapping makes this transparent:
    // damaging `left_leg` on the runner side IS the quad's RLL.
    const state: IUnitDamageState = {
      armor: {
        head: 9,
        center_torso: 30,
        center_torso_rear: 19,
        left_torso: 20,
        left_torso_rear: 13,
        right_torso: 20,
        right_torso_rear: 13,
        left_arm: 24,
        right_arm: 24,
        left_leg: 0, // RLL armor stripped — direct structure damage.
        right_leg: 30,
      },
      rearArmor: { center_torso: 19, left_torso: 13, right_torso: 13 },
      structure: {
        head: 3,
        center_torso: 25,
        center_torso_rear: 0,
        left_torso: 17,
        left_torso_rear: 0,
        right_torso: 17,
        right_torso_rear: 0,
        left_arm: 13,
        right_arm: 13,
        left_leg: 17, // Tonnage 80 → leg=17.
        right_leg: 17,
      },
      destroyedLocations: [],
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
    };

    // 17 + 5 = 22 damage to RLL (left_leg on runner). Destroys the
    // leg + transfers 5 residual to left_torso.
    const result = applyDamageWithTransfer(
      state,
      'left_leg' as CombatLocation,
      22,
    );

    expect(result.results.length).toBeGreaterThanOrEqual(2);
    const firstHit = result.results[0];
    expect(firstHit.location).toBe('left_leg');
    expect(firstHit.destroyed).toBe(true);
    expect(firstHit.transferLocation).toBe('left_torso');
    expect(firstHit.transferredDamage).toBe(5);

    const secondHit = result.results[1];
    expect(secondHit.location).toBe('left_torso');
  });
});
