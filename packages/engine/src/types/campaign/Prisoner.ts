import type { PrisonerEventType } from './events/randomEventTypes';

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
  /**
   * Set for a Clan warrior who is to be a bondsman, from this in-game date on
   * (ISO date); before it they are becoming one. Absent for a prisoner.
   */
  readonly bondsmanFrom?: string;
  /** The contract's end has been dealt with, so it offers no second ransom. */
  readonly contractEnded?: boolean;
  /**
   * Wounds they had when taken, or had left on `treatedOn`. They heal with time
   * from that day; a prisoner still wounded takes two places of the holding
   * capacity.
   */
  readonly wounds?: number;
  /** The day a doctor last healed one of their wounds (ISO date). */
  readonly treatedOn?: string;
}

/**
 * One of the company's own people in enemy hands. Their roster entry stays,
 * marked missing, until they are freed or bought back.
 */
export interface ICapturedPerson {
  readonly pilotId: string;
  /** Who holds them: the contract's target faction. */
  readonly faction: string;
  /** In-game date of the capture (ISO date). */
  readonly capturedOn: string;
  /** The contract whose battle lost them; its success frees them. */
  readonly contractId: string;
}

/** What the enemy asks for some of our people: pay it, or it lapses at the next month. */
export interface ICapturedRansomOffer {
  readonly pilotIds: readonly string[];
  /** C-bills. */
  readonly amount: number;
  /** In-game date the offer arrived (ISO date). */
  readonly offeredOn: string;
}

/** A ransom on the table: accept it, or it lapses at the next month. */
export interface IPrisonerRansomOffer {
  readonly prisonerIds: readonly string[];
  /** C-bills. */
  readonly amount: number;
  /** In-game date the offer arrived (ISO date). */
  readonly offeredOn: string;
}

/**
 * A prisoner matter waiting for the player's answer: more prisoners than the
 * company can hold, or an event. It lapses, or answers itself, at the next
 * fortnightly check.
 */
export type IPrisonerDecision =
  | {
      readonly kind: 'overflow';
      /** In-game date it was put to the player (ISO date). */
      readonly openedOn: string;
      /** Who goes home if the player frees some, drawn when it opened. */
      readonly freeIds: readonly string[];
      /** Who dies if the player executes some, drawn when it opened. */
      readonly executeIds: readonly string[];
    }
  | {
      readonly kind: 'event';
      readonly openedOn: string;
      readonly eventType: PrisonerEventType;
    };

/** A captured enemy who took their own life instead of being held. */
export interface IFallenCaptive {
  readonly id: string;
  readonly name: string;
  readonly faction: string;
  readonly how: 'seppuku' | 'bondsref';
}

/** How the company holds its prisoners, beside who they are. */
export interface IPrisonerCustody {
  /** Temporary holding capacity in percent; 100 when absent. */
  readonly capacityPercent?: number;
  readonly decision?: IPrisonerDecision;
  /** Deaths at capture still to be reported; the next day reports them. */
  readonly fallen?: readonly IFallenCaptive[];
  /** The last Monday whose capacity recovery or check was done (ISO date). */
  readonly mondayOn?: string;
}

/** How many prisoners the company can guard, and what makes it up. */
export interface IPrisonerCapacityBreakdown {
  readonly base: number;
  readonly soldiers: number;
  readonly battleArmour: number;
  /** Added by the units of security forces, to the sum of the above. */
  readonly securityPercent: number;
  /** Temporary capacity, applied to the result. */
  readonly percent: number;
  /** Rented guards, whom the percentages do not touch. */
  readonly rented: number;
  readonly total: number;
}

/** The company's own people in enemy hands, as a screen shows them. */
export interface ICapturedPeopleView {
  readonly people: readonly (Omit<ICapturedPerson, 'contractId'> & {
    readonly name: string;
    /** Among those the open offer is for. */
    readonly asked: boolean;
    /** What they cost now; absent while their contract runs. */
    readonly buyBackPrice?: number;
  })[];
  readonly offer?: ICapturedRansomOffer;
}

/** A prisoner of war or bondsman, as a screen shows them. */
export interface IPrisonerView extends Pick<
  IPrisoner,
  | 'id'
  | 'name'
  | 'faction'
  | 'gunnery'
  | 'piloting'
  | 'capturedOn'
  | 'willingToDefect'
  | 'bondsmanFrom'
> {
  /** Wounds not yet healed. */
  readonly woundsLeft: number;
  /** Their waiting weeks are over. */
  readonly bondsman: boolean;
  /** Among those the open offer is for. */
  readonly asked: boolean;
}

/** The company's prisoners, as a screen shows them. */
export interface IPrisonersView {
  readonly prisoners: readonly IPrisonerView[];
  readonly offer?: IPrisonerRansomOffer;
  /** Those under guard; bondsmen are not. */
  readonly guarded: number;
  /** The places they take. */
  readonly places: number;
  /** Absent when the campaign has no prisoner events. */
  readonly capacity?: IPrisonerCapacityBreakdown;
}
