import { RangeBracket, PSRTrigger } from '@/types/gameplay';

import {
  UNIT_QUIRK_IDS,
  calculateTargetingQuirkModifier,
  hasLowProfile,
  calculatePilotingQuirkPSRModifier,
} from '../quirkModifiers';

// =============================================================================
// Targeting Quirks (Task 12.3)
// =============================================================================

describe('Targeting Quirks', () => {
  it.each([
    ['IMPROVED_TARGETING_SHORT', RangeBracket.Short, -1],
    ['IMPROVED_TARGETING_MEDIUM', RangeBracket.Medium, -1],
    ['IMPROVED_TARGETING_LONG', RangeBracket.Long, -1],
    ['POOR_TARGETING_SHORT', RangeBracket.Short, 1],
    ['POOR_TARGETING_MEDIUM', RangeBracket.Medium, 1],
    ['POOR_TARGETING_LONG', RangeBracket.Long, 1],
  ] as const)('%s at %s range: %i', (quirk, bracket, value) => {
    const mod = calculateTargetingQuirkModifier(
      [UNIT_QUIRK_IDS[quirk]],
      bracket,
    );
    expect(mod).not.toBeNull();
    expect(mod!.value).toBe(value);
    expect(mod!.source).toBe('quirk');
  });

  it.each([
    ['IMPROVED_TARGETING_SHORT', RangeBracket.Medium],
    ['POOR_TARGETING_LONG', RangeBracket.Short],
  ] as const)('%s: no effect at %s range', (quirk, bracket) => {
    const mod = calculateTargetingQuirkModifier(
      [UNIT_QUIRK_IDS[quirk]],
      bracket,
    );
    expect(mod).toBeNull();
  });

  it('no targeting quirks: returns null', () => {
    const mod = calculateTargetingQuirkModifier([], RangeBracket.Short);
    expect(mod).toBeNull();
  });
});

// =============================================================================
// Defensive Quirks (Task 12.4)
// =============================================================================

describe('Defensive Quirks', () => {
  it('Low Profile: returns true when unit has quirk', () => {
    expect(hasLowProfile([UNIT_QUIRK_IDS.LOW_PROFILE])).toBe(true);
  });

  it('Low Profile: returns false without quirk', () => {
    expect(hasLowProfile([])).toBe(false);
  });
});

// =============================================================================
// Piloting Quirks (Task 12.5)
// =============================================================================

describe('Piloting Quirks', () => {
  it.each<[string, [PSRTrigger?], number]>([
    ['kick', [PSRTrigger.Kicked], -1],
    ['push', [PSRTrigger.Pushed], -1],
    ['20+ damage', [PSRTrigger.PhaseDamage20Plus], 0],
    ['omitted trigger', [], 0],
  ])('Stable on a %s PSR', (_label, trigger, expected) => {
    const mod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.STABLE],
      false,
      ...trigger,
    );
    expect(mod).toBe(expected);
  });

  it('Hard to Pilot: +1 to all PSRs', () => {
    const mod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.HARD_TO_PILOT],
      false,
    );
    expect(mod).toBe(1);
  });

  it('Cramped Cockpit: +1 to all piloting rolls unless pilot has Small Pilot', () => {
    const mod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.CRAMPED_COCKPIT],
      false,
    );
    expect(mod).toBe(1);

    const smallPilotMod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.CRAMPED_COCKPIT],
      false,
      PSRTrigger.PhaseDamage20Plus,
      5,
      ['small_pilot'],
    );
    expect(smallPilotMod).toBe(0);
  });

  it.each<[string, boolean, PSRTrigger, [number?], number]>([
    ['terrain at piloting 4', true, PSRTrigger.EnteringRubble, [4], -1],
    ['20+ damage at piloting 5', false, PSRTrigger.PhaseDamage20Plus, [5], -1],
    ['terrain at piloting 3', true, PSRTrigger.EnteringRubble, [3], 0],
    ['kick at piloting 5', false, PSRTrigger.Kicked, [5], 0],
    ['terrain with no skill', true, PSRTrigger.EnteringRubble, [], 0],
  ])('Easy to Pilot: %s', (_label, isTerrain, trigger, skill, expected) => {
    const mod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.EASY_TO_PILOT],
      isTerrain,
      trigger,
      ...skill,
    );
    expect(mod).toBe(expected);
  });

  it('Unbalanced: +1 for terrain PSR only', () => {
    const terrainMod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.UNBALANCED],
      true,
    );
    expect(terrainMod).toBe(1);

    const nonTerrainMod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.UNBALANCED],
      false,
    );
    expect(nonTerrainMod).toBe(0);
  });

  it('Stable + Cramped Cockpit stack: net 0', () => {
    const mod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.STABLE, UNIT_QUIRK_IDS.CRAMPED_COCKPIT],
      false,
      PSRTrigger.Kicked,
    );
    expect(mod).toBe(0);
  });

  it('no piloting quirks: 0', () => {
    const mod = calculatePilotingQuirkPSRModifier([], false);
    expect(mod).toBe(0);
  });

  it.each([
    [PSRTrigger.StandingUp, 2],
    [PSRTrigger.PhaseDamage20Plus, 0],
  ])('No Arms on a %s PSR: %i', (trigger, expected) => {
    const mod = calculatePilotingQuirkPSRModifier(
      [UNIT_QUIRK_IDS.NO_ARMS],
      false,
      trigger,
    );
    expect(mod).toBe(expected);
  });
});
