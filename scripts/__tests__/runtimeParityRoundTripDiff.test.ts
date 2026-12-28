/** @jest-environment node */
/* eslint-disable @typescript-eslint/no-require-imports */
type Mount = { slots: number[] };
const { createRoundTripDiff } =
  require('../runtime-parity/roundtrip/round-trip-diff') as {
    createRoundTripDiff: () => (input: object) => {
      loadedMountLosses: Mount[];
      changedLoadedMounts: unknown[];
      addedLoadedMounts: unknown[];
    };
  };

const laser = (slot: number) => ({
  name: 'Medium Laser',
  equipmentId: 'medium-laser',
  category: 'Energy',
  techBase: 'Inner Sphere',
  location: 'Left Arm',
  slots: [slot],
  criticalSlots: 1,
});

const save = {
  settled: true,
  lossTrackingUnknown: false,
  entries: [],
  armorSaveLoss: null,
};

it.each([[[1, 2]], [[2, 1]]])(
  'reports the lost mount, not its untouched twin (slots %j)',
  (before) => {
    const result = createRoundTripDiff()({
      source: {},
      noticeBefore: [],
      equipmentBefore: before.map(laser),
      reopened: {
        bvContext: { source: {} },
        unrecoveredCriticalSlots: [],
        equipment: [laser(2)],
      },
      saveLossBefore: save,
      saveLossAfter: save,
    });

    expect(result.loadedMountLosses.map((mount) => mount.slots)).toEqual([[1]]);
    expect(result.changedLoadedMounts).toEqual([]);
    expect(result.addedLoadedMounts).toEqual([]);
  },
);
