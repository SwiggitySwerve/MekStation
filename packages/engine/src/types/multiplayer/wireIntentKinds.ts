import type { IIntentPayload } from './Protocol';

/**
 * What each order in `Protocol.ts` is for. A new kind goes in one of these
 * lists and in `MATCH_INTENT_KINDS`, which routes it on the server.
 * `matchIntentKinds.test.ts` fails when the lists, the table and the protocol
 * disagree.
 */

/** Orders the battle engine carries out. */
export const ENGINE_WIRE_COMBAT_INTENT_KINDS = [
  'AdvancePhase',
  'Pass',
  'Attack',
  'Concede',
  'Eject',
  'Move',
  'Physical',
  'RequestSpot',
  'GoProne',
  'ActivateMovementEnhancement',
  'TorsoTwist',
  'ClearTurretJam',
  'ClearWeaponJam',
  'SwitchStealthArmor',
  'SwitchEquipment',
  'UnitOrder',
  'Stand',
  'Withdraw',
] as const satisfies readonly IIntentPayload['kind'][];

/** Lobby, seat and rewind requests, which must never reach the engine. */
export const NON_COMBAT_WIRE_INTENT_KINDS = [
  'ForfeitMatch',
  'LaunchMatch',
  'LeaveSeat',
  'MarkSeatAi',
  'OccupySeat',
  'ReassignSeat',
  'RewindRequest',
  'SetAiSlot',
  'SetHumanSlot',
  'SetReady',
] as const satisfies readonly IIntentPayload['kind'][];
