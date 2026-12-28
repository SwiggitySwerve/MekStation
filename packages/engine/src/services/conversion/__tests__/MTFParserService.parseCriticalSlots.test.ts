import { MTFParserService } from '@/services/conversion/MTFParserService';

import { withRequiredMtfLines } from './MTFParser.test-helpers';

describe('MTFParserService', () => {
  let service: MTFParserService;

  beforeEach(() => {
    service = new MTFParserService();
  });

  /** The HEAD cells parsed from an Atlas file holding only that section. */
  const parseHead = (section: string) =>
    service.parse(
      withRequiredMtfLines(`
chassis:Atlas
model:AS7-D
mass:100

Head:${section}`),
    ).unit?.criticalSlots.HEAD ?? [];

  describe('parseCriticalSlots()', () => {
    it('should parse critical slots for all locations', () => {
      const mtf = `
chassis:Atlas
model:AS7-D
mass:100

Left Arm:
Shoulder
Upper Arm Actuator
Lower Arm Actuator
Hand Actuator
Medium Laser
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-

Right Arm:
Shoulder
Upper Arm Actuator
Lower Arm Actuator
Hand Actuator
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-

Head:
Life Support
Sensors
Cockpit
-Empty-
Sensors
Life Support
`;

      const result = service.parse(withRequiredMtfLines(mtf));

      expect(result.unit?.criticalSlots.LEFT_ARM).toHaveLength(12);
      expect(result.unit?.criticalSlots.LEFT_ARM[0]).toBe('Shoulder');
      expect(result.unit?.criticalSlots.LEFT_ARM[4]).toBe('Medium Laser');
      expect(result.unit?.criticalSlots.LEFT_ARM[5]).toBeNull();
      expect(result.unit?.criticalSlots.RIGHT_ARM).toHaveLength(12);
      expect(result.unit?.criticalSlots.HEAD).toHaveLength(6);
      expect(result.unit?.criticalSlots.HEAD[2]).toBe('Cockpit');
    });

    it('should pad slots to expected count', () => {
      const head = parseHead(`
Life Support
Sensors
Cockpit
`);

      expect(head).toHaveLength(6);
      expect(head[0]).toBe('Life Support');
      expect(head[1]).toBe('Sensors');
      expect(head[2]).toBe('Cockpit');
      expect(head[3]).toBeNull();
      expect(head[4]).toBeNull();
      expect(head[5]).toBeNull();
    });

    it('should trim slots if exceeding expected count', () => {
      const head = parseHead(`
Life Support
Sensors
Cockpit
Extra1
Sensors
Life Support
Extra2
Extra3
Extra4
Extra5
Extra6
Extra7
`);

      expect(head).toHaveLength(6);
      expect(head[5]).toBe('Life Support');
    });

    it('should handle empty slots', () => {
      const head = parseHead(`
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
`);

      expect(head).toHaveLength(6);
      expect(head.every((slot) => slot === null)).toBe(true);
    });

    it('should stop parsing location at section break', () => {
      const head = parseHead(`
Life Support
Sensors
Cockpit
overview:This is the overview section
`);

      expect(head).toHaveLength(6);
      expect(head[0]).toBe('Life Support');
      expect(head[1]).toBe('Sensors');
      expect(head[2]).toBe('Cockpit');
      expect(head[3]).toBeNull();
    });

    it('should skip comment lines', () => {
      const head = parseHead(`
Life Support
# This is a comment
Sensors
Cockpit
`);

      expect(head[0]).toBe('Life Support');
      expect(head[1]).toBe('Sensors');
      expect(head[2]).toBe('Cockpit');
    });
  });
});
