/**
 * A draft stored before a doubled catalog record was retired names the old id.
 * It must open with the record that remains, for the 'Mech store and for the
 * stores built by the shared registry.
 */
import {
  clearAllBattleArmorStores,
  hydrateOrCreateBattleArmor,
} from '@/stores/battleArmorStoreRegistry';
import { hydrateOrCreateUnit } from '@/stores/unitStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';

const ID = '3f2b8c1e-7d4a-4e5b-9c6f-1a2b3c4d5e6f';

function storeDraft(prefix: string, equipmentId: string): void {
  localStorage.setItem(
    `${prefix}-${ID}`,
    JSON.stringify({
      state: {
        id: ID,
        name: 'Stored Draft',
        equipment: [
          { instanceId: 'a', equipmentId, name: 'Old Name' },
          { instanceId: 'b', equipmentId: 'medium-laser', name: 'ML' },
        ],
      },
      version: 0,
    }),
  );
}

const mounts = (state: { equipment: readonly { equipmentId: string }[] }) =>
  state.equipment.map((item) => item.equipmentId);

describe('stored drafts that name a retired equipment record', () => {
  beforeEach(() => {
    clearAllBattleArmorStores();
    localStorage.clear();
  });

  it('opens a battle armor draft with the record that remains', () => {
    storeDraft('megamek-battlearmor', 'isbarl4-registry');
    const store = hydrateOrCreateBattleArmor(ID, {});
    expect(store.getState().name).toBe('Stored Draft');
    expect(mounts(store.getState())).toEqual(['rl4', 'medium-laser']);
  });

  it('keeps the old id of a bin whose own id does not say it is ammunition', () => {
    storeDraft('megamek-battlearmor', 'clapgaussrifle-ammo-registry');
    const store = hydrateOrCreateBattleArmor(ID, {});
    expect(mounts(store.getState())).toEqual([
      'clapgaussrifle-ammo-registry',
      'medium-laser',
    ]);
  });

  it("opens a 'Mech draft with the record that remains", () => {
    storeDraft('megamek-unit', 'ammo-nac-10-registry');
    const store = hydrateOrCreateUnit(ID, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.CLAN,
    });
    expect(store.getState().name).toBe('Stored Draft');
    expect(mounts(store.getState())).toEqual(['ammo-nac-10', 'medium-laser']);
  });
});
