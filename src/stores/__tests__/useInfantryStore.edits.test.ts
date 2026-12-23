import fs from 'fs';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));

function loadCatalogInfantry(filename: string) {
  const definition = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(`public/data/units/infantry/${filename}`, 'utf8'),
    ),
  );
  const config = mapInfantryDefinition(definition);
  const state: InfantryState = {
    ...createDefaultInfantryState(config),
    ...config,
  };
  return { definition, state };
}

const saveIdentity = (state: InfantryState) => ({
  id: 'custom-infantry-edit',
  chassis: state.chassis,
  variant: state.model,
  era: Era.LATE_SUCCESSION_WARS,
});

describe('useInfantryStore - authoritative live edits and save/reopen (R5)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // Pinned MegaMek 48fcb2f64: ConvInfantry.java:1125-1160,1739-1760,1980-2016; InfantryBVCalculator.java:58-318
  it('recomputes motiveMultiplier, anti-Mek, and BV live on setInfantryMotive and persists through save/reopen', async () => {
    getSQLiteService({ path: ':memory:' }).initialize();
    try {
      const { definition, state } = loadCatalogInfantry(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const store = createInfantryStore(state);

      // Unedited native baseline: Wheeled 4x5=20 troopers (walk 4 - 1 burden = 3 -> 0.77), final = 106
      expect(store.getState().bvBreakdown?.motiveMultiplier).toBe(0.77);
      expect(store.getState().bvBreakdown?.final).toBe(106);

      // Switch Wheeled -> Jump: 5x5=25 troopers, Jump (3 - 1 support burden = 2 -> 0.65), antiMek eligible
      store.getState().setInfantryMotive(InfantryMotive.JUMP);
      const edited = store.getState();
      expect(edited.infantryMotive).toBe(InfantryMotive.JUMP);
      expect(edited.motionType).toBe(SquadMotionType.JUMP);
      expect(edited.umuMP).toBe(0);
      expect(edited.bvBreakdown?.motiveMultiplier).toBe(0.65);
      expect(edited.bvBreakdown?.antiMechMultiplier).toBe(2);
      expect(edited.bvBreakdown?.final).toBe(167);
      expect(edited.librarySource).toEqual(definition);

      // Save through CustomUnitSerializer + SQLite UnitRepository -> reopen through UnitLoaderService
      const saved = serializeCustomSmallUnitState(edited, saveIdentity(edited));
      expect(saved.motionType).toBe('JUMP');
      expect(saved.motiveType).toBe('Jump');
      expect(calculateUnitBV(saved)).toBe(edited.bvBreakdown?.final);

      const repository = new UnitRepository();
      const created = repository.create({
        chassis: edited.chassis,
        variant: edited.model,
        data: saved,
      });
      if (!created.success) throw new Error(created.error.message);

      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(
          JSON.parse(repository.getById(created.data.id)!.data),
        );
      const loaded = await new UnitLoaderService().loadCustomUnit(
        created.data.id,
        'infantry',
      );
      if (loaded.familyState?.store !== 'infantry')
        throw new Error('Expected reopened infantry state');

      const reopened = createInfantryStore(loaded.familyState.state).getState();
      expect(reopened.infantryMotive).toBe(InfantryMotive.JUMP);
      expect(reopened.bvBreakdown?.motiveMultiplier).toBe(0.65);
      expect(reopened.bvBreakdown?.final).toBe(edited.bvBreakdown?.final);
      expect(reopened.librarySource).toEqual(definition);
    } finally {
      resetSQLiteService();
    }
  });

  // Pinned MegaMek 48fcb2f64: InfantryBVCalculator.java:58-65
  it('recomputes BV live on setDamageDivisor, setGroundMP, setJumpMP, and setMotionType', () => {
    const { state } = loadCatalogInfantry(
      'aa-mechanized-infantry-mechanized-aa-infantry.json',
    );
    const store = createInfantryStore(state);
    expect(store.getState().bvBreakdown?.final).toBe(106);

    // R5 explicit check: setDamageDivisor(3) recomputes live BV immediately (60*1.1+40.194=106 -> 90*1.1+40.194=139)
    store.getState().setDamageDivisor(3);
    expect(store.getState().damageDivisor).toBe(3);
    expect(store.getState().bvBreakdown?.structureBV).toBe(90);
    expect(store.getState().bvBreakdown?.final).toBe(139);
    expect(
      calculateUnitBV(
        serializeCustomSmallUnitState(
          store.getState(),
          saveIdentity(store.getState()),
        ),
      ),
    ).toBe(139);

    // Explicit groundMP override updates motiveMultiplier immediately
    store.getState().setGroundMP(5);
    expect(store.getState().bvBreakdown?.motiveMultiplier).toBe(1);
    expect(store.getState().bvBreakdown?.final).not.toBe(139);

    // Explicit jumpMP override updates TMM and BV immediately
    const beforeJump = store.getState().bvBreakdown!.final;
    store.getState().setJumpMP(6);
    expect(store.getState().bvBreakdown?.motiveMultiplier).toBe(1.12);
    expect(store.getState().bvBreakdown!.final).toBeGreaterThan(beforeJump);

    // setMotionType aligns infantryMotive and recomputes BV
    store.getState().setMotionType(SquadMotionType.HOVER);
    expect(store.getState().motionType).toBe(SquadMotionType.HOVER);
    expect(store.getState().infantryMotive).toBe(
      InfantryMotive.MECHANIZED_HOVER,
    );
    expect(store.getState().bvBreakdown?.motiveMultiplier).toBe(0.88);
    const savedHover = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    expect(savedHover.motionType).toBe('HOVER');
    expect(savedHover.motiveType).toBe('Hover');
    expect(calculateUnitBV(savedHover)).toBe(
      store.getState().bvBreakdown!.final,
    );
  });

  // Pinned MegaMek 48fcb2f64: InfantryBVCalculator.java:253-294; ConvInfantry.java:106-125
  it('makes specialization edits authoritative live and after save/reopen while preserving unrelated native armor flags', () => {
    const { definition, state } = loadCatalogInfantry(
      'commando-battlefield-infiltration-units.json',
    );
    const store = createInfantryStore(state);

    // Native Commando has Demo Engineers (2 -> +0.1) and Sneak Suit (Camo/IR/ECM) (+0.5)
    expect(store.getState().specialization).toBe(
      InfantrySpecialization.ENGINEER,
    );
    expect(store.getState().bvBreakdown?.summaryModifier).toBeCloseTo(1.1, 5);
    const engineerDefFactor = store.getState().bvBreakdown!.defensiveFactor;

    // Clear specialization -> NONE: drops +0.1 while preserving Sneak Suit defensive factor
    store.getState().setSpecialization(InfantrySpecialization.NONE);
    expect(store.getState().bvBreakdown?.summaryModifier).toBe(1);
    expect(store.getState().bvBreakdown?.defensiveFactor).toBe(
      engineerDefFactor,
    );

    // Switch to MARINE (+0.3): summaryModifier = 1.3, Sneak Suit still preserved
    store.getState().setSpecialization(InfantrySpecialization.MARINE);
    expect(store.getState().bvBreakdown?.summaryModifier).toBeCloseTo(1.3, 5);
    expect(store.getState().bvBreakdown?.defensiveFactor).toBe(
      engineerDefFactor,
    );

    const saved = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    expect(calculateUnitBV(saved)).toBe(store.getState().bvBreakdown!.final);
    expect(saved.smallUnitEditor.librarySource).toEqual(definition);
  });

  // Pinned MegaMek 48fcb2f64: ConvInfantry.java:1238-1272; InfantryBVCalculator.java:93-112
  it('makes setArmorKit authoritative over stale source armorKit and effectiveArmorFlags', () => {
    const { state } = loadCatalogInfantry(
      'commando-battlefield-infiltration-units.json',
    );
    const store = createInfantryStore(state);
    const beforeDef = store.getState().bvBreakdown!.defensiveFactor;
    if (beforeDef === undefined)
      throw new Error('Missing baseline defensive factor');
    const beforeSummary = store.getState().bvBreakdown!.summaryModifier;

    // Replacing Sneak Suit (Camo/IR/ECM) with NONE drops +0.5 stealth bonus while keeping Demo Engineers (+0.1)
    store.getState().setArmorKit(InfantryArmorKit.NONE);
    expect(store.getState().bvBreakdown!.defensiveFactor).toBeCloseTo(
      beforeDef - 0.5,
      5,
    );
    expect(store.getState().bvBreakdown!.summaryModifier).toBe(beforeSummary);

    // Switching to SNEAK_CAMO applies +0.2 stealth bonus
    store.getState().setArmorKit(InfantryArmorKit.SNEAK_CAMO);
    expect(store.getState().bvBreakdown!.defensiveFactor).toBeCloseTo(
      beforeDef - 0.3,
      5,
    );

    const saved = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    // Portable UnitContract emits the pinned MegaMek F_ARMOR_KIT name (BLKInfantryFile.java:183-191).
    expect(saved.armorKit).toBe('Sneak Suit (Camo)');
    expect(calculateUnitBV(saved)).toBe(store.getState().bvBreakdown!.final);
  });

  // Pinned MegaMek 48fcb2f64: ConvInfantry.java:1311-1323; InfantryBVCalculator.java:166-205
  it('recomputes BV live when setAugmented clears augmentations while preserving native kit and weapons', () => {
    const { state } = loadCatalogInfantry(
      'manei-domini-attack-squad-tau-zombie.json',
    );
    const store = createInfantryStore(state);
    const before = store.getState().bvBreakdown!;
    expect(store.getState().isAugmented).toBe(true);

    store.getState().setAugmented(false);
    const after = store.getState().bvBreakdown!;
    // Clearing dermal_armor (+1 divisor), tsm_implant, suicide_implants, pl_ienhanced drops BV
    if (before.structureBV === undefined)
      throw new Error('Missing baseline structure BV');
    expect(after.structureBV).toBeLessThan(before.structureBV);
    expect(after.final).toBeLessThan(before.final);
    // Word of Blake Infantry Kit (divisor 2.0) remains intact -> 6 * 1.5 * 2 = 18
    expect(after.structureBV).toBeCloseTo(18, 5);

    const saved = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    expect(calculateUnitBV(saved)).toBe(after.final);
  });

  it('clears secondaryWeaponCount atomically when setSecondaryWeapon clears secondary weapon', () => {
    const { state } = loadCatalogInfantry(
      'aa-mechanized-infantry-mechanized-aa-infantry.json',
    );
    const store = createInfantryStore(state);
    expect(store.getState().secondaryWeaponCount).toBe(2);
    expect(store.getState().bvBreakdown?.motiveMultiplier).toBe(0.77);

    store.getState().setSecondaryWeapon(undefined, undefined);
    expect(store.getState().secondaryWeapon).toBeUndefined();
    expect(store.getState().secondaryWeaponCount).toBe(0);
    // Removing 2 support weapons removes Wheeled MP burden: walk 4 -> 0.88
    expect(store.getState().bvBreakdown?.motiveMultiplier).toBe(0.88);
  });
});
