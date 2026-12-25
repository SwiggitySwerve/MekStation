import { MedicalSystem, type IMedicalCheckResult } from '../medicalTypes';

describe('MedicalSystem', () => {
  it('should have exactly 3 values', () => {
    const values = Object.values(MedicalSystem);
    expect(values).toHaveLength(3);
  });

  it('should have STANDARD value', () => {
    expect(MedicalSystem.STANDARD).toBe('standard');
  });

  it('should have ADVANCED value', () => {
    expect(MedicalSystem.ADVANCED).toBe('advanced');
  });

  it('should have ALTERNATE value', () => {
    expect(MedicalSystem.ALTERNATE).toBe('alternate');
  });
});

describe('IMedicalCheckResult', () => {
  it('should support all outcome types', () => {
    const outcomes: IMedicalCheckResult['outcome'][] = [
      'healed',
      'no_change',
      'worsened',
      'permanent_healed',
      'critical_success',
      'fumble',
    ];

    outcomes.forEach((outcome) => {
      const result: IMedicalCheckResult = {
        patientId: 'person-001',
        system: MedicalSystem.STANDARD,
        roll: 8,
        targetNumber: 6,
        margin: 2,
        outcome,
        injuryId: 'inj-001',
        healingDaysReduced: 7,
        modifiers: [],
      };

      expect(result.outcome).toBe(outcome);
    });
  });
});
