import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { performSurgery } from '../surgery';

function createMockRosterEntry(id: string, name: string): ICampaignRosterEntry {
  return {
    pilotId: id,
    pilotName: name,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date(0),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    injuries: [],
  };
}

const createMockInjury = (id: string, permanent: boolean = true): IInjury => ({
  id,
  type: 'Broken Arm',
  location: 'Left Arm',
  severity: 2,
  daysToHeal: 14,
  permanent,
  acquired: new Date('2025-01-15'),
  description: 'Fractured radius from mech ejection',
  skillModifier: -2,
  attributeModifier: 0,
});

describe('performSurgery', () => {
  it('rolls the same two dice under Advanced Medical', () => {
    const result = performSurgery(
      createMockRosterEntry('patient-1', 'John Doe'),
      createMockInjury('inj-1', true),
      createMockRosterEntry('surgeon-1', 'Dr. Smith'),
      null,
      {
        ...createDefaultCampaignOptions(),
        medicalSystem: MedicalSystem.ADVANCED,
      },
      () => 0.99,
    );

    expect(result.system).toBe(MedicalSystem.ADVANCED);
    expect(result.outcome).toBe('permanent_healed');
  });

  it('should reject surgery on non-permanent injuries', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', false);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();
    const random = () => 0.5;

    expect(() => {
      performSurgery(patient, injury, surgeon, null, options, random);
    }).toThrow('Injury must be permanent to perform surgery');
  });

  it('should remove permanent flag on success (margin >= 3)', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', true);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();

    const random = () => 0.99;

    const result = performSurgery(
      patient,
      injury,
      surgeon,
      null,
      options,
      random,
    );

    expect(result.permanentRemoved).toBe(true);
    expect(result.outcome).toBe('permanent_healed');
    expect(result.margin).toBeGreaterThanOrEqual(3);
  });

  it('should install prosthetic on partial success (margin 0-2)', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', true);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();

    let callCount = 0;
    const random = () => {
      callCount++;
      if (callCount === 1) return 0.83;
      return 0.83;
    };

    const result = performSurgery(
      patient,
      injury,
      surgeon,
      null,
      options,
      random,
    );

    expect(result.permanentRemoved).toBe(false);
    expect(result.prostheticInstalled).toBe(true);
    expect(result.outcome).toBe('healed');
    expect(result.margin).toBeGreaterThanOrEqual(0);
    expect(result.margin).toBeLessThan(3);
  });

  it('should leave injury unchanged on failure (margin < 0)', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', true);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();

    let callCount = 0;
    const random = () => {
      callCount++;
      if (callCount === 1) return 0.33;
      return 0.66;
    };

    const result = performSurgery(
      patient,
      injury,
      surgeon,
      null,
      options,
      random,
    );

    expect(result.permanentRemoved).toBe(false);
    expect(result.prostheticInstalled).toBe(false);
    expect(result.outcome).toBe('no_change');
    expect(result.margin).toBeLessThan(0);
  });

  it('should return ISurgeryResult with all required fields', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', true);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();
    const random = () => 0.5;

    const result = performSurgery(
      patient,
      injury,
      surgeon,
      null,
      options,
      random,
    );

    expect(result).toHaveProperty('patientId');
    expect(result).toHaveProperty('doctorId');
    expect(result).toHaveProperty('system');
    expect(result).toHaveProperty('roll');
    expect(result).toHaveProperty('targetNumber');
    expect(result).toHaveProperty('margin');
    expect(result).toHaveProperty('outcome');
    expect(result).toHaveProperty('injuryId');
    expect(result).toHaveProperty('healingDaysReduced');
    expect(result).toHaveProperty('modifiers');
    expect(result).toHaveProperty('permanentRemoved');
    expect(result).toHaveProperty('prostheticInstalled');
  });

  it('should use pilotId for patientId and doctorId in result', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', true);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();
    const random = () => 0.5;

    const result = performSurgery(
      patient,
      injury,
      surgeon,
      null,
      options,
      random,
    );

    expect(result.patientId).toBe(patient.pilotId);
    expect(result.doctorId).toBe(surgeon.pilotId);
  });

  it('should include surgery modifier in modifiers list', () => {
    const patient = createMockRosterEntry('patient-1', 'John Doe');
    const injury = createMockInjury('inj-1', true);
    const surgeon = createMockRosterEntry('surgeon-1', 'Dr. Smith');
    const options = createDefaultCampaignOptions();
    const random = () => 0.5;

    const result = performSurgery(
      patient,
      injury,
      surgeon,
      null,
      options,
      random,
    );

    const surgeryModifier = result.modifiers.find(
      (m: { name: string; value: number }) => m.name === 'Surgery Difficulty',
    );
    expect(surgeryModifier).toBeDefined();
    expect(surgeryModifier?.value).toBe(2);
  });
});
