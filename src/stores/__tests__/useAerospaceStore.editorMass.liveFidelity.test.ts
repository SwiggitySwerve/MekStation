/**
 * Aerospace store edits (armor type, FWS fire control) carried into editor mass
 * and BLK export. The other fidelity cases are in the engine's
 * `editorMass.liveFidelity.test.ts`.
 */

import { exportAerospace } from '@/services/conversion/BlkExportServiceCore.exporters';
import fixedWingFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  importAerospaceBlk,
  parseBlkOrThrow,
} from '@/utils/construction/aerospace/__tests__/editorMass.liveFidelity.test-helpers';
import { loadCatalogState } from '@/utils/construction/aerospace/__tests__/editorMass.test-helpers';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { computeAerospaceConstructionMass } from '@/utils/construction/aerospace/sourceMass';

describe('aerospace live-state, explicit-zero, sparse, bay-edit, and BLK fidelity', () => {
  describe('additional pinned BLK round-trips and single-owner mappings', () => {
    it('exports and re-imports Mixed Tech opposite-side armor (Clan chassis + IS Ferro-Aluminum)', async () => {
      const goth = loadCatalogState('Goth D.json');
      const store = createAerospaceStore(goth);
      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
      const edited = store.getState();

      const exported = exportAerospace(edited);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.armorType).toBe(19);
      expect(doc.armorTech).toBe(1);

      const blkMass = computeAerospaceConstructionMass(doc);
      expect(blkMass?.available).toBe(true);
      if (blkMass?.available) {
        // 230 pts / 17.92 (IS Ferro-Aluminum) = 12.835 -> 13.0t (Clan would be 12.0t)
        expect(blkMass.terms.getWeightArmor).toBe(13);
      }

      const { state: reimported } = await importAerospaceBlk(exported.content!);
      expect(reimported.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
    });

    it('round-trips Omni FWS baseChassisFireConWeight across editor mass and BLK export', async () => {
      const zugvogelRow = fixedWingFixtures.rows.find((row) =>
        row.path.endsWith('Zugvogel Omni Support Aircraft Prime.blk'),
      );
      if (!zugvogelRow) throw new Error('Missing Zugvogel fixture');

      const { state } = await importAerospaceBlk(zugvogelRow.content);
      expect(state.baseChassisFireConWeight).toBe(5.5);

      const store = createAerospaceStore(state);
      store.getState().setBaseChassisFireConWeight(3.5);
      const edited = store.getState();

      const mass = computeAerospaceEditorMass(edited);
      expect(mass.available).toBe(true);
      if (mass.available) {
        expect(mass.document.rawTags.baseChassisFireConWeight).toBe('3.5');
      }

      const exported = exportAerospace(edited);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.rawTags.baseChassisFireConWeight).toBe('3.5');
    });
  });
});
