/**
 * The browser proposes roster selections and actions. Money, pilots, design
 * data, authority and battle results always come from the server.
 */
import { z } from 'zod';

import type { IUnitSaleQuote } from '@/lib/finances/unitSaleValue';
import type { IEncounter } from '@/types/encounter';
import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { GRAVITY_RANGE } from '@/constants/scenario/battleConditions';
import { environmentalConditionsSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { CUSTOM_OBJECTIVE_MAX_LENGTH, TerrainPreset } from '@/types/encounter';
import {
  battleRadiusSchema,
  battleTurnLimitSchema,
} from '@/types/gameplay/BattleLimits';
import { minefieldSettingSchema } from '@/utils/gameplay/minefields/minefieldSetting';
import { encounterMissionSchema } from '@/utils/gameplay/objectives/missionCondition';

import type { IBattleLossOffer } from './BattleLossOffer';
import type { ICampaignOptions } from './CampaignOptions';
import type { CampaignPersonnelRole } from './enums/CampaignPersonnelRole';
import type { IUnitDelivery, IUnitMarketOffer } from './markets/marketTypes';
import type { IPersonnelMarketOffer } from './markets/marketTypes';
import type { ICapturedPeopleView, IPrisonersView } from './Prisoner';
import type { IRepairTicket } from './RepairTicket';
import type { ISalvageReport } from './Salvage';
import type {
  SerializedCampaignRosterEntry,
  SerializedCampaignRosterMissionRecord,
  SerializedTransaction,
} from './SerializedCampaign';
import type { SoloLaunch } from './SoloEncounter';
import type { ISoloOptions } from './SoloOptions';
import type { ISoloRecoveryQuote } from './SoloRecovery';
import type { SoloSettlementReceipt } from './SoloSettlement';
import type { IUnitCombatState, IUnitMaxState } from './UnitCombatState';
import type { IUnitReadiness } from './UnitReadiness';

import {
  soloHeadSchema,
  soloRequestIdSchema,
  type SoloHead,
} from './SoloCampaign';

export const soloOperationSchema = z
  .strictObject({
    commandId: soloRequestIdSchema,
    expected: soloHeadSchema,
    offerId: soloRequestIdSchema,
    forceId: soloRequestIdSchema,
    rosterUnitIds: z.array(soloRequestIdSchema).min(1),
    terrain: z.enum(TerrainPreset),
    radius: battleRadiusSchema,
    turnLimit: battleTurnLimitSchema(1),
    opponentRef: soloRequestIdSchema.optional(),
    minefields: minefieldSettingSchema.optional(),
    /** What the battle is fought over; without one, the enemy force. */
    mission: encounterMissionSchema.optional(),
    /** What the player decides themselves; a battle has this or a mission. */
    customObjective: z
      .string()
      .trim()
      .min(1)
      .max(CUSTOM_OBJECTIVE_MAX_LENGTH)
      .optional(),
    conditions: environmentalConditionsSchema
      .refine(
        ({ gravity }) =>
          gravity >= GRAVITY_RANGE.min && gravity <= GRAVITY_RANGE.max,
        'Gravity is out of range',
      )
      .optional(),
  })
  .refine(
    ({ mission, customObjective }) => !mission || !customObjective,
    'Choose one objective',
  );
export type SoloOperation = z.infer<typeof soloOperationSchema>;
export interface ISoloOffer {
  readonly id: string;
  readonly name: string;
  readonly employer: string;
  readonly target: string;
  readonly system: string;
  /** Gravity, air and temperature a new battle there takes; absent once it is prepared. */
  readonly planet?: Pick<
    IEnvironmentalConditions,
    'gravity' | 'atmosphere' | 'taint' | 'taintKind' | 'temperature'
  >;
  /** Nobody recorded that planet's air. */
  readonly airAssumed?: true;
  readonly victory: number;
  readonly draw: number;
  readonly defeat: number;
  readonly salvagePercent: number;
  /** The last mission's employer asks again; absent on any other offer. */
  readonly followUp?: true;
  /** Whether fighters help the enemy the server matches. */
  readonly airSupport?: boolean;
}
/** A battle edited after its review was prepared, with its settings now. */
export interface ISoloEditedBattle {
  readonly mapConfig: Omit<IEncounter['mapConfig'], 'board'>;
  /** The name of a loaded board, which replaces the terrain. */
  readonly mapName?: string;
  readonly victoryConditions: IEncounter['victoryConditions'];
}
export type SoloOperationStatus =
  | {
      readonly kind: 'review';
      readonly request: SoloLaunch;
      readonly offer: ISoloOffer;
      readonly settings: SoloOperation;
      readonly opponents: readonly string[];
      readonly edited?: ISoloEditedBattle;
    }
  | {
      readonly kind: 'unavailable';
      readonly launchId: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'playing' | 'ended';
      readonly matchId: string;
      readonly turn: number;
      readonly name: string;
    };
export interface ISoloRosterUnit extends IUnitReadiness {
  readonly condition?: IUnitCombatState;
  readonly limits?: IUnitMaxState;
  /** The trade its crew needs; absent when not known. */
  readonly crewRole?: CampaignPersonnelRole;
  /** A vehicle's full crew; absent for other units and while not known. */
  readonly crewSize?: number;
  /** Whom a 'Mech's cockpit seats; null for one pilot. */
  readonly mechCrew?: IUnitMaxState['mechCrew'];
  /** Whom a small craft seats. */
  readonly vesselCrew?: IUnitMaxState['vesselCrew'];
}
export interface ISoloOperationDesk {
  readonly campaignId: string;
  readonly name: string;
  readonly currentDate: string;
  readonly balance: number;
  readonly head: SoloHead;
  /** null keeps existing matches accessible when future rules cannot be read. */
  readonly rules: IHouseRuleReview | null;
  /** Present only for a verified older campaign awaiting a choice or pinned to v1. */
  readonly ruleMigration?: 'unknown' | 'different' | 'equivalent';
  readonly offers: readonly ISoloOffer[];
  readonly operation: SoloOperationStatus | null;
  readonly units: readonly ISoloRosterUnit[];
  readonly pilots: readonly SerializedCampaignRosterEntry[];
  readonly forces: readonly {
    id: string;
    name: string;
    unitIds: readonly string[];
  }[];
  readonly missions: readonly SerializedCampaignRosterMissionRecord[];
  readonly repairs: readonly IRepairTicket[];
  /** Only between deployments, when the owner can change them. */
  readonly options?: ISoloOptions;
  /** With `options`: whether Alternate Medical can be chosen here. */
  readonly alternateMedical?: boolean;
  /** Only available between deployments on a source that supports recovery. */
  readonly recovery?: readonly ISoloRecoveryQuote[];
  readonly recoveryUnavailable?: string;
  /** Who can be hired; only between deployments. */
  readonly hiring?: readonly IPersonnelMarketOffer[];
  /**
   * The unit market; only between deployments, and absent for a campaign
   * saved without one.
   */
  readonly unitMarket?: {
    readonly offers: readonly IUnitMarketOffer[];
    readonly onTheWay: readonly IUnitDelivery[];
    readonly options: Pick<
      ICampaignOptions,
      'payForUnits' | 'instantUnitMarketDelivery' | 'qualityNamesReversed'
    >;
  };
  /** What each unit sells for or why not; only between deployments. */
  readonly sales?: readonly ({ readonly unitId: string } & (
    | { readonly quote: IUnitSaleQuote }
    | { readonly refusal: string }
  ))[];
  /** Wrecks the employer offers money for; only between deployments. */
  readonly wrecks?: readonly IBattleLossOffer[];
  /** Our people in enemy hands; only between deployments, when there are any. */
  readonly captured?: ICapturedPeopleView;
  /** The company's prisoners; only between deployments, when there are any. */
  readonly prisoners?: IPrisonersView;
  readonly transactions: readonly SerializedTransaction[];
  readonly salvage: Readonly<Record<string, ISalvageReport>>;
  readonly receipts: readonly SoloSettlementReceipt[];
}
