import type {
  IEnvironmentalConditions,
  LightCondition,
} from '../environmentalModifiers';

import {
  DEFAULT_ENVIRONMENTAL_CONDITIONS,
  createEnvironmentalConditions,
  calculateLightModifier,
  calculatePrecipitationModifier,
  calculateFogModifier,
  calculateBlowingSandModifier,
  calculateWindMissileModifier,
  scaleFallDamage,
  getTemperatureHeatModifier,
  calculateEnvironmentalModifiers,
  calculateEnvironmentalHeatModifier,
  calculateEnvironmentalSpecialistPhysicalToHitModifier,
  calculateEnvironmentalSpecialistRangedToHitModifier,
} from '../environmentalModifiers';

// =============================================================================
// Default Conditions
// =============================================================================

describe('calculateEnvironmentalHeatModifier', () => {
  it('should return 0 for default conditions', () => {
    const result = calculateEnvironmentalHeatModifier(
      DEFAULT_ENVIRONMENTAL_CONDITIONS,
    );
    expect(result).toBe(0);
  });

  it.each(['thin', 'trace', 'vacuum'] as const)(
    'ignores a %s atmosphere, as MegaMek does',
    (atmosphere) => {
      const conditions = createEnvironmentalConditions({ atmosphere });
      expect(calculateEnvironmentalHeatModifier(conditions)).toBe(0);
    },
  );

  it('should return +2 for extreme cold with standard atmosphere', () => {
    const conditions = createEnvironmentalConditions({
      temperature: 'extreme_cold',
    });
    expect(calculateEnvironmentalHeatModifier(conditions)).toBe(2);
  });

  it('should return -2 for extreme heat with standard atmosphere', () => {
    const conditions = createEnvironmentalConditions({
      temperature: 'extreme_heat',
    });
    expect(calculateEnvironmentalHeatModifier(conditions)).toBe(-2);
  });
});
