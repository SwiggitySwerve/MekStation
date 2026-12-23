import { renderHook } from '@testing-library/react';

import { createISComponentTechBases } from '@/__tests__/helpers/storeTestHelpers';
import { useTechBaseSync } from '@/hooks/useTechBaseSync';
import { ALL_NATIVE_ONLY } from '@/types/construction/__tests__/ArmorType.nativeOnly.test-helpers';
import { TechBase } from '@/types/enums/TechBase';
import {
  getValidArmorTypes,
  isArmorTypeValid,
} from '@/utils/techBaseValidation';

describe('behaviour is unchanged: the types can only be named', () => {
  it('is not offered by the editor option lists', () => {
    const { result } = renderHook(() =>
      useTechBaseSync(createISComponentTechBases()),
    );
    const offered = result.current.filteredOptions.armors.map((a) => a.type);
    // The mech valid-armor validator (techBaseValidation.filters.ts filterArmorTypes)
    const valid = [
      ...getValidArmorTypes(TechBase.INNER_SPHERE),
      ...getValidArmorTypes(TechBase.CLAN),
    ];
    for (const type of ALL_NATIVE_ONLY) {
      expect(offered).not.toContain(type);
      expect(valid).not.toContain(type);
      expect(isArmorTypeValid(type, TechBase.INNER_SPHERE)).toBe(false);
      expect(isArmorTypeValid(type, TechBase.CLAN)).toBe(false);
    }
  });
});
