/** The better repair sites a company can rent for a unit. */
export type RepairBayKind = 'maintenance' | 'factory';

export interface IRentedBay {
  readonly kind: RepairBayKind;
  /** The last day a week was paid, as YYYY-MM-DD. */
  readonly paidOn: string;
}

/**
 * Bays rented where the company stood. They are left behind when it travels or
 * starts a contract that was not running then (`facilities/repairBays.ts`).
 */
export interface IRentedBays {
  readonly systemId?: string;
  readonly contractIds: readonly string[];
  readonly units: Readonly<Record<string, IRentedBay>>;
}
