import type { IPilotAbilityRef, ISPADesignation } from '@/types/pilot';

import {
  projectAssignedPilotAbilities,
  projectSkirmishPilotAbilities,
} from '../pilotAbilityProjection';
import { campaignOptionalRules } from '../quirkModifiers';

const owned = (
  abilityId: string,
  designation: ISPADesignation,
): IPilotAbilityRef => ({
  abilityId,
  acquiredDate: '3050-01-01T00:00:00.000Z',
  designation,
});

const gun = (label: string): ISPADesignation => ({
  kind: 'weapon_type',
  weaponTypeId: label,
  displayLabel: label,
});

describe('choices a pilot takes into battle', () => {
  it('keeps the guns of Weapon Specialist and Sandblaster apart, in either order', () => {
    const abilities = [
      owned('weapon_specialist', gun('PPC')),
      owned('sandblaster', gun('LRM 20')),
    ];
    for (const order of [abilities, [...abilities].reverse()]) {
      expect(projectAssignedPilotAbilities({ abilities: order })).toMatchObject(
        {
          designatedWeaponType: 'PPC',
          designatedClusterWeaponType: 'LRM 20',
        },
      );
    }
  });

  it('carries the unit type of Human TRO through a skirmish setup', () => {
    const assigned = projectAssignedPilotAbilities({
      abilities: [
        owned('human_tro', {
          kind: 'unit_type',
          unitType: 'vehicle',
          displayLabel: 'Vehicle',
        }),
      ],
    });

    expect(projectSkirmishPilotAbilities(assigned)).toEqual({
      abilities: ['human_tro'],
      designatedUnitType: 'vehicle',
    });
  });
});

describe('a campaign with Use Edge off', () => {
  const abilities = [
    { abilityId: 'edge_when_tac', acquiredDate: '3050-01-01' },
  ];

  it('gives its battles the no-Edge rule only when the option is off', () => {
    expect(campaignOptionalRules({ useEdge: false })).toEqual(['edge_off']);
    expect(campaignOptionalRules({ useEdge: true })).toEqual([]);
    expect(campaignOptionalRules(undefined)).toEqual([]);
    expect(
      campaignOptionalRules({ useEdge: false, playWithoutQuirks: true }),
    ).toEqual(['quirks_off', 'edge_off']);
  });

  it('starts a pilot with no Edge points and keeps the abilities', () => {
    const on = projectAssignedPilotAbilities({ abilities }, []);
    expect(on.edgePointsRemaining).toBe(1);
    expect(projectSkirmishPilotAbilities(on, []).edgePointsRemaining).toBe(1);

    for (const off of [
      projectAssignedPilotAbilities({ abilities }, ['edge_off']),
      projectSkirmishPilotAbilities(on, ['edge_off']),
    ]) {
      expect(off).toEqual({ abilities: ['edge_when_tac'] });
    }
  });
});
