import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { getCalculationService } from '@/services/construction/CalculationService';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultUnitState } from '@/unit-editor/unitState';

const baseState = createDefaultUnitState({
  id: 'preview-logic-fixture',
  name: 'Atlas AS7-D',
  tonnage: 100,
  techBase: TechBase.INNER_SPHERE,
});

describe('buildBattleMechPreviewProjection readiness', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('leaves battleValue undefined without calling CalculationService when equipment definitions are not ready', () => {
    const service = getCalculationService();
    const bvSpy = jest.spyOn(service, 'calculateBattleValue');

    const projection = buildBattleMechPreviewProjection(baseState, false);

    expect(bvSpy).not.toHaveBeenCalled();
    expect(projection.battleValue).toBeUndefined();
    expect(projection.unitConfig.battleValue).toBeUndefined();
  });

  it('reports battleValue as undefined rather than 0 when calculateBattleValue throws EquipmentRegistryNotReadyError', () => {
    const service = getCalculationService();
    jest.spyOn(service, 'calculateBattleValue').mockImplementation(() => {
      throw new EquipmentRegistryNotReadyError('calculateBattleValue');
    });

    const projection = buildBattleMechPreviewProjection(baseState, true);

    expect(projection.battleValue).toBeUndefined();
    expect(projection.unitConfig.battleValue).toBeUndefined();
  });
});
