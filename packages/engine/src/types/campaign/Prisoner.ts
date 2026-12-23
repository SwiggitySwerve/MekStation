/**
 * Prisoners of war the campaign holds, and the ransom offer open on them.
 * MekHQ keeps a prisoner as a Person with a prisoner status; here they are a
 * list of their own on the campaign, outside the roster.
 */
export interface IPrisoner {
  /** Built from the match and the enemy unit, so one capture adds once. */
  readonly id: string;
  readonly name: string;
  /** The contract's target faction. */
  readonly faction: string;
  readonly gunnery?: number;
  readonly piloting?: number;
  /** In-game date of the capture (ISO date). */
  readonly capturedOn: string;
  readonly matchId: string;
  /** The contract whose battle took them; its end brings a ransom offer. */
  readonly contractId: string;
  /** Willing to change sides; decided once, at capture. */
  readonly willingToDefect: boolean;
  /** The contract's end has been dealt with, so it offers no second ransom. */
  readonly contractEnded?: boolean;
}

/** A ransom on the table: accept it, or it lapses at the next month. */
export interface IPrisonerRansomOffer {
  readonly prisonerIds: readonly string[];
  /** C-bills. */
  readonly amount: number;
  /** In-game date the offer arrived (ISO date). */
  readonly offeredOn: string;
}
