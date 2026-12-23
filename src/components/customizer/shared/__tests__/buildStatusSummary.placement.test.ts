import { getBuildStatusSummary } from '@/components/customizer/shared/buildStatusSummary';
import { CriticalSlotOverflowValidation } from '@/services/validation/rules/universal/CriticalSlotOverflowValidation';
import { UnitValidationOrchestrator } from '@/services/validation/UnitValidationOrchestrator';
import { UnitValidationRegistry } from '@/services/validation/UnitValidationRegistry';
import { MechLocation } from '@/types/construction';
import { TechBase } from '@/types/enums';
import { Era, RulesLevel } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';
import {
  issuesFor,
  mounted,
} from '@/utils/construction/slotOperations/__tests__/placement.test-helpers';
import { countValidationIssuesByTab } from '@/utils/validation/validationNavigation';

describe('getEquipmentSlotIssues placement legality', () => {
  it('makes an otherwise legal unit not legal and marks Critical Slots as an error until placed', () => {
    const registry = new UnitValidationRegistry();
    registry.registerUniversalRule(CriticalSlotOverflowValidation);
    const validator = new UnitValidationOrchestrator(registry);
    const unit = {
      id: 'placement-only',
      name: 'Placement only',
      unitType: UnitType.BATTLEMECH,
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.STANDARD,
      introductionYear: 3025,
      era: Era.LATE_SUCCESSION_WARS,
      weight: 100,
      cost: 0,
      battleValue: 0,
      slotsByLocation: {
        'Right Arm': { used: 4, max: 12, displayName: 'Right Arm' },
      },
      equipmentSlotIssues: issuesFor(mounted('PPC', 3)),
    };
    const result = validator.validate(unit);
    expect(result.isValid).toBe(false);
    expect(result.hasCriticalErrors).toBe(false);
    expect(result.errorCount).toBe(1);
    expect(result.warningCount).toBe(0);
    expect(result.results[0].errors[0]).toMatchObject({
      field: 'criticalSlots.PPC',
      severity: UnitValidationSeverity.ERROR,
    });
    expect(getBuildStatusSummary(result, []).panelHeading).toBe(
      'Not Legal · 1 error',
    );
    expect(countValidationIssuesByTab(result).criticals).toEqual({
      errors: 1,
      warnings: 0,
      infos: 0,
    });
    const placed = validator.validate({
      ...unit,
      equipmentSlotIssues: issuesFor(
        mounted('PPC', 3, {
          location: MechLocation.RIGHT_ARM,
          slots: [4, 5, 6],
        }),
      ),
    });
    expect(placed.isValid).toBe(true);
    expect(placed.errorCount).toBe(0);
  });
});
