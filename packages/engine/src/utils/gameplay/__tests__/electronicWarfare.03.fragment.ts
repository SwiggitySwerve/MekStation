import {
  isECMDisrupted,
  getECMProtectedFlag,
  type IECMSuite,
  type IActiveProbe,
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

// MegaMek 48fcb2f64a1b CoreRulesEquipment.java:182: ECM shuts a probe off; no
// probe cancels ECM.
describe('Active probes against ECM', () => {
  it.each([
    'beagle',
    'bloodhound',
    'clan-active-probe',
    'light-active-probe',
    'watchdog-cews',
    'nova-cews',
  ] as const)('a %s probe cancels nothing, even on the same hex', (type) => {
    const state = {
      ecmSuites: [makeECM({ entityId: 'enemy', teamId: 'B' })],
      activeProbes: [makeProbe({ entityId: 'attacker', teamId: 'A', type })],
    };

    expect(isECMDisrupted({ q: 0, r: 0 }, 'A', state)).toBe(true);
    expect(getECMProtectedFlag({ q: 0, r: 0 }, 'B', 'A', state)).toBe(true);
  });
});
