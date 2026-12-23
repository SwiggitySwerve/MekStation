/**
 * Coupled editor engine identity through the aerospace store. The pinned
 * authority is on the engine's `engineRating.test.ts`.
 */

import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { projectAerospaceEditorMassDocument } from '@/utils/construction/aerospace/editorMassDocument';
import { resolveActiveEngineType } from '@/utils/construction/aerospace/editorMassMappings';
import {
  aerospaceEngineTypeForEngine,
  engineTypeForAerospaceEngine,
  isClanAerospaceChassis,
  resolveAerospaceActiveEngineType,
} from '@/utils/construction/aerospace/engineRating';

describe('coupled editor engine identity single owner', () => {
  it('agrees across aerospaceEngineTypeForEngine, engineTypeForAerospaceEngine, resolveAerospaceActiveEngineType, and editorMassDocument', () => {
    expect(isClanAerospaceChassis({ techBase: TechBase.CLAN })).toBe(true);
    expect(isClanAerospaceChassis({ techBase: TechBase.INNER_SPHERE })).toBe(
      false,
    );
    expect(
      isClanAerospaceChassis({
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.CLAN,
      }),
    ).toBe(true);
    expect(
      isClanAerospaceChassis({
        techBase: TechBase.CLAN,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.INNER_SPHERE,
      }),
    ).toBe(false);

    // Coupled exact engine types preserve identity through editorMassMappings & document projection
    for (const [engineType, expectedAero, expectedCode] of [
      [EngineType.STANDARD, AerospaceEngineType.FUSION, 0],
      [EngineType.LIGHT, AerospaceEngineType.FUSION, 4],
      [EngineType.XXL, AerospaceEngineType.FUSION, 3],
      [EngineType.FISSION, AerospaceEngineType.FUSION, 7],
      [EngineType.XL_IS, AerospaceEngineType.XL, 2],
      [EngineType.XL_CLAN, AerospaceEngineType.XL, 2],
      [EngineType.COMPACT, AerospaceEngineType.COMPACT_FUSION, 5],
      [EngineType.ICE, AerospaceEngineType.ICE, 1],
      [EngineType.FUEL_CELL, AerospaceEngineType.FUEL_CELL, 6],
    ] as const) {
      expect(aerospaceEngineTypeForEngine(engineType)).toBe(expectedAero);
      expect(
        resolveAerospaceActiveEngineType(
          { engineType, aerospaceEngineType: expectedAero },
          false,
        ),
      ).toBe(engineType);
      expect(
        resolveActiveEngineType(
          { engineType, aerospaceEngineType: expectedAero },
          false,
        ),
      ).toBe(engineType);

      const store = createAerospaceStore(
        createDefaultAerospaceState({
          name: 'Engine Identity Check',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
      );
      store.getState().setEngineType(engineType);
      expect(store.getState().aerospaceEngineType).toBe(expectedAero);
      const projected = projectAerospaceEditorMassDocument(store.getState());
      expect(projected.document?.engineType).toBe(expectedCode);
    }

    // Diverged legacy draft pair prefers construction-canonical aerospaceEngineType
    expect(
      resolveAerospaceActiveEngineType(
        {
          engineType: EngineType.STANDARD,
          aerospaceEngineType: AerospaceEngineType.XL,
        },
        true,
      ),
    ).toBe(EngineType.XL_CLAN);
    expect(
      resolveAerospaceActiveEngineType(
        {
          engineType: EngineType.XL_CLAN,
          aerospaceEngineType: AerospaceEngineType.FUSION,
        },
        true,
      ),
    ).toBe(EngineType.STANDARD);
    expect(
      engineTypeForAerospaceEngine(AerospaceEngineType.XL, {
        techBase: TechBase.INNER_SPHERE,
        engineType: EngineType.XL_CLAN,
      }),
    ).toBe(EngineType.XL_CLAN);
  });
});
