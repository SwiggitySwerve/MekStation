import type { IHexCoordinate } from '@/types/gameplay';

import {
  isECMDisrupted,
  getFriendlyECMSources,
  resolveC3ECMDisruption,
  type IECMSuite,
} from '../electronicWarfare';
import { makeECM } from './electronicWarfare.test-helpers';

describe('EW State Management', () => {
  it('destroyed ECM should not provide protection', () => {
    const state = {
      ecmSuites: [makeECM({ entityId: 'e1', teamId: 'A', operational: false })],
      activeProbes: [],
    };
    expect(getFriendlyECMSources({ q: 0, r: 0 }, 'A', state)).toEqual([]);
  });
});

describe('Complex Multi-ECM Scenarios', () => {
  it('overlapping friendly + enemy ECM: unit is both protected and disrupted', () => {
    const state = {
      ecmSuites: [
        makeECM({ entityId: 'friend', teamId: 'A', position: { q: 0, r: 0 } }),
        makeECM({ entityId: 'enemy', teamId: 'B', position: { q: 5, r: 0 } }),
      ],
      activeProbes: [],
    };
    expect(getFriendlyECMSources({ q: 3, r: 0 }, 'A', state)).toHaveLength(1);
    expect(isECMDisrupted({ q: 3, r: 0 }, 'A', state)).toBe(true);
  });
});

// =============================================================================
// ECM → C3 Disruption Integration
// =============================================================================

describe('resolveC3ECMDisruption', () => {
  it('should mark members inside enemy ECM as disrupted', () => {
    const ewState = {
      ecmSuites: [
        makeECM({
          entityId: 'enemy_ecm',
          teamId: 'B',
          position: { q: 5, r: 0 },
        }),
      ],
      activeProbes: [],
    };
    const members = [
      {
        entityId: 'c3_1',
        teamId: 'A',
        position: { q: 3, r: 0 } as IHexCoordinate,
      },
      {
        entityId: 'c3_2',
        teamId: 'A',
        position: { q: 20, r: 0 } as IHexCoordinate,
      },
    ];
    const result = resolveC3ECMDisruption(members, ewState);
    expect(result.get('c3_1')).toBe(true);
    expect(result.get('c3_2')).toBe(false);
  });

  it('should return false for all members when no enemy ECM present', () => {
    const ewState = { ecmSuites: [], activeProbes: [] };
    const members = [
      {
        entityId: 'c3_1',
        teamId: 'A',
        position: { q: 0, r: 0 } as IHexCoordinate,
      },
      {
        entityId: 'c3_2',
        teamId: 'A',
        position: { q: 5, r: 0 } as IHexCoordinate,
      },
    ];
    const result = resolveC3ECMDisruption(members, ewState);
    expect(result.get('c3_1')).toBe(false);
    expect(result.get('c3_2')).toBe(false);
  });

  it('should mark members carrying iNARC ECM pods as C3-disrupted', () => {
    const ewState = { ecmSuites: [], activeProbes: [] };
    const members = [
      {
        entityId: 'c3_1',
        teamId: 'A',
        position: { q: 0, r: 0 } as IHexCoordinate,
        iNarcPods: [{ teamId: 'B', podType: 'ecm' }],
      },
      {
        entityId: 'c3_2',
        teamId: 'A',
        position: { q: 5, r: 0 } as IHexCoordinate,
        iNarcPods: [{ teamId: 'B', podType: 'haywire' }],
      },
      {
        entityId: 'c3_3',
        teamId: 'A',
        position: { q: 6, r: 0 } as IHexCoordinate,
        iNarcPods: [{ teamId: 'B', podType: 'homing' }],
      },
    ];

    const result = resolveC3ECMDisruption(members, ewState);

    expect(result.get('c3_1')).toBe(true);
    expect(result.get('c3_2')).toBe(false);
    expect(result.get('c3_3')).toBe(false);
  });

  it('should account for ECCM countering enemy ECM', () => {
    const ewState = {
      ecmSuites: [
        makeECM({
          entityId: 'enemy_ecm',
          teamId: 'B',
          position: { q: 5, r: 0 },
        }),
        makeECM({
          entityId: 'friendly_eccm',
          teamId: 'A',
          mode: 'eccm',
          position: { q: 3, r: 0 },
        }),
      ],
      activeProbes: [],
    };
    const members = [
      {
        entityId: 'c3_1',
        teamId: 'A',
        position: { q: 3, r: 0 } as IHexCoordinate,
      },
    ];
    const result = resolveC3ECMDisruption(members, ewState);
    expect(result.get('c3_1')).toBe(false);
  });
});
