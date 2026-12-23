import { useCallback, useMemo, useState, type ChangeEvent } from 'react';

import type { InfantryBVWeaponField } from '@/stores/infantryState';

import { useInfantryStore } from '@/stores/useInfantryStore';
import { TechBase } from '@/types/enums/TechBase';
import {
  InfantryMotive,
  SNEAK_ELIGIBLE_MOTIVES,
  type IInfantryWeaponEntry,
  type IPlatoonComposition,
} from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { hasExplicitInfantryCatalogFacts } from '@/utils/construction/infantry/infantryMotionFacts';
import {
  HEAVY_WEAPON_MOTIVES,
  totalTroopers,
} from '@/utils/construction/infantry/platoonComposition';
import {
  INFANTRY_WEAPON_TABLE,
  findInfantryBVWeapon,
  getPrimaryWeaponOptions,
} from '@/utils/construction/infantry/weaponTable';

export {
  useInfantryFieldGunControls,
  type InfantryFieldGunControls,
} from './infantryFieldGuns.helpers';
import {
  editorSecondaryDefault,
  editorSecondaryWeaponLimit,
  secondaryCountNote,
  secondaryPickRefusal,
  troopersPerSquadRefusal,
} from './infantrySecondaryCount.helpers';

export {
  editorSecondaryDefault,
  editorSecondaryWeaponLimit,
  secondaryCountNote,
  secondaryPickRefusal,
  troopersPerSquadRefusal,
} from './infantrySecondaryCount.helpers';

export const MOTIVE_OPTIONS = Object.values(InfantryMotive);
export const SPECIALIZATION_OPTIONS = Object.values(InfantrySpecialization);

const ALL_ARMOR_KIT_OPTIONS = Object.values(InfantryArmorKit);
const SNEAK_KIT_VALUES = new Set<string>([
  InfantryArmorKit.SNEAK_CAMO,
  InfantryArmorKit.SNEAK_IR,
  InfantryArmorKit.SNEAK_ECM,
  InfantryArmorKit.SNEAK_CAMO_IR,
  InfantryArmorKit.SNEAK_IR_ECM,
  InfantryArmorKit.SNEAK_COMPLETE,
]);

export interface InfantryIdentityControls {
  chassis: string;
  model: string;
  techBase: TechBase;
  handleChassisChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleModelChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleTechBaseChange: (event: ChangeEvent<HTMLSelectElement>) => void;
}

export interface InfantryPlatoonControls {
  infantryMotive: InfantryMotive;
  platoonComposition: IPlatoonComposition;
  platoonStrength: number;
  groundMP: number;
  jumpMP: number;
  handleMotiveChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  handleSquadsChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleTroopersPerSquadChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** Why the last Troopers / Squad entry was refused, if it was. */
  troopersPerSquadRefusal: string | undefined;
}

export interface InfantryWeaponControls {
  primaryWeapon: string;
  primaryWeaponId: string | undefined;
  primaryWeaponOptions: readonly IInfantryWeaponEntry[];
  secondaryWeapon: string | undefined;
  secondaryWeaponId: string | undefined;
  secondaryWeaponCount: number;
  secondaryWeaponOptions: readonly IInfantryWeaponEntry[];
  canPriceOption: (weapon: IInfantryWeaponEntry) => boolean;
  /** The selected weapon field BV cannot price, if any. */
  bvUnavailableField: InfantryBVWeaponField | undefined;
  handlePrimaryWeaponChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  handleSecondaryWeaponChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  /** Why the last secondary pick was refused, if it was. */
  secondaryPickRefusal: string | undefined;
  /** Says when the stored count differs from the editor default for this squad. */
  secondaryCountNote: string | undefined;
}

export interface InfantryProtectionControls {
  armorKit: InfantryArmorKit;
  armorKitOptions: readonly InfantryArmorKit[];
  specialization: InfantrySpecialization;
  specializationOptions: readonly InfantrySpecialization[];
  hasAntiMechTraining: boolean;
  showSneakSuitError: boolean;
  setArmorKit: (kit: InfantryArmorKit) => void;
  setSpecialization: (specialization: InfantrySpecialization) => void;
  setAntiMechTraining: (enabled: boolean) => void;
}

function clampPlatoonCount(value: number): number {
  return Math.max(1, Math.min(10, value));
}

/** Shown on the Armor Kit control and in Build Status. */
export const SNEAK_SUIT_MOTIVE_ERROR =
  'Sneak suits require Foot movement. Choose another armor kit or change Motive Type on the Platoon tab.';

/** Whether the motive may wear the kit (sneak suits are Foot only). */
export function isInfantryArmorKitAvailable(
  infantryMotive: InfantryMotive,
  armorKit: InfantryArmorKit,
): boolean {
  return getArmorKitOptions(infantryMotive).includes(armorKit);
}

function getArmorKitOptions(
  infantryMotive: InfantryMotive,
): InfantryArmorKit[] {
  const isSneakEligible = SNEAK_ELIGIBLE_MOTIVES.has(infantryMotive);
  return ALL_ARMOR_KIT_OPTIONS.filter(
    (kit) => isSneakEligible || !SNEAK_KIT_VALUES.has(kit),
  );
}

export function useInfantryIdentityControls(
  readOnly: boolean,
): InfantryIdentityControls {
  const chassis = useInfantryStore((s) => s.chassis);
  const model = useInfantryStore((s) => s.model);
  const techBase = useInfantryStore((s) => s.techBase);
  const setChassis = useInfantryStore((s) => s.setChassis);
  const setModel = useInfantryStore((s) => s.setModel);
  const setTechBase = useInfantryStore((s) => s.setTechBase);

  const handleChassisChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) {
        setChassis(event.target.value);
      }
    },
    [readOnly, setChassis],
  );

  const handleModelChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) {
        setModel(event.target.value);
      }
    },
    [readOnly, setModel],
  );

  const handleTechBaseChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      if (!readOnly) {
        setTechBase(event.target.value as TechBase);
      }
    },
    [readOnly, setTechBase],
  );

  return {
    chassis,
    model,
    techBase,
    handleChassisChange,
    handleModelChange,
    handleTechBaseChange,
  };
}

export function useInfantryPlatoonControls(
  readOnly: boolean,
): InfantryPlatoonControls {
  const infantryMotive = useInfantryStore((s) => s.infantryMotive);
  const platoonComposition = useInfantryStore((s) => s.platoonComposition);
  const secondaryWeapon = useInfantryStore((s) => s.secondaryWeapon);
  const secondaryWeaponCount = useInfantryStore((s) => s.secondaryWeaponCount);
  const [troopersRefusal, setTroopersRefusal] = useState<string>();
  const groundMP = useInfantryStore((s) => s.groundMP);
  const jumpMP = useInfantryStore((s) => s.jumpMP);
  const setInfantryMotive = useInfantryStore((s) => s.setInfantryMotive);
  const setPlatoonComposition = useInfantryStore(
    (s) => s.setPlatoonComposition,
  );

  const platoonStrength = useMemo(
    () => totalTroopers(platoonComposition),
    [platoonComposition],
  );

  const handleMotiveChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      if (!readOnly) {
        setInfantryMotive(event.target.value as InfantryMotive);
      }
    },
    [readOnly, setInfantryMotive],
  );

  const handleSquadsChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) {
        setPlatoonComposition({
          squads: clampPlatoonCount(Number(event.target.value)),
          troopersPerSquad: platoonComposition.troopersPerSquad,
        });
      }
    },
    [platoonComposition, readOnly, setPlatoonComposition],
  );

  const handleTroopersPerSquadChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (readOnly) {
        return;
      }
      const troopersPerSquad = clampPlatoonCount(Number(event.target.value));
      const refusal = troopersPerSquadRefusal(
        troopersPerSquad,
        secondaryWeapon,
        secondaryWeaponCount,
      );
      setTroopersRefusal(refusal);
      if (!refusal) {
        setPlatoonComposition({
          squads: platoonComposition.squads,
          troopersPerSquad,
        });
      }
    },
    [
      platoonComposition,
      readOnly,
      secondaryWeapon,
      secondaryWeaponCount,
      setPlatoonComposition,
    ],
  );

  return {
    infantryMotive,
    platoonComposition,
    platoonStrength,
    groundMP,
    jumpMP,
    handleMotiveChange,
    handleSquadsChange,
    handleTroopersPerSquadChange,
    troopersPerSquadRefusal: troopersRefusal,
  };
}

export function useInfantryWeaponControls(
  readOnly: boolean,
): InfantryWeaponControls {
  const troopersPerSquad = useInfantryStore(
    (s) => s.platoonComposition.troopersPerSquad,
  );
  const allowHeavyPrimary = useInfantryStore((s) =>
    HEAVY_WEAPON_MOTIVES.has(s.infantryMotive),
  );
  const primaryWeapon = useInfantryStore((s) => s.primaryWeapon);
  const primaryWeaponId = useInfantryStore((s) => s.primaryWeaponId);
  const secondaryWeapon = useInfantryStore((s) => s.secondaryWeapon);
  const secondaryWeaponId = useInfantryStore((s) => s.secondaryWeaponId);
  const secondaryWeaponCount = useInfantryStore((s) => s.secondaryWeaponCount);
  const usesSourceBV = useInfantryStore(hasExplicitInfantryCatalogFacts);
  const bvUnavailableField = useInfantryStore(
    (s) => s.bvUnavailableWeapon?.field,
  );
  const secondaryLimit = useInfantryStore(editorSecondaryWeaponLimit);
  const [pickRefusal, setPickRefusal] = useState<string>();
  const setPrimaryWeapon = useInfantryStore((s) => s.setPrimaryWeapon);
  const setSecondaryWeapon = useInfantryStore((s) => s.setSecondaryWeapon);
  const setSecondaryWeaponCount = useInfantryStore(
    (s) => s.setSecondaryWeaponCount,
  );

  const primaryWeaponOptions = useMemo(
    () => getPrimaryWeaponOptions(allowHeavyPrimary),
    [allowHeavyPrimary],
  );

  const handlePrimaryWeaponChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      if (readOnly) {
        return;
      }

      const entry = INFANTRY_WEAPON_TABLE.find(
        (weapon) => weapon.id === event.target.value,
      );
      if (entry) {
        setPrimaryWeapon(entry.name, entry.id);
      }
    },
    [readOnly, setPrimaryWeapon],
  );

  const handleSecondaryWeaponChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      if (readOnly) {
        return;
      }

      const selectedId = event.target.value;
      setPickRefusal(undefined);
      if (!selectedId) {
        setSecondaryWeapon(undefined, undefined);
        setSecondaryWeaponCount(0);
        return;
      }

      const entry = INFANTRY_WEAPON_TABLE.find(
        (weapon) => weapon.id === selectedId,
      );
      const refusal =
        entry && secondaryPickRefusal(entry, troopersPerSquad, secondaryLimit);
      if (refusal) {
        setPickRefusal(refusal);
      } else if (entry) {
        setSecondaryWeapon(entry.name, entry.id);
        setSecondaryWeaponCount(
          editorSecondaryDefault(
            troopersPerSquad,
            entry.secondaryRatio,
            secondaryLimit,
          ),
        );
      }
    },
    [
      troopersPerSquad,
      secondaryLimit,
      readOnly,
      setSecondaryWeapon,
      setSecondaryWeaponCount,
    ],
  );

  return {
    primaryWeapon,
    primaryWeaponId,
    primaryWeaponOptions,
    secondaryWeapon,
    secondaryWeaponId,
    secondaryWeaponCount,
    secondaryWeaponOptions: INFANTRY_WEAPON_TABLE,
    canPriceOption: (weapon) =>
      !usesSourceBV || findInfantryBVWeapon(weapon.name) !== undefined,
    bvUnavailableField,
    handlePrimaryWeaponChange,
    handleSecondaryWeaponChange,
    secondaryPickRefusal: pickRefusal,
    secondaryCountNote: secondaryCountNote(
      secondaryWeaponId,
      secondaryWeaponCount,
      troopersPerSquad,
      secondaryLimit,
    ),
  };
}

export function useInfantryProtectionControls(
  infantryMotive: InfantryMotive,
): InfantryProtectionControls {
  const armorKit = useInfantryStore((s) => s.armorKit);
  const specialization = useInfantryStore((s) => s.specialization);
  const hasAntiMechTraining = useInfantryStore((s) => s.hasAntiMechTraining);
  const setArmorKit = useInfantryStore((s) => s.setArmorKit);
  const setSpecialization = useInfantryStore((s) => s.setSpecialization);
  const setAntiMechTraining = useInfantryStore((s) => s.setAntiMechTraining);

  const armorKitOptions = useMemo(
    () => getArmorKitOptions(infantryMotive),
    [infantryMotive],
  );
  const showSneakSuitError = !isInfantryArmorKitAvailable(
    infantryMotive,
    armorKit,
  );

  return {
    armorKit,
    armorKitOptions,
    specialization,
    specializationOptions: SPECIALIZATION_OPTIONS,
    hasAntiMechTraining,
    showSneakSuitError,
    setArmorKit,
    setSpecialization,
    setAntiMechTraining,
  };
}
