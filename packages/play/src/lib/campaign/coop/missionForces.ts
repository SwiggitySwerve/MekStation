/**
 * Which force each player brings to a co-op mission, decided and read from
 * the campaign's own record.
 *
 * A pick is a `MissionForceChosen` event. `foldMissionForces` reads the picks
 * back from any copy of the record, and `decideMissionForce` is the one rule
 * for making a new one, so every device that holds the record agrees on whose
 * force is whose.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
  IMissionForceChosenPayload,
} from '@/types/campaign/CampaignSync';

import { ForceRole } from '@/types/campaign/enums/ForceRole';
import { FormationLevel } from '@/types/campaign/enums/FormationLevel';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';

import type { ICampaignParticipationRecord } from './campaignForceRecords';

/** The standing pick of each player for each mission, in no order. */
export type MissionForces = readonly IMissionForceChosenPayload[];

/** `foreign-force`: no such force, or another player has it. */
export type MissionForceRefusal =
  | 'foreign-force'
  | 'force-required'
  | 'empty-force'
  | 'unit-stays-home'
  | 'host-only'
  | 'not-a-participant';

/**
 * The sentence that keeps one unit of the saved campaign at home, or undefined
 * when its record says nothing of the kind. The server and the page both read
 * it from the campaign's combat states, as the launch refusal does.
 */
export function whyCampaignUnitStaysHome(
  campaign:
    | Partial<Pick<ICampaign, 'unitCombatStates' | 'unitMaxStates'>>
    | null
    | undefined,
  unitId: string,
): string | undefined {
  const state = campaign?.unitCombatStates?.[unitId];
  return state && whyUnitStaysHome(state, campaign?.unitMaxStates?.[unitId]);
}

/**
 * Fold one event into the picks. A new pick replaces that player's earlier
 * one. When it takes a force another player had, which only the game master
 * may do, the two swap: the other player gets the first player's old force,
 * or waits in Command HQ when there was none. A removed player's picks go.
 */
export function foldMissionForces(
  picks: MissionForces,
  event: ICampaignEvent,
): MissionForces {
  if (event.type === 'ParticipantRemoved') {
    const { participantId } = event.payload;
    return picks.filter((pick) => pick.playerId !== participantId);
  }
  if (event.type !== 'MissionForceChosen') return picks;
  const next = event.payload;
  const mine = (pick: IMissionForceChosenPayload): boolean =>
    pick.missionId === next.missionId && pick.playerId === next.playerId;
  const given = picks.find(mine)?.forceId;
  return [
    ...picks
      .filter((pick) => !mine(pick))
      .map((pick): IMissionForceChosenPayload => {
        if (
          pick.missionId !== next.missionId ||
          next.forceId === undefined ||
          pick.forceId !== next.forceId
        )
          return pick;
        const { missionId, playerId } = pick;
        return given === undefined
          ? { missionId, playerId, choice: 'command-hq' }
          : { missionId, playerId, choice: pick.choice, forceId: given };
      }),
    next,
  ];
}

/** Every standing pick in a campaign's record. */
export function missionForcesOf(
  events: readonly ICampaignEvent[],
): MissionForces {
  return events.reduce(foldMissionForces, [] as MissionForces);
}

/**
 * Whether `actorId` may make `pick`. A player picks for themselves, any force
 * of the campaign that nobody else has for the mission; the game master may
 * pick for anybody and take a force from another player. Who deploys needs a
 * force with units, none of which stays home; who stays in Command HQ needs
 * none. A default leaves a standing pick alone, unless that pick deploys a
 * unit that now stays home.
 */
export function decideMissionForce(input: {
  readonly picks: MissionForces;
  readonly forceUnits: NonNullable<ICampaignAuthoritativeState['forceUnits']>;
  /** Whether damage keeps a unit home; absent when nothing is known. */
  readonly unitStaysHome?: (unitId: string) => boolean;
  readonly actorId: string;
  readonly gameMasterId: string;
  readonly isParticipant: (playerId: string) => boolean;
  readonly pick: IMissionForceChosenPayload;
  /** A pick nobody asked for: it changes no standing pick and takes nothing. */
  readonly asDefault?: boolean;
}):
  | { readonly ok: true; readonly unchanged: boolean }
  | { readonly ok: false; readonly reason: MissionForceRefusal } {
  const { picks, pick, actorId, gameMasterId } = input;
  const refuse = (reason: MissionForceRefusal) =>
    ({ ok: false, reason }) as const;
  const isGameMaster = actorId === gameMasterId;
  if (pick.playerId !== actorId && !isGameMaster) return refuse('host-only');
  if (!input.isParticipant(pick.playerId)) return refuse('not-a-participant');
  const standing = picks.find(
    (held) =>
      held.missionId === pick.missionId && held.playerId === pick.playerId,
  );
  const staysHome = (forceId: string): boolean =>
    (input.forceUnits[forceId] ?? []).some(
      (unitId) => input.unitStaysHome?.(unitId) === true,
    );
  const stale =
    standing?.choice === 'deploy' &&
    standing.forceId !== undefined &&
    staysHome(standing.forceId);
  if (input.asDefault && standing && !stale)
    return { ok: true, unchanged: true };
  if (pick.forceId === undefined) {
    if (pick.choice === 'deploy') return refuse('force-required');
  } else {
    const units = input.forceUnits[pick.forceId];
    if (!units) return refuse('foreign-force');
    if (pick.choice === 'deploy' && units.length === 0)
      return refuse('empty-force');
    if (pick.choice === 'deploy' && staysHome(pick.forceId))
      return refuse('unit-stays-home');
    const holder = picks.find(
      (held) =>
        held.missionId === pick.missionId && held.forceId === pick.forceId,
    );
    if (
      holder &&
      holder.playerId !== pick.playerId &&
      (input.asDefault || !isGameMaster)
    )
      return refuse('foreign-force');
  }
  return {
    ok: true,
    unchanged:
      standing?.choice === pick.choice && standing.forceId === pick.forceId,
  };
}

/**
 * The picks of one mission with the units each force holds now. A pick whose
 * force has left the campaign is no pick any more.
 */
export function missionParticipation(input: {
  readonly picks: MissionForces;
  readonly missionId: string;
  readonly matchId: string;
  readonly gameMasterId: string;
  readonly forceUnits: NonNullable<ICampaignAuthoritativeState['forceUnits']>;
}): readonly ICampaignParticipationRecord[] {
  return input.picks.flatMap((pick) => {
    if (pick.missionId !== input.missionId) return [];
    const record = {
      matchId: input.matchId,
      missionId: pick.missionId,
      playerId: pick.playerId,
      role: pick.playerId === input.gameMasterId ? 'host' : 'guest',
      choice: pick.choice,
    } as const;
    if (pick.forceId === undefined) return [record];
    const unitIds = input.forceUnits[pick.forceId];
    if (!unitIds) return [];
    return [
      {
        ...record,
        force: {
          id: pick.forceId,
          name: pick.forceId,
          subForceIds: [],
          unitIds: [...unitIds],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          createdAt: '1970-01-01T00:00:00.000Z',
          updatedAt: '1970-01-01T00:00:00.000Z',
        },
      },
    ];
  });
}
