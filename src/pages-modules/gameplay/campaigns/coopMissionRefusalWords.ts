import { COOP_MISSION_UNIT_LIMIT } from '@/lib/campaign/coop/missionPlaces';

const RELOAD = 'Reload the page and try again.';
const CHOOSE_AGAIN = 'Check which units each player deploys and try again.';

/** What the player reads for each code the server refuses a mission with. */
const COOP_MISSION_REFUSAL_WORDS: Readonly<Record<string, string>> = {
  COOP_MISSION_ROSTER_LIMIT: `A co-op battle holds at most ${COOP_MISSION_UNIT_LIMIT} units, enemies included. Deploy fewer units and try again.`,
  COOP_MISSION_PARTICIPATION_REQUIRED:
    'Every player must choose to deploy or stay at headquarters before the mission starts.',
  COOP_MISSION_CONTRACT_NOT_STARTED:
    'This contract has not started. Its battles come once the company is there.',
  COOP_MISSION_UNIT_NOT_READY: 'A deploying unit is not ready.',
  COOP_MISSION_UNSUPPORTED_UNIT: 'A deploying unit cannot fight in a battle.',
  COOP_MISSION_INVALID_UNITS: CHOOSE_AGAIN,
  COOP_MISSION_INVALID_UNIT_REF: CHOOSE_AGAIN,
  COOP_MISSION_INVALID_CONTRIBUTION: CHOOSE_AGAIN,
  COOP_MISSION_INCOMPLETE_ROSTER: CHOOSE_AGAIN,
  COOP_MISSION_DUPLICATE_UNIT: 'The same unit is deployed twice.',
  COOP_MISSION_STALE_HEAD: `The campaign changed while you were starting the mission. ${RELOAD}`,
  COOP_MISSION_IDENTITY_CONFLICT: `This mission was already started with different choices. ${RELOAD}`,
  COOP_MISSION_BATTLE_RUNNING:
    'This battle is already being fought. Reload the page to open it.',
  COOP_MISSION_BATTLE_DECIDED:
    'This battle was already fought. Reload the page before you start another one.',
  COOP_MISSION_BATTLE_BEGUN_ALONE:
    'This battle was already started in single-player. End the co-op session to finish it there or to launch it again.',
  COOP_MISSION_RULES_REVIEW_REQUIRED:
    'Read and accept the shared battle rules on the campaign dashboard first.',
  COOP_MISSION_HOUSE_RULES_UNSUPPORTED:
    'This campaign cannot use these house rules in a co-op battle.',
  COOP_MISSION_HOST_REQUIRED: 'Only the host can start this mission.',
  COOP_MISSION_FORBIDDEN: 'You are not allowed to start this mission.',
  COOP_MISSION_INVALID_SESSION: `The co-op session is no longer open. ${RELOAD}`,
  COOP_MISSION_UNKNOWN: `The mission is no longer available. ${RELOAD}`,
  COOP_MISSION_INVALID_OPFOR:
    'The enemy force for this mission could not be set up.',
  COOP_MISSION_FOG_WITHOUT_SEED:
    'This campaign is too old for hidden information: the other players could work out the enemy. Turn it off and try again.',
  COOP_MISSION_ROLLS_NOT_KEPT:
    'This campaign cannot keep reinforcement rolls. Let all forces start on the map.',
  COOP_MISSION_LEGACY_RECEIPT:
    'This mission was started by an older version and cannot be continued.',
  COOP_MISSION_RECOVERY_REFUSED:
    'The mission started earlier could not be restored.',
  COOP_MISSION_STORE_FAILURE:
    'The server could not save the mission. Try again.',
};

/** The words for a launch failure; a message without a known code stands. */
export function coopMissionFailureText(message: string): string {
  const code = /COOP_MISSION_[A-Z_]+/.exec(message)?.[0] ?? '';
  return COOP_MISSION_REFUSAL_WORDS[code] ?? message;
}
