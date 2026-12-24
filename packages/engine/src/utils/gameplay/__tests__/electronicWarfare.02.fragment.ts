import { IHexCoordinate, RangeBracket } from '@/types/gameplay';

import {
  isInECMBubble,
  getFriendlyECMSources,
  getEnemyECMSources,
  getFriendlyECCMSources,
  calculateECCMCountering,
  resolveECMStatus,
  isAttackECMProtected,
  calculateStealthArmorModifier,
  getECMProtectedFlag,
  createEmptyEWState,
  createEWState,
  addECMSuite,
  addActiveProbe,
  ECM_RADIUS,
  STEALTH_ARMOR_MODIFIERS,
  resolveC3ECMDisruption,
  type IECMSuite,
  type IActiveProbe,
  IElectronicWarfareState,
} from '../electronicWarfare';

function makeECM(
  overrides: Partial<IECMSuite> & Pick<IECMSuite, 'entityId' | 'teamId'>,
): IECMSuite {
  return {
    type: 'guardian',
    mode: 'ecm',
    operational: true,
    position: { q: 0, r: 0 },
    ...overrides,
  };
}

function makeProbe(
  overrides: Partial<IActiveProbe> & Pick<IActiveProbe, 'entityId' | 'teamId'>,
): IActiveProbe {
  return {
    type: 'beagle',
    operational: true,
    position: { q: 0, r: 0 },
    ...overrides,
  };
}

// =============================================================================
// 14.1: ECM Bubble Tracking
// =============================================================================

describe('Stealth Armor', () => {
  it.each([
    [RangeBracket.Short, undefined],
    [RangeBracket.Medium, 1],
    [RangeBracket.Long, 2],
    [RangeBracket.Extreme, 2],
  ])('makes a shot at %s range harder by %s', (bracket, value) => {
    expect(calculateStealthArmorModifier(true, bracket, false)?.value).toBe(
      value,
    );
  });

  it('does nothing while it is off or against conventional infantry', () => {
    expect(
      calculateStealthArmorModifier(false, RangeBracket.Long, false),
    ).toBeNull();
    expect(
      calculateStealthArmorModifier(true, RangeBracket.Long, true),
    ).toBeNull();
  });

  it('stealth armor modifiers should match spec constants', () => {
    expect(STEALTH_ARMOR_MODIFIERS.short).toBe(0);
    expect(STEALTH_ARMOR_MODIFIERS.medium).toBe(1);
    expect(STEALTH_ARMOR_MODIFIERS.long).toBe(2);
  });
});

// =============================================================================
// 14.5: Active probes
// =============================================================================
