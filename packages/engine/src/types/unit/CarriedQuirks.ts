/**
 * A unit's quirks as its file spells them. A vehicle or aircraft editor moves
 * each placed weapon quirk onto its mount and keeps only the rest here.
 */
export interface ICarriedQuirks {
  readonly quirks?: readonly string[];
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
}

export interface IUnitQuirkActions {
  readonly addQuirk: (catalogId: string) => void;
  readonly removeQuirk: (index: number) => void;
}

/** A battle armor, infantry or ProtoMech weapon quirk can only be removed. */
export interface ISmallUnitQuirkActions extends IUnitQuirkActions {
  readonly removeWeaponQuirk: (key: string, index: number) => void;
}

export interface ICarriedQuirkActions extends IUnitQuirkActions {
  readonly addWeaponQuirk: (mountId: string, catalogId: string) => void;
  /** `owner` is a mount's id, or the key of an entry on no mount. */
  readonly removeWeaponQuirk: (owner: string, index: number) => void;
}
