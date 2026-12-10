import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { getCalculationService } from '@/services/construction/CalculationService';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { createDefaultUnitState } from '@/stores/unitState';
import { TechBase } from '@/types/enums/TechBase';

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

  it('leaves battleValue and cost undefined without calling CalculationService when equipment definitions are not ready', () => {
    const service = getCalculationService();
    const bvSpy = jest.spyOn(service, 'calculateBattleValue');
    const costSpy = jest.spyOn(service, 'calculateCost');

    const projection = buildBattleMechPreviewProjection(baseState, false);

    expect(bvSpy).not.toHaveBeenCalled();
    expect(costSpy).not.toHaveBeenCalled();
    expect(projection.battleValue).toBeUndefined();
    expect(projection.cost).toBeUndefined();
    expect(projection.unitConfig.battleValue).toBeUndefined();
    expect(projection.unitConfig.cost).toBeUndefined();
  });

  it('reports cost as undefined rather than 0 when calculateCost throws EquipmentRegistryNotReadyError', () => {
    const service = getCalculationService();
    jest.spyOn(service, 'calculateBattleValue').mockReturnValue(1897);
    jest.spyOn(service, 'calculateCost').mockImplementation(() => {
      throw new EquipmentRegistryNotReadyError('calculateCost');
    });

    const projection = buildBattleMechPreviewProjection(baseState, true);

    expect(projection.battleValue).toBe(1897);
    expect(projection.cost).toBeUndefined();
    expect(projection.unitConfig.cost).toBeUndefined();
  });
});
