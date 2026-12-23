import { UnitContract } from '@/types/contracts';
import { type InfantryState } from '@/unit-editor/infantryState';
import {
  loadCatalogDoc,
  openFromContract,
  saveFull,
  stripToPortable,
} from '@/utils/construction/infantry/__tests__/infantryContract.test-helpers';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { infantryEditedEquipment } from '@/utils/construction/infantry/infantrySourceMounts';

describe('infantry fieldGuns identity mapping (pinned MegaMek 48fcb2f64)', () => {
  it('replaces a reassigned non-catalog field gun slot cleanly and preserves exact surviving spelling on duplicate non-catalog aliases', () => {
    const doc = loadCatalogDoc(
      'mechanized-field-artillery-71st-mechanized.json',
    );
    const opened = openFromContract(doc);
    const ac5 = findFieldGunById('ac5')!;

    // Reassigning the ISThumper slot to AC/5 removes ISThumper + orphaned ISThumperAmmo and appends bare AC/5.
    const reassigned: InfantryState = {
      ...opened,
      fieldGuns: [
        {
          ...buildFieldGun(ac5, 0),
          assignmentId: opened.fieldGuns[0].assignmentId,
          sourceRow: opened.fieldGuns[0].sourceRow,
        },
      ],
    };
    const reassignedPortable = stripToPortable(saveFull(reassigned));
    const fgRows = (reassignedPortable.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS',
    );
    expect(fgRows).toEqual([
      { id: 'ac-5', name: 'Autocannon/5', location: 'FIELD_GUNS' },
    ]);

    // Keeping row 1 (ISLBXAC10) while dropping row 0 (LB 10-X AC) preserves exact surviving spelling.
    const kept = infantryEditedEquipment(
      {
        mountedInstallations: [
          {
            id: 'inf-mount-0',
            equipmentId: 'lb-10-x-ac',
            name: 'LB 10-X AC',
            location: 'FIELD_GUNS',
            sourceRow: 0,
          },
          {
            id: 'inf-mount-1',
            equipmentId: 'islbxac10',
            name: 'ISLBXAC10',
            location: 'FIELD_GUNS',
            sourceRow: 1,
          },
        ],
      },
      [
        {
          weaponId: 'lb-10-x-ac',
          name: 'ISLBXAC10',
          assignmentId: 'inf-mount-1',
          sourceRow: 1,
        },
      ],
    );
    expect(kept).toEqual([
      { id: 'islbxac10', name: 'ISLBXAC10', location: 'FIELD_GUNS' },
    ]);

    // Untagged alias weaponId ('ISThumper') claims existing ISThumper without duplicating it.
    const claimedUntagged = infantryEditedEquipment(
      {
        equipment: [
          { id: 'isthumper', name: 'ISThumper', location: 'FIELD_GUNS' },
          {
            id: 'isthumperammo',
            name: 'ISThumperAmmo',
            location: 'FIELD_GUNS',
          },
        ],
      },
      [{ weaponId: 'ISThumper', name: 'ISThumper' }],
    );
    expect(claimedUntagged).toEqual([
      { id: 'isthumper', name: 'ISThumper', location: 'FIELD_GUNS' },
      { id: 'isthumperammo', name: 'ISThumperAmmo', location: 'FIELD_GUNS' },
    ]);
  });

  it('reattaches legacy untagged non-catalog field gun identities from librarySource and rejects duplicate/missing identities', () => {
    const doc = loadCatalogDoc(
      'mechanized-field-artillery-71st-mechanized.json',
    );
    const opened = openFromContract(doc);
    const fullSaved = saveFull(opened);

    // Simulate a legacy saved smallUnitEditor without mountedInstallations and with an untagged fieldGun entry.
    const legacyRaw = JSON.parse(JSON.stringify(fullSaved)) as Record<
      string,
      unknown
    >;
    const legacyEditor = legacyRaw.smallUnitEditor as Record<string, unknown>;
    delete legacyEditor.mountedInstallations;
    legacyEditor.fieldGuns = [
      {
        weaponId: 'isthumper',
        equipmentId: 'isthumper',
        name: 'ISThumper',
        crewCount: 15,
        crew: 15,
        ammoRounds: 0,
      },
    ];
    const reopenedLegacy = openFromContract(UnitContract.parse(legacyRaw));
    expect(reopenedLegacy.fieldGuns).toHaveLength(1);
    expect(reopenedLegacy.fieldGuns[0].assignmentId).toBe('inf-mount-1');
    expect(reopenedLegacy.fieldGuns[0].sourceRow).toBe(1);

    // Duplicate claim on a non-catalog mount still fails closed.
    expect(() =>
      infantryEditedEquipment(
        { mountedInstallations: opened.mountedInstallations },
        [opened.fieldGuns[0], opened.fieldGuns[0]],
      ),
    ).toThrow(/duplicate/i);
  });
});
