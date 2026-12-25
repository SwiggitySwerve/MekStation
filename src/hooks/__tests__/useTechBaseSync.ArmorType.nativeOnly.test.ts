import { renderHook } from '@testing-library/react';

import { useTechBaseSync } from '@/hooks/useTechBaseSync';
import { createISComponentTechBases } from '@/stores/__tests__/storeTestHelpers';
import { ALL_NATIVE_ONLY } from '@/types/construction/__tests__/ArmorType.nativeOnly.test-helpers';
import { TechBase } from '@/types/enums/TechBase';
import { COMPONENT_VALIDATORS } from '@/utils/techBaseValidation.types';

describe('behaviour is unchanged: the types can only be named', () => {
  it('is not offered by the editor option lists', () => {
    const { result } = renderHook(() =>
      useTechBaseSync(createISComponentTechBases()),
    );
    const offered = result.current.filteredOptions.armors.map((a) => a.type);
    // The mech valid-armor validator (techBaseValidation.filters.ts filterArmorTypes)
    const valid = [
      ...COMPONENT_VALIDATORS.armor.getValidTypes(TechBase.INNER_SPHERE),
      ...COMPONENT_VALIDATORS.armor.getValidTypes(TechBase.CLAN),
    ];
    for (const type of ALL_NATIVE_ONLY) {
      expect(offered).not.toContain(type);
      expect(valid).not.toContain(type);
      expect(
        COMPONENT_VALIDATORS.armor.isValid(type, TechBase.INNER_SPHERE),
      ).toBe(false);
      expect(COMPONENT_VALIDATORS.armor.isValid(type, TechBase.CLAN)).toBe(
        false,
      );
    }
  });
});
