import {
  type BlkExportService,
  getBlkExportService,
} from '@/services/conversion/BlkExportServiceCore';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import { createMockVehicleState } from './BlkExportService.test-helpers';

describe('BlkExportService', () => {
  let service: BlkExportService;

  beforeEach(() => {
    service = getBlkExportService();
  });

  describe('Tech Type Formatting', () => {
    it.each([
      [
        'Introductory rules level as Level 1',
        TechBase.INNER_SPHERE,
        RulesLevel.INTRODUCTORY,
        'IS Level 1',
      ],
      [
        'Standard rules level as Level 2',
        TechBase.INNER_SPHERE,
        RulesLevel.STANDARD,
        'IS Level 2',
      ],
      [
        'Advanced rules level as Level 3',
        TechBase.INNER_SPHERE,
        RulesLevel.ADVANCED,
        'IS Level 3',
      ],
      [
        'Experimental rules level as Level 4',
        TechBase.INNER_SPHERE,
        RulesLevel.EXPERIMENTAL,
        'IS Level 4',
      ],
      [
        'Clan tech base with a Clan prefix',
        TechBase.CLAN,
        RulesLevel.STANDARD,
        'Clan Level 2',
      ],
    ])('should format %s', (_case, techBase, rulesLevel, label) => {
      const vehicle = createMockVehicleState({ techBase, rulesLevel });
      const result = service.export(vehicle);

      expect(result.content).toContain(label);
    });
  });
});
