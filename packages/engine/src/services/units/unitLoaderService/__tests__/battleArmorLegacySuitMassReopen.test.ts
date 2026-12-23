/**
 * Pre-Phase-2 Battle Armor Editor Snapshot Reopen — Stale `weightPerTrooper` Healing
 *
 * Verifies that reopening saved Battle Armor contracts carrying pre-Phase-2
 * `smallUnitEditor.weightPerTrooper` values (class budget caps such as 750/1000/1500
 * or stale pre-Phase-2 defaults) re-derives actual per-suit mass from current edited
 * inputs through the single owner `deriveBattleArmorSuitMassFromState`, while
 * preserving valid construction hand edits, explicit zeros, unavailable results (`NaN`,
 * never falling back to a stale class cap), and metadata.
 *
 * Independent of `docs/data/examples/*.json`: constructs representative pre-Phase-2
 * snapshots directly from canonical catalog units and custom drafts.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/verifier/TestBattleArmor.java:465-505,1293-1314`
 *   - `megamek/src/megamek/common/battleArmor/BattleArmor.java:1200-1202`
 *   - `megamek/src/megamek/common/loaders/BLKBattleArmorFile.java:69-79,145-156`
 *   - `megamek/src/megamek/common/loaders/BLKFile.java:1950-1989`
 */

import fs from 'node:fs';
import path from 'node:path';

import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

const BA_DIR = 'public/data/units/battlearmor';

function loadCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}

/**
 * Construct a representative pre-Phase-2 saved Battle Armor contract matching
 * pre-Phase-2 writer shape: stale `weightPerTrooper` (class cap / old default)
 * and omitted Phase-2 editor metadata keys (`sourceArmorTech`, `isExoskeleton`,
 * `clanExoWithoutHarJel`, `turretSize`, `hasModularTurret`).
 */
function makePrePhase2SavedBA(
  filename: string,
  options: {
    readonly staleWeightPerTrooper: number;
    readonly stripPhase2EditorKeys?: boolean;
    readonly contractOverrides?: Record<string, unknown>;
    readonly editorOverrides?: Record<string, unknown>;
  },
): IUnitContract {
  const original = mapBattleArmorDefinitionToState(loadCatalogBA(filename));
  const saved = serializeCustomSmallUnitState(original, {
    id: `legacy-${original.id}`,
    chassis: original.chassis,
    variant: original.model,
    era: getEditorSaveEra(original),
  });
  const raw = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  const rawEditor: Record<string, unknown> = {
    ...(raw.smallUnitEditor as Record<string, unknown>),
    weightPerTrooper: options.staleWeightPerTrooper,
    ...(options.editorOverrides ?? {}),
  };
  if (options.stripPhase2EditorKeys !== false) {
    for (const key of [
      'sourceArmorTech',
      'isExoskeleton',
      'clanExoWithoutHarJel',
      'turretSize',
      'hasModularTurret',
    ]) {
      if (!(options.editorOverrides && key in options.editorOverrides)) {
        delete rawEditor[key];
      }
    }
  }
  return UnitContract.parse({
    ...raw,
    ...(options.contractOverrides ?? {}),
    smallUnitEditor: rawEditor,
  });
}

describe('pre-Phase-2 Battle Armor editor snapshot reopen — weightPerTrooper healing', () => {
  it('heals stale Light BA class budget cap (750 -> 705 kg) while hydrating metadata and preserving duplicate sourceRow mounts', () => {
    // Achileus Light BA (WoB)(Sqd4): Light cap 750 kg, actual 705 kg (TestBattleArmor.java:1293-1305)
    const legacy = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      { staleWeightPerTrooper: 750 },
    );

    const reopened = mapBattleArmorDefinitionToState(legacy);
    expect(reopened.weightPerTrooper).toBe(705);
    expect(reopened.sourceArmorTech).toBe(1);
    expect(reopened.isExoskeleton).toBe(false);
    expect(reopened.clanExoWithoutHarJel).toBe(false);
    expect(reopened.equipment).toHaveLength(12);
    expect(reopened.equipment.map((m) => m.sourceRow)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);

    // Re-saving persists healed 705 kg and round-trips idempotently
    const resaved = serializeCustomSmallUnitState(reopened, {
      id: 'legacy-achileus-resaved',
      chassis: reopened.chassis,
      variant: reopened.model,
      era: getEditorSaveEra(reopened),
    });
    expect(resaved.smallUnitEditor).toMatchObject({ weightPerTrooper: 705 });
    expect(mapBattleArmorDefinitionToState(resaved).weightPerTrooper).toBe(705);
  });

  it('recomputes suit mass from current edited inputs (including explicit zero armor/MP) instead of librarySource', () => {
    // Achileus edited armor 6 -> 4 (IS Improved Stealth 60 kg/pt => 705 - 120 = 585 kg)
    const editedArmor = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        editorOverrides: { armorPerTrooper: 4 },
      },
    );
    const reopenedArmor = mapBattleArmorDefinitionToState(editedArmor);
    expect(reopenedArmor.armorPerTrooper).toBe(4);
    expect(reopenedArmor.weightPerTrooper).toBe(585);

    // Explicit zero armor (6 -> 0 => 705 - 360 = 345 kg) and explicit zero jumpMP (FOOT => -75 kg = 270 kg)
    const zeroArmorAndJump = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        editorOverrides: {
          armorPerTrooper: 0,
          motionType: SquadMotionType.FOOT,
          jumpMP: 0,
        },
      },
    );
    const reopenedZero = mapBattleArmorDefinitionToState(zeroArmorAndJump);
    expect(reopenedZero.armorPerTrooper).toBe(0);
    expect(reopenedZero.jumpMP).toBe(0);
    expect(reopenedZero.weightPerTrooper).toBe(270);
  });

  it('hydrates opposite-side sourceArmorTech, explicit 0 / -1 sourceArmorTech, exoskeleton flags, and Quad turret capacity before deriving mass', () => {
    // 1. Opposite-side Clan armor on IS PA(L) chassis: Ailette Rescue PA(L) (sourceTechLevel=2 -> 375 kg, not 400 cap)
    const legacyAilette = makePrePhase2SavedBA(
      'Ailette Rescue PA(L) (Sqd4).json',
      { staleWeightPerTrooper: 400 },
    );
    const reopenedAilette = mapBattleArmorDefinitionToState(legacyAilette);
    expect(reopenedAilette.sourceArmorTech).toBe(2);
    expect(reopenedAilette.weightPerTrooper).toBe(375);

    // 2. Exoskeleton with sourceTechLevel=-1 (Gladiator Exoskeleton [AG](Sqd4))
    const gladiatorExpected = mapBattleArmorDefinitionToState(
      loadCatalogBA('Gladiator Exoskeleton [AG](Sqd4).json'),
    ).weightPerTrooper;
    const legacyGladiator = makePrePhase2SavedBA(
      'Gladiator Exoskeleton [AG](Sqd4).json',
      { staleWeightPerTrooper: 400 },
    );
    const reopenedGladiator = mapBattleArmorDefinitionToState(legacyGladiator);
    expect(reopenedGladiator.isExoskeleton).toBe(true);
    expect(reopenedGladiator.sourceArmorTech).toBe(-1);
    expect(reopenedGladiator.weightPerTrooper).toBe(gladiatorExpected);

    // 3. Explicit sourceArmorTech = 0 (T_INTRO_BOXSET = 0) preserved as 0
    const zeroArmorTech = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        contractOverrides: {
          armor: {
            type: 'STEALTH_IMPROVED',
            sourceTechLevel: 0,
            perTrooper: 6,
          },
        },
      },
    );
    const reopenedZeroTech = mapBattleArmorDefinitionToState(zeroArmorTech);
    expect(reopenedZeroTech.sourceArmorTech).toBe(0);
    expect(reopenedZeroTech.weightPerTrooper).toBe(705);

    // 4. Pre-Phase-2 Quad BA with turret: editor omitted turretSize/hasModularTurret, top-level contract has them
    const legacyFenrir = makePrePhase2SavedBA(
      'Fenrir Battle Armor [ERML](Sqd4).json',
      { staleWeightPerTrooper: 1500 },
    );
    const reopenedFenrir = mapBattleArmorDefinitionToState(legacyFenrir);
    expect(reopenedFenrir.turretSize).toBe(3);
    expect(reopenedFenrir.hasModularTurret).toBe(true);
    expect(reopenedFenrir.weightPerTrooper).toBe(2000);
  });

  it('does not resurrect cleared sourceArmorTech from librarySource after Mixed->IS techBase edit or armor edit', () => {
    // Mixed Clan Black Wolf switched to pure IS -> clears sourceArmorTech; reopen must keep IS mass, not librarySource Clan armor tech 6
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        loadCatalogBA('Black Wolf Battle Armor [Plasma](Sqd4).json'),
      ),
    );
    store.getState().setTechBase(TechBase.INNER_SPHERE);
    const live = store.getState();
    expect(live.sourceArmorTech).toBeUndefined();
    const liveKg = live.weightPerTrooper;
    expect(Number.isFinite(liveKg)).toBe(true);

    const saved = UnitContract.parse(
      JSON.parse(
        JSON.stringify(
          serializeCustomSmallUnitState(live, {
            id: 'black-wolf-is-edit',
            chassis: live.chassis,
            variant: live.model,
            era: Era.DARK_AGE,
          }),
        ),
      ),
    );
    const reopened = mapBattleArmorDefinitionToState(saved);
    expect(reopened.techBase).toBe(TechBase.INNER_SPHERE);
    expect(reopened.techBaseMode).toBeUndefined();
    expect(reopened.sourceArmorTech).toBeUndefined();
    expect(reopened.weightPerTrooper).toBe(liveKg);
  });

  it('heals heterogeneous squad max per-suit mass and detached pre-Phase-2 drafts without librarySource', () => {
    // Heterogeneous squad: Fa Shih Battle Armor [Flamer](Sqd4)
    const canonicalFaShih = mapBattleArmorDefinitionToState(
      loadCatalogBA('Fa Shih Battle Armor [Flamer](Sqd4).json'),
    );
    const faShihReport = deriveBattleArmorSuitMassFromState(canonicalFaShih);
    expect(faShihReport.available).toBe(true);
    expect(faShihReport.isHeterogeneous).toBe(true);

    const legacyFaShih = makePrePhase2SavedBA(
      'Fa Shih Battle Armor [Flamer](Sqd4).json',
      { staleWeightPerTrooper: 1000 },
    );
    expect(mapBattleArmorDefinitionToState(legacyFaShih).weightPerTrooper).toBe(
      faShihReport.maxSuitMassKg,
    );

    // Detached pre-Phase-2 Light BA draft (HEAD:battleArmorState.ts hardcoded 1000 kg default)
    const draft = createDefaultBattleArmorState({
      chassis: 'Custom Scout',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    const expectedDraftKg = draft.weightPerTrooper;
    expect(expectedDraftKg).toBeLessThan(750);
    const savedDraft = serializeCustomSmallUnitState(draft, {
      id: 'legacy-detached-draft',
      chassis: draft.chassis,
      variant: draft.model,
      era: Era.CLAN_INVASION,
    });
    const legacyDraft = UnitContract.parse({
      ...JSON.parse(JSON.stringify(savedDraft)),
      smallUnitEditor: {
        ...JSON.parse(JSON.stringify(savedDraft.smallUnitEditor)),
        weightPerTrooper: 1000,
      },
    });
    const reopenedDraft = mapBattleArmorDefinitionToState(legacyDraft);
    expect(reopenedDraft.librarySource).toBeUndefined();
    expect(reopenedDraft.weightPerTrooper).toBe(expectedDraftKg);
  });

  it('preserves unavailable results as NaN with no fallback to stale class caps', () => {
    // 1. Cargo Lifter without :SIZE: -> unavailable (must be NaN, not stale 400 cap)
    const cargoLifterLegacy = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        editorOverrides: {
          leftManipulator: ManipulatorType.CARGO_LIFTER,
          equipment: [],
        },
      },
    );
    expect(
      Number.isNaN(
        mapBattleArmorDefinitionToState(cargoLifterLegacy).weightPerTrooper,
      ),
    ).toBe(true);

    // 2. Quad BA with hasTurretMount=true and absent turretSize (both editor and contract) -> NaN, not 2000 cap
    const orphanTurretLegacy = makePrePhase2SavedBA(
      'Fenrir Battle Armor [ERML](Sqd4).json',
      {
        staleWeightPerTrooper: 2000,
        contractOverrides: {
          turretSize: undefined,
          hasModularTurret: undefined,
        },
        editorOverrides: {
          hasTurretMount: true,
        },
      },
    );
    expect(
      Number.isNaN(
        mapBattleArmorDefinitionToState(orphanTurretLegacy).weightPerTrooper,
      ),
    ).toBe(true);

    // 3. Unresolvable equipment mount -> NaN, not stale 750 cap
    const unknownGearLegacy = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        editorOverrides: {
          equipment: [
            {
              id: 'm-0',
              equipmentId: 'NonexistentSuperWeapon',
              name: 'NonexistentSuperWeapon',
              location: BattleArmorLocation.BODY,
              isAPMount: false,
              isTurretMounted: false,
              isModular: false,
            },
          ],
        },
      },
    );
    expect(
      Number.isNaN(
        mapBattleArmorDefinitionToState(unknownGearLegacy).weightPerTrooper,
      ),
    ).toBe(true);

    // 4. Mixed Tech BA missing chassis side -> NaN, not stale 1000 cap
    const ambiguousMixedLegacy = makePrePhase2SavedBA(
      'Black Wolf Battle Armor [Plasma](Sqd4).json',
      {
        staleWeightPerTrooper: 1000,
        contractOverrides: {
          techBase: 'MIXED',
          clanChassis: undefined,
          componentTechBases: undefined,
        },
        editorOverrides: {
          librarySource: undefined,
        },
      },
    );
    const reopenedMixed = mapBattleArmorDefinitionToState(ambiguousMixedLegacy);
    expect(reopenedMixed.techBaseMode).toBe(TechBaseMode.MIXED);
    expect(Number.isNaN(reopenedMixed.weightPerTrooper)).toBe(true);

    // 5. Invalid saved weightPerTrooper=0 on resolvable inputs heals to derived 705; on unresolvable inputs stays NaN
    const zeroResolvable = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      { staleWeightPerTrooper: 0 },
    );
    expect(
      mapBattleArmorDefinitionToState(zeroResolvable).weightPerTrooper,
    ).toBe(705);
    const zeroUnresolvable = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 0,
        editorOverrides: {
          leftManipulator: ManipulatorType.CARGO_LIFTER,
          equipment: [],
        },
      },
    );
    expect(
      Number.isNaN(
        mapBattleArmorDefinitionToState(zeroUnresolvable).weightPerTrooper,
      ),
    ).toBe(true);
  });

  it('saves a missing suit mass as null and re-derives it only when the inputs are complete', () => {
    const legacy = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        editorOverrides: {
          leftManipulator: ManipulatorType.CARGO_LIFTER,
          equipment: [],
        },
      },
    );
    const draft = mapBattleArmorDefinitionToState(legacy);
    expect(draft.weightPerTrooper).toBeNaN();
    const identity = {
      id: draft.id,
      chassis: draft.chassis,
      variant: draft.model,
      era: getEditorSaveEra(draft),
    };
    const saved = serializeCustomSmallUnitState(draft, identity);
    expect(saved.smallUnitEditor).toMatchObject({ weightPerTrooper: null });
    expect(() =>
      serializeCustomSmallUnitState(
        { ...draft, weightPerTrooper: Infinity },
        identity,
      ),
    ).toThrow(/weightPerTrooper/);
    const restored = mapBattleArmorDefinitionToState(
      UnitContract.parse(JSON.parse(JSON.stringify(saved))),
    );
    expect(restored.weightPerTrooper).toBeNaN();
    expect(restored.leftManipulator).toBe(ManipulatorType.CARGO_LIFTER);
    const fixed = makePrePhase2SavedBA(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
      {
        staleWeightPerTrooper: 750,
        editorOverrides: { weightPerTrooper: null },
      },
    );
    expect(mapBattleArmorDefinitionToState(fixed).weightPerTrooper).toBe(705);
  });

  it('preserves valid armor type edit (baArmorType/armorType) and derives mass for the edited armor', () => {
    const editedArmorType = makePrePhase2SavedBA(
      'Ailette Rescue PA(L) (Sqd4).json',
      {
        staleWeightPerTrooper: 400,
        contractOverrides: {
          armor: { type: 'REACTIVE', perTrooper: 1 },
        },
        editorOverrides: {
          armorType: 38,
          baArmorType: BAArmorType.REACTIVE,
        },
      },
    );
    const reopened = mapBattleArmorDefinitionToState(editedArmorType);
    expect(reopened.baArmorType).toBe(BAArmorType.REACTIVE);
    expect(reopened.sourceArmorTech).toBeUndefined();
    // IS Reactive 60 kg/pt vs Clan Standard 25 kg/pt (+35 kg): 375 + 35 = 410 kg
    expect(reopened.weightPerTrooper).toBe(410);
  });
});
