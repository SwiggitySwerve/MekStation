/**
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

import { createCampaignRootForce } from '../../campaignRootForce';
import {
  checkWizardAssignments,
  getAssignedUnitIdForPilot,
  initialRosterPilotEntry,
  resolvePilotAssignmentsForSubmit,
  wizardPilotName,
  wizardPilotOptions,
} from '../wizardEnrollment';

describe('wizard enrollment facts', () => {
  it('names pilots by wizard position from one', () => {
    expect([0, 1, 9].map(wizardPilotName)).toEqual([
      'MechWarrior 1',
      'MechWarrior 2',
      'MechWarrior 10',
    ]);
  });

  it('registers persistent pilots with default skills and no experience', () => {
    expect(wizardPilotOptions('MechWarrior 3')).toEqual({
      identity: { name: 'MechWarrior 3' },
      type: PilotType.Persistent,
      skills: DEFAULT_PILOT_SKILLS,
      startingXp: 0,
      rank: 'MechWarrior',
    });
  });

  it('builds the initial roster entry in a stable key order', () => {
    const entry = initialRosterPilotEntry('vault-1', 'MechWarrior 1', 'iso');
    expect(entry).toEqual({
      pilotId: 'vault-1',
      pilotName: 'MechWarrior 1',
      status: CampaignPilotStatus.Active,
      wounds: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      recoveryTime: 0,
      hireDate: 'iso',
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
    });
    // Serialized envelopes are JSON, so key order is observable.
    expect(Object.keys(entry)).toEqual([
      'pilotId',
      'pilotName',
      'status',
      'wounds',
      'xp',
      'campaignXpEarned',
      'campaignKills',
      'campaignMissions',
      'recoveryTime',
      'hireDate',
      'primaryRole',
      'rankIndex',
    ]);
    expect('assignedUnitId' in entry).toBe(false);
  });

  it('pairs a lone unit with a lone pilot only when nothing was assigned', () => {
    const units = [{ id: 'u1' }];
    const pilots = [{ id: 'p1' }];
    expect(
      resolvePilotAssignmentsForSubmit({
        pilotAssignments: {},
        selectedPilots: pilots,
        selectedUnits: units,
      }),
    ).toEqual({ u1: 'p1' });
    const explicit = { u1: 'p2' };
    expect(
      resolvePilotAssignmentsForSubmit({
        pilotAssignments: explicit,
        selectedPilots: pilots,
        selectedUnits: units,
      }),
    ).toBe(explicit);
    expect(
      resolvePilotAssignmentsForSubmit({
        pilotAssignments: {},
        selectedPilots: [...pilots, { id: 'p2' }],
        selectedUnits: units,
      }),
    ).toEqual({});
  });

  it('lists assignment refusals in the order the server meets them', () => {
    const units = [
      { id: 'u1', name: 'Atlas' },
      { id: 'u2', name: 'Locust' },
      { id: 'u3', name: 'Wasp' },
    ];
    const pilots = [{ id: 'p1' }, { id: 'p2' }];
    expect(
      checkWizardAssignments({
        pilotAssignments: { u1: 'p1', ux: 'p2', u2: 'p1' },
        selectedPilots: pilots,
        selectedUnits: units,
      }).issues,
    ).toEqual([
      'Assignment ux -> p2 names an unknown unit or pilot.',
      'Pilot p1 has two units.',
      'Assign a pilot to "Wasp".',
    ]);
    expect(
      checkWizardAssignments({
        pilotAssignments: {},
        selectedPilots: [{ id: 'p1' }, { id: 'p1' }, { id: 'u1' }],
        selectedUnits: [units[0], units[0]],
      }).issues,
    ).toEqual([
      'Each roster unit needs its own id.',
      'Each pilot needs its own id.',
      'A pilot id cannot name a roster unit.',
      'Assign a pilot to "Atlas".',
      'Assign a pilot to "Atlas".',
    ]);
  });

  it('pairs a lone unit and pilot before checking coverage', () => {
    expect(
      checkWizardAssignments({
        pilotAssignments: {},
        selectedPilots: [{ id: 'p1' }],
        selectedUnits: [{ id: 'u1', name: 'Atlas' }],
      }),
    ).toEqual({ assignments: { u1: 'p1' }, issues: [] });
  });

  // Ids such as `constructor` pass the id grammar but name inherited keys.
  it.each(['constructor', 'toString', 'hasOwnProperty'])(
    'does not read an assignment for %s from Object.prototype',
    (unitId) => {
      expect(
        checkWizardAssignments({
          pilotAssignments: { u2: 'p2' },
          selectedPilots: [{ id: 'p1' }, { id: 'p2' }],
          selectedUnits: [
            { id: unitId, name: 'Atlas' },
            { id: 'u2', name: 'Locust' },
          ],
        }).issues,
      ).toEqual(['Assign a pilot to "Atlas".']);
    },
  );

  it('finds the unit assigned to a pilot', () => {
    expect(getAssignedUnitIdForPilot({ u1: 'p1', u2: 'p2' }, 'p2')).toBe('u2');
    expect(getAssignedUnitIdForPilot({ u1: 'p1' }, 'p9')).toBeUndefined();
  });

  it('creates a parentless standard regiment root force with copied unit ids', () => {
    const unitIds = ['u1', 'u2'];
    const force = createCampaignRootForce({
      id: 'root',
      name: 'Grey Death',
      unitIds,
      createdAt: 'c',
      updatedAt: 'u',
    });
    expect(force).toEqual({
      id: 'root',
      name: 'Grey Death',
      parentForceId: undefined,
      subForceIds: [],
      unitIds: ['u1', 'u2'],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.REGIMENT,
      createdAt: 'c',
      updatedAt: 'u',
    });
    expect('parentForceId' in force).toBe(true);
    expect(force.unitIds).not.toBe(unitIds);
  });
});
