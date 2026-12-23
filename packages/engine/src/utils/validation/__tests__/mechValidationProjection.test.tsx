import { TechBase } from '@/types/enums';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { getEditorMechWeightBreakdown } from '@/utils/construction/editorMechWeight';

import { getMechConstructionSelections } from '../mechValidationProjection';
import { variants } from './mechValidationProjection.test-helpers';

test.each(variants)(
  'construction selections retain all source facts for %s',
  (_name, patch) => {
    const state = {
      ...createDefaultUnitState({
        name: 'Facts',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      ...patch,
    };
    const facts = getMechConstructionSelections(state);
    for (const field of [
      'configuration',
      'frankenStructure',
      'lamType',
      'armorType',
      'techBaseMode',
      'engineType',
      'engineRating',
      'gyroType',
      'internalStructureType',
      'cockpitType',
      'heatSinkType',
      'heatSinkCount',
      'jumpMP',
      'jumpJetType',
      'tonnage',
      'armorTonnage',
      'techBase',
    ] as const) {
      expect(facts).toHaveProperty(field, state[field]);
    }
  },
);

test('Drizella selections preserve the pinned 3.5 t section-weighted structure', () => {
  const patch = variants.find(([name]) => name === 'Drizella FrankenMek')?.[1];
  expect(patch?.frankenStructure).toBeDefined();
  const state = {
    ...createDefaultUnitState({
      name: 'Drizella',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
    ...patch,
  };
  const selections = getMechConstructionSelections(state);
  const { weights } = getEditorMechWeightBreakdown(
    state.tonnage,
    selections,
    selections.armorTonnage,
    selections.configuration,
  );
  expect(weights.structureWeight).toBe(3.5);
});
