/**
 * The records that say which participant brings which force to a co-op
 * mission: the live participation choice and the durable claim row.
 */

import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';
import type { IForce } from '@/types/campaign/Force';

export interface ICampaignParticipationRecord {
  readonly matchId: string;
  readonly missionId: string;
  readonly playerId: string;
  readonly role: 'host' | 'guest';
  readonly choice: CoopParticipationChoice;
  /** Absent for a player in Command HQ who brings no force. */
  readonly force?: IForce;
}

/** One durable claim row, as migration reads them back. */
export interface ICampaignSessionForceClaim {
  readonly missionId: string;
  readonly forceId: string;
  readonly participantId: string;
}
