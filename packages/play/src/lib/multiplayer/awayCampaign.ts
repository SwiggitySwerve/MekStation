/**
 * What a player's own MekStation shows of a campaign on a friend's computer
 * while that computer is off: read-only facts from the last kept record.
 */

export interface IAwayCampaign {
  readonly name: string;
  readonly factionId: string;
  /** The campaign's own date, ISO 8601. */
  readonly currentDate: string;
  /** When this copy was taken, ISO 8601. */
  readonly keptAt: string;
  /** In C-bills. */
  readonly balance: number;
  readonly units: readonly {
    readonly id: string;
    readonly name: string;
    readonly pilot: string | null;
    readonly condition: string;
  }[];
  readonly people: readonly {
    readonly id: string;
    readonly name: string;
    readonly status: string;
    readonly kills: number;
    readonly missions: number;
    readonly xp: number;
  }[];
  readonly missions: readonly {
    readonly id: string;
    readonly name: string;
    readonly status: string;
  }[];
}
