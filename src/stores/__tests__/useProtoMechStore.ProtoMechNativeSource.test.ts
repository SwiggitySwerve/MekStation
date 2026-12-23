import { createMockProtoMechState } from '@/services/conversion/__tests__/BlkExportService.test-helpers';
import { exportProtoMech } from '@/services/conversion/BlkExportServiceCore.exporters';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';

describe('native ProtoMek BLK source loading', () => {
  it.each(['equipment', 'armor'])(
    'fails export after removing a populated mount with retained %s',
    (kind) => {
      const initial = createMockProtoMechState();
      initial.armorByLocation[ProtoMechLocation.MAIN_GUN] =
        kind === 'armor' ? 2 : 0;
      initial.equipment =
        kind === 'equipment'
          ? [
              {
                id: 'laser',
                equipmentId: 'CLERSmallLaser',
                name: 'CLERSmallLaser',
                location: ProtoMechLocation.MAIN_GUN,
              },
            ]
          : [];
      const store = createProtoMechStore(initial);
      store.getState().setMainGun(false);
      const result = exportProtoMech(store.getState());
      expect(result.success).toBe(false);
      expect(result.content).toBeUndefined();
      expect(result.errors.join(' ')).toMatch(/Main Gun.*mount/i);
      expect(store.getState().equipment).toEqual(initial.equipment);
      expect(store.getState().armorByLocation).toEqual(initial.armorByLocation);
    },
  );
});
