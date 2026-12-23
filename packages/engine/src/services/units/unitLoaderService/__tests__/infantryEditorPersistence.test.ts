import { UnitContract } from '@/types/contracts';

import {
  reopen,
  load,
  save,
  restoreDraft,
  cyborgs,
  repeated,
} from './infantryEditorPersistence.test-helpers';

it('preserves an independently restored beast mount', () => {
  const state = {
    ...load('beast-infantry-kangaroo-sniper'),
    librarySource: undefined,
  };
  expect(state.beastMount).toBeTruthy();
  expect(restoreDraft(state).beastMount).toBe(state.beastMount);
});

it.each([
  { specializationMask: -1 },
  { specializationMask: 8192 },
  { specializationMask: 1.5 },
  { manualMPOverride: 'false' },
  { customArmorDamageDivisor: 0 },
  { prostheticEnhancementCounts: { prostheticEnhancement1: 0 } },
  { armorFlags: [1] },
  { armorFlags: ['specialization'] },
  { prostheticEnhancements: { motion_type: 'Tracked' } },
  { prostheticEnhancementCounts: { squadn: 1 } },
  {
    mountedInstallations: [
      { id: 'a', name: 'Item', equipmentId: 'i', location: 'INVENTED' },
    ],
  },
])(
  'rejects malformed editor facts %j before reconstructing missing values from stock',
  (tamper) => {
    const doc = save(load(cyborgs));
    expect(() =>
      reopen({
        ...doc,
        smallUnitEditor: { ...doc.smallUnitEditor, ...tamper },
      }),
    ).toThrow();
  },
);

it('rejects mismatched assignment links at the saved-document boundary', () => {
  const state = load(repeated);
  const doc = save(state);
  const fieldGuns = [
    { ...state.fieldGuns[0], sourceRow: state.fieldGuns[1].sourceRow },
  ];
  expect(() =>
    reopen({ ...doc, smallUnitEditor: { ...doc.smallUnitEditor, fieldGuns } }),
  ).toThrow(/mismatched/i);
});

it.each([
  { armorFlags: ['squadn'] },
  { prostheticEnhancements: { specialization: '12' } },
  { prostheticEnhancementCounts: { Secondary: 2 } },
])(
  'prevents portable declarations from overwriting unrelated construction inputs %j',
  (fields) => {
    const source = load(cyborgs).librarySource!;
    expect(() => reopen(UnitContract.parse({ ...source, ...fields }))).toThrow(
      /armor flag|prosthetic slot/i,
    );
  },
);
