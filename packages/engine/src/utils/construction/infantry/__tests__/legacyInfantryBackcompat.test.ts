import { UnitContract } from '@/types/contracts';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  loadCatalogDoc,
  openFromContract,
  savePortable,
  buildPrePhase2Editor,
  buildPrePhase2PortableDoc,
} from '@/utils/construction/infantry/__tests__/infantryContract.test-helpers';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import { infantryLibraryBVInput } from '@/utils/construction/infantry/libraryMapping';

describe('legacy pre-Phase-2 portable infantry backward compatibility', () => {
  describe('unedited legacy saves preserve native kits, equipment, masks, augmentations, beast mounts, artillery, BV, and mass', () => {
    it.each([
      ['divisor-1 MegaMek kit', 'bandit-motorized-point-rifle.json'],
      [
        'divisor-2 Clan kit',
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      ],
      ['armor-flags-only without kit name', 'skaret-assassins-jàrnfòlk.json'],
      [
        'Sneak Suit + non-kit trooper gear + Demo Engineers mask (2)',
        'commando-battlefield-infiltration-units.json',
      ],
      [
        'Mixed tech + Combat Engineers mask (63) + duplicate Demolition Charges',
        'clan-engineer-point-demolition.json',
      ],
      [
        'AntiMekGear + WoB kit + augmentations + prosthetics',
        'manei-domini-attack-squad-tau-zombie.json',
      ],
      [
        'Beast:Hipposaur + Hostile Environment Suit + SCUBA mask (4096)',
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      ],
      [
        'non-catalog field artillery (CLArrowIV) + ammo + 1-MP cap',
        'clan-field-artillery-arrow-iv.json',
      ],
      [
        'Motorized SCUBA + Marine Environment Suit + SCUBA mask (4096)',
        'frogmen-blue-water-marine-response-teams-frogmen.json',
      ],
      [
        'Microcopter motive declaration',
        'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
      ],
    ])(
      'preserves exact facts, BV, carrying mass, and equipment on reopen + resave: %s (%s)',
      (_label, filename) => {
        const source = loadCatalogDoc(filename);
        const stockBV = calculateUnitBV(source);
        const stockWeight = computeInfantryCarryingWeightFromContract(source);
        expect(stockWeight.available).toBe(true);

        const legacyDoc = buildPrePhase2PortableDoc(source);
        expect(
          (legacyDoc.smallUnitEditor as Record<string, unknown>)
            .mountedInstallations,
        ).toBeUndefined();

        // Direct BV calculation from legacy portable contract matches stock.
        expect(calculateUnitBV(legacyDoc)).toBe(stockBV);

        // Reopen into editor state preserves exact BV, carrying mass, and native facts.
        const reopened = openFromContract(legacyDoc);
        expect(reopened.mountedInstallations).toBeDefined();
        expect(computeInfantryStateBV(reopened).final).toBe(stockBV);
        expect(computeInfantryCarryingWeightFromState(reopened)).toEqual(
          stockWeight,
        );

        const effective = resolveEffectiveInfantryFacts(reopened);
        expect(effective.armorKit).toBe(source.armorKit ?? undefined);
        expect(effective.specializations).toBe(source.specializations ?? 0);
        expect(effective.augmentations).toEqual(source.augmentations ?? []);
        expect(effective.equipment.map((e) => [e.location, e.name])).toEqual(
          (source.equipment ?? []).map((e) => [e.location, e.name]),
        );

        // Resave produces a clean Phase-2 portable doc matching stock BV, weight, and equipment.
        const resaved = savePortable(reopened);
        expect(calculateUnitBV(resaved)).toBe(stockBV);
        expect(computeInfantryCarryingWeightFromContract(resaved)).toEqual(
          stockWeight,
        );
        expect(resaved.armorKit).toBe(source.armorKit);
        expect(resaved.armorFlags ?? []).toEqual(source.armorFlags ?? []);
        expect(resaved.effectiveArmorFlags ?? []).toEqual(
          source.effectiveArmorFlags ?? [],
        );
        expect(resaved.specializations).toBe(source.specializations ?? 0);
        expect(resaved.augmentations).toEqual(source.augmentations ?? []);
        expect(
          (resaved.equipment ?? []).map((e) => [e.location, e.name]),
        ).toEqual((source.equipment ?? []).map((e) => [e.location, e.name]));
      },
    );

    // TestInfantry.java:176-307,538-552 (48fcb2f64). The raw document,
    // a persisted draft, and the full editor must all price the same load.
    it.each([
      'commando-battlefield-infiltration-units.json',
      'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      'clan-field-artillery-arrow-iv.json',
      'clan-engineer-point-demolition.json',
    ])(
      'charges directly from the legacy contract and draft for %s',
      (filename) => {
        const source = loadCatalogDoc(filename);
        const stock = computeInfantryCarryingWeightFromContract(source);
        expect(stock.available).toBe(true);
        const legacy = buildPrePhase2PortableDoc(source);
        const draft = buildPrePhase2Editor(source);
        expect(computeInfantryCarryingWeightFromContract(legacy)).toEqual(
          stock,
        );
        expect(computeInfantryCarryingWeightFromState(draft)).toEqual(stock);
      },
    );

    it('accepts the public carrying-weight slice without unrelated editor fields', () => {
      const source = loadCatalogDoc(
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      );
      const draft = buildPrePhase2Editor(source);
      const {
        techBase,
        motionType,
        infantryMotive,
        specialization,
        hasAntiMechTraining,
        fieldGuns,
        platoonComposition,
        librarySource,
      } = draft;
      expect(
        computeInfantryCarryingWeightFromState({
          techBase,
          motionType,
          infantryMotive,
          specialization,
          hasAntiMechTraining,
          fieldGuns,
          platoonComposition,
          librarySource,
        }),
      ).toEqual(computeInfantryCarryingWeightFromContract(source));
    });

    it('honors an explicit removal of the specialization in the portable document', () => {
      const source = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const legacy = buildPrePhase2PortableDoc(source, {
        editContract: (doc) => {
          doc.specializations = 0;
        },
      });
      const expected = computeInfantryCarryingWeightFromState(
        openFromContract(legacy),
      );
      expect(expected.available).toBe(true);
      expect(expected).not.toEqual(
        computeInfantryCarryingWeightFromContract(source),
      );
      expect(computeInfantryCarryingWeightFromContract(legacy)).toEqual(
        expected,
      );
    });

    it('normalizes legacy empty augmentationType "" to undefined when not augmented', () => {
      const source = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const legacyDoc = buildPrePhase2PortableDoc(source);
      expect(
        (legacyDoc.smallUnitEditor as Record<string, unknown>).augmentationType,
      ).toBe('');

      const reopened = openFromContract(legacyDoc);
      expect(reopened.isAugmented).toBe(false);
      expect(reopened.augmentationType).toBeUndefined();
      expect(reopened.armorKit).toBe(InfantryArmorKit.STANDARD);
      expect(reopened.armorKitName).toBe('Clothing, Leather/Synthetic Hide');
    });

    it('protects direct resolveEffectiveInfantryFacts and infantryLibraryBVInput calls on legacy persisted drafts without mountedInstallations', () => {
      const source = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const stockBV = calculateUnitBV(source);
      const legacyEditor = buildPrePhase2Editor(source);
      const legacyDraftState: InfantryState = {
        ...createDefaultInfantryState(),
        ...legacyEditor,
      };
      expect(legacyDraftState.mountedInstallations).toBeUndefined();

      const effective = resolveEffectiveInfantryFacts(legacyDraftState);
      expect(effective.armorKit).toBe('Word of Blake Infantry Kit');
      expect(effective.hasAntiMekGear).toBe(true);
      expect(effective.damageDivisor).toBe(3);
      expect(effective.prostheticEnhancements).toEqual(
        source.prostheticEnhancements,
      );

      const bvInput = infantryLibraryBVInput(legacyDraftState);
      expect(bvInput?.hasArmorKit).toBe(true);
      expect(bvInput?.damageDivisor).toBe(3);
      expect(computeInfantryStateBV(legacyDraftState).final).toBe(stockBV);
    });
  });

  describe('deliberately changed or cleared legacy edits are preserved', () => {
    it('preserves deliberate kit clear on a divisor > 1 legacy unit (armorKit: None, damageDivisor: 1)', () => {
      const source = loadCatalogDoc(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const legacyCleared = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });

      const reopened = openFromContract(legacyCleared);
      expect(reopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopened.armorKitName).toBeUndefined();
      expect(reopened.damageDivisor).toBe(1);
      expect(computeInfantryStateBV(reopened).final).toBe(73);

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBeUndefined();
      expect(resaved.equipment ?? []).toEqual([]);
      expect(calculateUnitBV(resaved)).toBe(73);

      // Clearing an encumbering divisor-2 kit must also drop encumberingarmor/spacesuit flags (not treat div=1 as custom override).
      const hippo = loadCatalogDoc(
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      );
      const legacyHippoCleared = buildPrePhase2PortableDoc(hippo, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });
      const reopenedHippo = openFromContract(legacyHippoCleared);
      expect(reopenedHippo.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedHippo.armorKitName).toBeUndefined();
      expect(reopenedHippo.armorFlags).toEqual([]);
      // Hipposaur mount (4x) alone without Hostile Environment Suit (2x) -> divisor 4.
      expect(reopenedHippo.damageDivisor).toBe(4);

      // Clearing WoB kit on augmented Tau Zombie (source div 3 -> editor div 1) must strip kit -> unarmored tsm(0.5)+dermal(1)=1.5.
      const zombie = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const legacyZombieCleared = buildPrePhase2PortableDoc(zombie, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });
      const reopenedZombie = openFromContract(legacyZombieCleared);
      expect(reopenedZombie.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedZombie.armorKitName).toBeUndefined();
      expect(reopenedZombie.damageDivisor).toBe(1.5);
    });

    it('preserves deliberate kit replacement to a different enum kit while keeping non-kit gear and specialization mask', () => {
      const source = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const legacyFlak = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.FLAK;
          editor.damageDivisor = 1;
        },
      });

      const reopened = openFromContract(legacyFlak);
      expect(reopened.armorKit).toBe(InfantryArmorKit.FLAK);
      expect(reopened.armorKitName).toBe('Flak, Standard');
      expect(reopened.armorFlags).toEqual([]);
      expect(reopened.specialization).toBe(InfantrySpecialization.ENGINEER);
      expect(reopened.specializationMask).toBe(2);

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBe('Flak, Standard');
      expect(resaved.armorFlags).toEqual([]);
      expect(resaved.effectiveArmorFlags).toEqual([]);
      expect(resaved.specializations).toBe(2);
      expect(
        (resaved.equipment ?? []).map((e) => [e.location, e.name]),
      ).toEqual([
        ['TROOPERS', 'Demolition Charge'],
        ['TROOPERS', 'Flak, Standard'],
      ]);
    });

    it('preserves deliberate kit change to Standard on a divisor-2 faction kit (same enum bucket)', () => {
      const source = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const legacyStandard = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.STANDARD;
          editor.damageDivisor = 1;
        },
      });

      const reopened = openFromContract(legacyStandard);
      expect(reopened.armorKit).toBe(InfantryArmorKit.STANDARD);
      expect(reopened.armorKitName).toBe('Generic Infantry Kit');
      // Generic Infantry Kit (div 1) + dermal_armor (+1) = 2 (not WoB kit 2 + 1 = 3)
      expect(reopened.damageDivisor).toBe(2);
      expect(reopened.hasAntiMechTraining).toBe(true);

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBe('Generic Infantry Kit');
      expect(resaved.damageDivisor).toBe(2);
      expect(
        (resaved.equipment ?? []).some((e) => e.name === 'AntiMekGear'),
      ).toBe(true);
    });

    it('preserves deliberate Ablative kit selection despite legacy damageDivisor 1.5', () => {
      const source = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const legacyAblative = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.ABLATIVE;
          editor.damageDivisor = 1.5;
        },
      });

      const reopened = openFromContract(legacyAblative);
      expect(reopened.armorKit).toBe(InfantryArmorKit.ABLATIVE);
      expect(reopened.armorKitName).toBe('Ablative, Standard');
      expect(reopened.armorFlags).toContain('encumberingarmor');

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBe('Ablative, Standard');
      expect(resaved.armorFlags).toContain('encumberingarmor');
    });

    it('preserves deliberate custom damageDivisor override (setDamageDivisor(3)) in legacy save', () => {
      const source = loadCatalogDoc(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const legacyCustomDiv = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.damageDivisor = 3;
        },
      });

      const reopened = openFromContract(legacyCustomDiv);
      expect(reopened.damageDivisor).toBe(3);
      expect(reopened.customArmorDamageDivisor).toBe(3);
      expect(reopened.armorKitName).toBeUndefined();
      expect(computeInfantryStateBV(reopened).final).toBe(139);

      const resaved = savePortable(reopened);
      expect(resaved.damageDivisor).toBe(3);
      expect(resaved.customArmorDamageDivisor).toBe(3);
      expect(calculateUnitBV(resaved)).toBe(139);
    });

    it('preserves explicit top-level contract clear on divisor-1 kit and flag-only units', () => {
      const bandit = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const clearedBandit = buildPrePhase2PortableDoc(bandit, {
        editContract: (raw) => {
          delete raw.armorKit;
          raw.equipment = [];
        },
      });
      const reopenedBandit = openFromContract(clearedBandit);
      expect(reopenedBandit.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedBandit.armorKitName).toBeUndefined();
      expect(reopenedBandit.mountedInstallations).toEqual([]);

      const skaret = loadCatalogDoc('skaret-assassins-jàrnfòlk.json');
      const clearedSkaret = buildPrePhase2PortableDoc(skaret, {
        editContract: (raw) => {
          raw.armorFlags = [];
          raw.effectiveArmorFlags = [];
        },
      });
      const reopenedSkaret = openFromContract(clearedSkaret);
      expect(reopenedSkaret.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedSkaret.armorFlags).toEqual([]);
    });

    it('preserves deliberate specialization change in legacy save without losing armor kit or equipment', () => {
      const source = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const legacyMarine = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.specialization = InfantrySpecialization.MARINE;
        },
      });

      const reopened = openFromContract(legacyMarine);
      expect(reopened.specialization).toBe(InfantrySpecialization.MARINE);
      expect(reopened.specializationMask).toBe(64);
      expect(reopened.armorKitName).toBe('Sneak Suit (Camo/IR/ECM)');

      const resaved = savePortable(reopened);
      expect(resaved.specializations).toBe(64);
      expect(resaved.armorKit).toBe('Sneak Suit (Camo/IR/ECM)');
    });

    it('preserves deliberate motive switch away from Beast mount and drops coupled SCUBA bit', () => {
      const source = loadCatalogDoc(
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      );
      const legacyFoot = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.motionType = SquadMotionType.FOOT;
          editor.infantryMotive = InfantryMotive.FOOT;
          editor.groundMP = 1;
          editor.jumpMP = 0;
          editor.umuMP = 0;
        },
      });

      const reopened = openFromContract(legacyFoot);
      expect(reopened.beastMount).toBeUndefined();
      expect(reopened.motiveDeclaration).toBe('Leg');
      expect(reopened.specializationMask).toBe(0);
      expect(reopened.armorKitName).toBe('Environment Suit, Hostile');
      // Without Hipposaur 4x mount, Hostile Environment Suit divisor is 2.
      expect(reopened.damageDivisor).toBe(2);

      const resaved = savePortable(reopened);
      expect(resaved.motionType).toBe('FOOT');
      expect(resaved.motiveType).toBe('Leg');
      expect(resaved.beastMount).toBeUndefined();
      expect(resaved.specializations).toBe(0);
      expect(resaved.armorKit).toBe('Environment Suit, Hostile');
    });

    it('preserves deliberate removal of catalog field guns without resurrecting them', () => {
      const source = loadCatalogDoc('field-gun-century-mhaf-wheeled-ac2.json');
      const legacyOneRemoved = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.fieldGuns = editor.fieldGuns.slice(0, 2);
        },
      });

      const reopenedTwo = openFromContract(legacyOneRemoved);
      expect(reopenedTwo.fieldGuns).toHaveLength(2);
      const resavedTwo = savePortable(reopenedTwo);
      expect(
        (resavedTwo.equipment ?? []).filter(
          (e) => e.location === 'FIELD_GUNS' && e.name === 'Autocannon/2',
        ),
      ).toHaveLength(2);

      const legacyAllRemoved = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.fieldGuns = [];
        },
      });
      const reopenedZero = openFromContract(legacyAllRemoved);
      expect(reopenedZero.fieldGuns).toHaveLength(0);
      const resavedZero = savePortable(reopenedZero);
      expect(
        (resavedZero.equipment ?? []).filter(
          (e) => e.location === 'FIELD_GUNS',
        ),
      ).toEqual([]);
    });

    it('preserves deliberate clear when legacy source already used an exact enum armorKit string', () => {
      const base = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const enumSource = UnitContract.parse({
        ...base,
        armorKit: InfantryArmorKit.FLAK,
        equipment: [],
      });
      const legacyCleared = buildPrePhase2PortableDoc(enumSource, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });
      const reopened = openFromContract(legacyCleared);
      expect(reopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopened.armorKitName).toBeUndefined();
    });
  });
});
