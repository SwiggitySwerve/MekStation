import { GameSide } from '@/types/gameplay';

import { isRotaryAutocannon, isUltraAutocannon } from '../autocannonModes';
import {
  isLBXAC,
  isMissileWeapon,
  isMRM,
  isNarcCompatibleMissileWeapon,
  isAMS,
  isTAG,
  isNarc,
  isSemiGuidedLRM,
  buildINarcPodBrushOffTargetOptions,
  iNarcPodDisplayName,
  iNarcPodBrushOffTargetId,
  iNarcPodTargetKey,
  isEquivalentINarcPod,
  removeEquivalentINarcPod,
  uniqueINarcPodTargets,
} from '../specialWeaponMechanics';

describe('Special Weapon Mechanics', () => {
  describe('Weapon Type Detection', () => {
    // The ids are mount ids: the live checks drop the trailing mount index.
    it.each<[string, (id: string) => boolean, string[], string[]]>([
      [
        'should detect Ultra AC weapons',
        isUltraAutocannon,
        ['uac-5-0', 'uac-10-0', 'uac-20-0', 'ultra-ac-5-0'],
        ['ac-5-0', 'rac-5-0'],
      ],
      [
        'should detect Rotary AC weapons',
        isRotaryAutocannon,
        ['rac-2-0', 'rac-5-0', 'rotary-ac-5-0'],
        ['ac-5-0', 'uac-5-0'],
      ],
      [
        'should detect LB-X AC weapons',
        isLBXAC,
        ['lb-10-x', 'lb-5-x', 'lbx-10'],
        ['ac-10'],
      ],
      [
        'should detect missile weapons',
        isMissileWeapon,
        ['lrm-10', 'srm-4', 'mml-9', 'mrm-20', 'atm-6'],
        ['ac-10'],
      ],
      [
        'should detect NARC-compatible missile weapons separately from generic missiles',
        isNarcCompatibleMissileWeapon,
        ['lrm-10', 'srm-4', 'mml-9', 'nlrm-10'],
        ['mrm-20', 'atm-6', 'streak-srm-6'],
      ],
      ['should detect MRM weapons', isMRM, ['mrm-10', 'mrm-40'], ['lrm-10']],
      [
        'should detect AMS weapons',
        isAMS,
        ['ams', 'clan-ams', 'is-ams'],
        ['ac-5'],
      ],
      [
        'should detect TAG designators',
        isTAG,
        ['tag', 'clan-tag', 'light-tag'],
        ['ac-5'],
      ],
      ['should detect Narc beacons', isNarc, ['narc', 'inarc'], ['ac-5']],
      [
        'should detect semi-guided LRM',
        isSemiGuidedLRM,
        ['semi-guided-lrm-10', 'Semi Guided LRM 10', 'sg-lrm-5', 'SG LRM 5'],
        ['lrm-10'],
      ],
    ])('%s', (_title, predicate, matching, other) => {
      // One argument only: a detector may take a weapon name second.
      for (const id of matching)
        expect([id, predicate(id)]).toEqual([id, true]);
      for (const id of other) expect([id, predicate(id)]).toEqual([id, false]);
    });
  });

  describe('iNARC Pod Lifecycle Helpers', () => {
    /** Two homing pods of one team, Center Torso then Left Torso. */
    const homingPair = () =>
      (['Center Torso', 'Left Torso'] as const).map((location) => ({
        teamId: GameSide.Player,
        podType: 'homing' as const,
        location,
      }));

    it('treats same-team and same-type iNARC pods as the same target object regardless of hit location', () => {
      expect(
        isEquivalentINarcPod(
          {
            teamId: GameSide.Player,
            podType: 'homing',
            location: 'Center Torso',
          },
          {
            teamId: GameSide.Player,
            podType: 'homing',
            location: 'Left Torso',
          },
        ),
      ).toBe(true);
    });

    it.each([
      [GameSide.Player, 'ecm', 'player:ecm'],
      [GameSide.Opponent, 'ecm', 'opponent:ecm'],
      [GameSide.Player, 'haywire', 'player:haywire'],
    ] as const)(
      'keeps pod target keys distinct by team and pod type: %s %s',
      (teamId, podType, key) => {
        expect(iNarcPodTargetKey({ teamId, podType })).toBe(key);
      },
    );

    it('builds stable carrier-scoped Brush-Off pod object target ids', () => {
      expect(
        iNarcPodBrushOffTargetId('carrier-1', {
          teamId: GameSide.Opponent,
          podType: 'ecm',
        }),
      ).toBe('inarc-pod:carrier-1:opponent:ecm');
    });

    it('formats source-backed iNARC pod object display names', () => {
      expect(
        iNarcPodDisplayName({
          teamId: GameSide.Player,
          podType: 'nemesis',
        }),
      ).toBe('Nemesis iNarc pod from Team player');
    });

    it('collapses same-team same-type iNARC pods into one represented target option', () => {
      const pods = [
        ...homingPair(),
        {
          teamId: GameSide.Player,
          podType: 'ecm' as const,
          location: 'Right Torso',
        },
      ];

      expect(uniqueINarcPodTargets(pods)).toEqual([pods[0], pods[2]]);
    });

    it('builds independently selectable Brush-Off target options from carrier iNARC pods', () => {
      const pods = [
        ...homingPair(),
        {
          teamId: GameSide.Opponent,
          podType: 'haywire' as const,
          location: 'Right Torso',
        },
      ];

      expect(
        buildINarcPodBrushOffTargetOptions({
          carrierUnitId: 'carrier-1',
          carrierName: 'Carrier',
          pods,
        }),
      ).toEqual([
        {
          id: 'inarc-pod:carrier-1:player:homing',
          carrierUnitId: 'carrier-1',
          name: 'Carrier - Homing iNarc pod from Team player',
          selectedINarcPod: pods[0],
        },
        {
          id: 'inarc-pod:carrier-1:opponent:haywire',
          carrierUnitId: 'carrier-1',
          name: 'Carrier - Haywire iNarc pod from Team opponent',
          selectedINarcPod: pods[2],
        },
      ]);
    });

    it('removes exactly one same-team same-type pod target while preserving other pod objects', () => {
      const pods = [
        {
          teamId: GameSide.Player,
          podType: 'homing' as const,
          location: 'Center Torso',
        },
        {
          teamId: GameSide.Player,
          podType: 'ecm' as const,
          location: 'Left Torso',
        },
        {
          teamId: GameSide.Opponent,
          podType: 'homing' as const,
          location: 'Right Torso',
        },
      ];

      expect(
        removeEquivalentINarcPod(pods, {
          teamId: GameSide.Player,
          podType: 'homing',
          location: 'Head',
        }),
      ).toEqual([
        {
          teamId: GameSide.Player,
          podType: 'ecm',
          location: 'Left Torso',
        },
        {
          teamId: GameSide.Opponent,
          podType: 'homing',
          location: 'Right Torso',
        },
      ]);
    });

    it('leaves pod object arrays untouched when no same-team same-type target exists', () => {
      const pods = [
        {
          teamId: GameSide.Player,
          podType: 'haywire' as const,
          location: 'Center Torso',
        },
      ];

      expect(
        removeEquivalentINarcPod(pods, {
          teamId: GameSide.Opponent,
          podType: 'haywire',
        }),
      ).toBe(pods);
    });
  });
});
