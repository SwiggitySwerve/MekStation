import { MedicalSystem } from '../medicalTypes';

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
