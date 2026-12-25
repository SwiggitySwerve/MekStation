import type { IUnitValidationRuleDefinition } from '@/types/validation/UnitValidationInterfaces';

import { ArmorAllocationValidation } from './ArmorAllocationValidation';
import { BattleValueNonNegative } from './BattleValueNonNegative';
import { CostNonNegative } from './CostNonNegative';
import { CriticalSlotOverflowValidation } from './CriticalSlotOverflowValidation';
import { EntityIdRequired } from './EntityIdRequired';
import { EntityNameRequired } from './EntityNameRequired';
import { EraAvailability } from './EraAvailability';
import { FailedEquipmentValidation } from './FailedEquipmentValidation';
import { IntroductionYearValid } from './IntroductionYearValid';
import { RulesLevelCompliance } from './RulesLevelCompliance';
import { RulesLevelRequired } from './RulesLevelRequired';
import { TechBaseRequired } from './TechBaseRequired';
import { TemporalConsistency } from './TemporalConsistency';
import { ValidUnitType } from './ValidUnitType';
import { WeightNonNegative } from './WeightNonNegative';
import { WeightOverflowValidation } from './WeightOverflowValidation';

export const UNIVERSAL_VALIDATION_RULES: readonly IUnitValidationRuleDefinition[] =
  [
    EntityIdRequired,
    EntityNameRequired,
    ValidUnitType,
    TechBaseRequired,
    RulesLevelRequired,
    IntroductionYearValid,
    TemporalConsistency,
    WeightNonNegative,
    CostNonNegative,
    BattleValueNonNegative,
    EraAvailability,
    RulesLevelCompliance,
    ArmorAllocationValidation,
    WeightOverflowValidation,
    CriticalSlotOverflowValidation,
    FailedEquipmentValidation,
  ];
