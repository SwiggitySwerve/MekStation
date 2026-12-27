// Shared by the unit-construction behavior tests: the verifier settings they start from, a validation
// outcome, and the hooks that give each test a freshly loaded catalog. The equipment file reader mock
// stays in each test file, where jest hoists it.
import { resetEquipmentLoader } from '../../../packages/engine/src/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../../../packages/engine/src/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '../../../packages/engine/src/services/equipment/EquipmentRegistry';
import { resetHandlerInitialization } from '../../../packages/engine/src/services/units/handlers/initializeHandlers';
import { resetUnitTypeRegistry } from '../../../packages/engine/src/services/units/UnitTypeRegistry';
import { resetUnitValidationRules } from '../../../packages/engine/src/services/validation/initializeUnitValidation';
import { resetUnitValidationOrchestrator } from '../../../packages/engine/src/services/validation/UnitValidationOrchestrator';
import { type IValidationOutcome } from '../unit-construction-behavior';

/** A verifier option block with all 24 settings; a test overrides what it varies. */
export const VERIFIER_SETTINGS: Readonly<Record<string, unknown>> = {
  getWeightCeilingEngine: 'HALF_TON',
  getWeightCeilingStructure: 'HALF_TON',
  getWeightCeilingArmor: 'HALF_TON',
  getWeightCeilingControls: 'HALF_TON',
  getWeightCeilingWeapons: 'TON',
  getWeightCeilingTargComp: 'TON',
  getWeightCeilingGyro: 'HALF_TON',
  getWeightCeilingTurret: 'HALF_TON',
  getWeightCeilingLifting: 'HALF_TON',
  getWeightCeilingPowerAmp: 'HALF_TON',
  getMaxOverweight: 0,
  getMinUnderweight: 1,
  showOverweightedEntity: true,
  showUnderweightEntity: false,
  showCorrectArmor: true,
  showCorrectCritical: true,
  showFailedEquip: true,
  showIncorrectIntroYear: true,
  getIntroYearMargin: 5,
  skip: false,
  getTargetingComputerCrits: 0,
  getPrintSize: 70,
  gameYear: -1,
  ammoTechLevel: 1,
};

export const okOutcome = (
  isValid: boolean,
  errors: readonly string[] = isValid ? [] : ['opaque-validation-error'],
  handlerName = 'InjectedHandler',
  parsedFailedEquipment?: readonly string[],
): IValidationOutcome => ({
  stage: 'ok',
  isValid,
  errors,
  warnings: [],
  handlerName,
  ...(parsedFailedEquipment !== undefined ? { parsedFailedEquipment } : {}),
});

/** Registers the calling test file's hooks: reset the registries and load the catalog, then reset. */
export function registerCatalogHooks(): void {
  beforeEach(async () => {
    resetHandlerInitialization();
    resetUnitTypeRegistry();
    resetUnitValidationRules();
    resetUnitValidationOrchestrator();
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  afterEach(() => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    resetHandlerInitialization();
    resetUnitTypeRegistry();
    resetUnitValidationRules();
    resetUnitValidationOrchestrator();
  });
}
