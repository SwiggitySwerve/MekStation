/** The quirks a vehicle or aircraft editor holds, as its file spells them. */
export interface ICarriedQuirks {
  readonly quirks?: readonly string[];
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
}

export interface IUnitQuirkActions {
  readonly addQuirk: (catalogId: string) => void;
  readonly removeQuirk: (index: number) => void;
}
