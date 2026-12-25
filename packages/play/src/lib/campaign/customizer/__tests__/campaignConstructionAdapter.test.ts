import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { TechBase } from '@/types/enums';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { projectMechBuildConfig } from '@/utils/validation/mechValidationProjection';

import { extractMechBuildConfigFromUnitState } from '../campaignCustomizerSession';

jest.mock('@/utils/validation/mechValidationProjection', () => ({
  projectMechBuildConfig: jest.fn(),
}));

test('campaign extraction delegates to the shared owner without a local projection', () => {
  const state = createDefaultUnitState({
    name: 'Delegate',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const marker = { ...STANDARD_50_TON_CONFIGURATION, tonnage: 35 };
  const owner = jest.mocked(projectMechBuildConfig);
  owner.mockReturnValue(marker);
  expect(extractMechBuildConfigFromUnitState(state)).toBe(marker);
  expect(owner).toHaveBeenCalledWith(state);
});
