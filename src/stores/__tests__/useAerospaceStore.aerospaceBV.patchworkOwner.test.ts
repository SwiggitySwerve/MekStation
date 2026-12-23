/**
 * Native patchwork armor codes through the aerospace store draft: reopen and
 * clear on a global armor type choice.
 */

import {
  clearAllAerospaceStores,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

afterEach(() => clearAllAerospaceStores());

it('reopens persisted native codes and clears them when choosing a global armor type', () => {
  localStorage.clear();
  const state = createDefaultAerospaceState({
    name: 'Patchwork',
    tonnage: 25,
    techBase: TechBase.INNER_SPHERE,
  });
  const store = createAerospaceStore(state);
  store.setState({ armorTypeByArc: { NOSE: 4 } });
  const key = `megamek-aerospace-${state.id}`;
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toMatchObject({
    state: { armorTypeByArc: { NOSE: 4 } },
  });
  const reopened = hydrateOrCreateAerospace(state.id, {
    name: 'Reopened',
    tonnage: 25,
    techBase: TechBase.INNER_SPHERE,
  });
  expect(reopened.getState().armorTypeByArc).toEqual({ NOSE: 4 });
  reopened.getState().setArmorType(ArmorTypeEnum.STANDARD);
  expect(reopened.getState().armorTypeByArc).toBeUndefined();
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).not.toHaveProperty(
    'state.armorTypeByArc',
  );
});
