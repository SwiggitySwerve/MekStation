import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { roll2d6 } from '../../utils/campaignDice';
import { standardMedicalCheck, naturalHealing } from '../standardMedical';
import { person } from './medicalPeople.test-helpers';

/** Cycles through `values`. */
function createMockRandom(values: number[]) {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index++;
    return value;
  };
}

/** A doctor or patient with no vault pilot. */
function createTestEntry(
  pilotId: string,
  overrides?: Partial<ICampaignRosterEntry>,
): ICampaignRosterEntry {
  return person(pilotId, {
    pilotName: 'Test Person',
    hireDate: new Date(0),
    injuries: [],
    ...overrides,
  });
}

function createTestInjury(overrides?: Partial<IInjury>): IInjury {
  return {
    id: 'inj-' + Math.random().toString(36).substring(7),
    type: 'Broken Arm',
    location: 'Left Arm',
    severity: 2,
    daysToHeal: 14,
    permanent: false,
    acquired: new Date(),
    ...overrides,
  };
}

describe('roll2d6', () => {
  it('should roll between 2 and 12', () => {
    // Test with multiple random values
    const random = createMockRandom([0.0, 0.5, 1.0]);

    const roll1 = roll2d6(random);
    const roll2 = roll2d6(random);
    const roll3 = roll2d6(random);

    expect(roll1).toBeGreaterThanOrEqual(2);
    expect(roll1).toBeLessThanOrEqual(12);
    expect(roll2).toBeGreaterThanOrEqual(2);
    expect(roll2).toBeLessThanOrEqual(12);
    expect(roll3).toBeGreaterThanOrEqual(2);
    expect(roll3).toBeLessThanOrEqual(12);
  });

  it('should be deterministic with seeded random', () => {
    const random1 = createMockRandom([0.5]);
    const random2 = createMockRandom([0.5]);

    const roll1 = roll2d6(random1);
    const roll2 = roll2d6(random2);

    expect(roll1).toBe(roll2);
  });
});

describe('standardMedicalCheck', () => {
  let patient: ICampaignRosterEntry;
  let doctor: ICampaignRosterEntry;
  let injury: IInjury;
  let options: ICampaignOptions;

  beforeEach(() => {
    patient = createTestEntry('patient', { injuries: [] });
    doctor = createTestEntry('doctor', {
      primaryRole: CampaignPersonnelRole.DOCTOR,
    });
    injury = createTestInjury({ daysToHeal: 14 });
    options = createDefaultCampaignOptions();
  });

  describe('with doctor present', () => {
    it('should return healed outcome on successful roll', () => {
      // Medicine skill = 7 (stub), need roll >= 7
      // Mock random to produce roll of 7 (0.5 = 3, 0.5 = 4, sum = 7)
      const random = createMockRandom([0.5, 0.5]);

      const result = standardMedicalCheck(
        patient,
        injury,
        doctor,
        null,
        options,
        random,
      );

      expect(result.outcome).toBe('healed');
      expect(result.healingDaysReduced).toBe(injury.daysToHeal);
      expect(result.margin).toBeGreaterThanOrEqual(0);
      expect(result.system).toBe(MedicalSystem.STANDARD);
      expect(result.patientId).toBe(patient.pilotId);
      expect(result.doctorId).toBe(doctor.pilotId);
      expect(result.injuryId).toBe(injury.id);
    });

    it('should return no_change outcome on failed roll', () => {
      // Medicine skill = 7 (stub), need roll >= 7
      // Mock random to produce roll of 6 (0.25 = 2, 0.25 = 4, sum = 6)
      const random = createMockRandom([0.25, 0.25]);

      const result = standardMedicalCheck(
        patient,
        injury,
        doctor,
        null,
        options,
        random,
      );

      expect(result.outcome).toBe('no_change');
      expect(result.healingDaysReduced).toBe(0);
      expect(result.margin).toBeLessThan(0);
      expect(result.system).toBe(MedicalSystem.STANDARD);
    });

    it('should apply tougher healing modifier when multiple injuries', () => {
      const injury2 = createTestInjury({ id: 'inj-2' });
      const injury3 = createTestInjury({ id: 'inj-3' });
      const patientWithMultipleInjuries = createTestEntry('patient', {
        injuries: [injury, injury2, injury3],
      });

      const random = createMockRandom([0.5, 0.5]);

      const result = standardMedicalCheck(
        patientWithMultipleInjuries,
        injury,
        doctor,
        null,
        options,
        random,
      );

      // With 3 injuries, tougher healing modifier = 3 - 2 = 1
      // Should increase target number above base medicine skill of 7
      expect(result.targetNumber).toBeGreaterThan(7);
    });

    it('should use the doctor roster medicine skill instead of a hardcoded target', () => {
      const eliteDoctor = createTestEntry('doctor', {
        primaryRole: CampaignPersonnelRole.DOCTOR,
        medicineSkill: 5,
      });
      const random = createMockRandom([0.4, 0.4]);

      const result = standardMedicalCheck(
        patient,
        injury,
        eliteDoctor,
        null,
        options,
        random,
      );

      expect(result.targetNumber).toBe(5);
      expect(result.outcome).toBe('healed');
    });

    it('should be deterministic with seeded random', () => {
      const random1 = createMockRandom([0.5, 0.5]);
      const random2 = createMockRandom([0.5, 0.5]);

      const result1 = standardMedicalCheck(
        patient,
        injury,
        doctor,
        null,
        options,
        random1,
      );
      const result2 = standardMedicalCheck(
        patient,
        injury,
        doctor,
        null,
        options,
        random2,
      );

      expect(result1.roll).toBe(result2.roll);
      expect(result1.outcome).toBe(result2.outcome);
      expect(result1.margin).toBe(result2.margin);
    });
  });

  describe('without doctor (natural healing)', () => {
    it('should return natural healing result when doctor is null', () => {
      const random = createMockRandom([0.5]);

      const result = standardMedicalCheck(
        patient,
        injury,
        null,
        null,
        options,
        random,
      );

      expect(result.doctorId).toBeUndefined();
      expect(result.outcome).toBe('no_change');
      expect(result.healingDaysReduced).toBe(0);
    });
  });
});

describe('naturalHealing', () => {
  it('reports the Standard system with no roll, target or margin', () => {
    const result = naturalHealing(
      createTestEntry('patient'),
      createTestInjury({ daysToHeal: 14 }),
    );

    expect(result).toMatchObject({
      system: MedicalSystem.STANDARD,
      roll: 0,
      targetNumber: 0,
      margin: 0,
    });
  });
});

describe('tougher healing option', () => {
  const injuries = Array.from({ length: 4 }, () => createTestInjury());
  const tougher = (tougherHealing: boolean | undefined) =>
    standardMedicalCheck(
      createTestEntry('patient', { injuries }),
      injuries[0],
      createTestEntry('doctor'),
      null,
      { ...createDefaultCampaignOptions(), tougherHealing },
      createMockRandom([0.5]),
    ).modifiers.find((modifier) => modifier.name === 'Tougher Healing')?.value;

  it('makes the check harder by one per injury beyond two', () => {
    expect(tougher(true)).toBe(2);
  });
  it('stays on for saves from before the option', () => {
    expect(tougher(undefined)).toBe(2);
  });
  it('does nothing when off', () => {
    expect(tougher(false)).toBeUndefined();
  });
});
