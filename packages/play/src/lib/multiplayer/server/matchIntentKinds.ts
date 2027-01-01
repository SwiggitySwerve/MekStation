import type { IIntentPayload } from '@/types/multiplayer/Protocol';

import type { MatchStatus } from './IMatchStore';

type IntentPolicy =
  | { readonly route: 'engine' | 'rewind' }
  | {
      readonly route: 'lobby';
      readonly hostOnly: boolean;
      readonly statuses: readonly MatchStatus[];
    };

/** One classification for wire routing, lifecycle admission and handler types. */
export const MATCH_INTENT_KINDS = {
  Move: { route: 'engine' },
  Stand: { route: 'engine' },
  GoProne: { route: 'engine' },
  ChangeAltitude: { route: 'engine' },
  ActivateMovementEnhancement: { route: 'engine' },
  TorsoTwist: { route: 'engine' },
  ClearTurretJam: { route: 'engine' },
  ClearWeaponJam: { route: 'engine' },
  SwitchStealthArmor: { route: 'engine' },
  SwitchEquipment: { route: 'engine' },
  UnitOrder: { route: 'engine' },
  Fly: { route: 'engine' },
  ChooseC3Network: { route: 'engine' },
  ChooseArrivalHex: { route: 'engine' },
  EnterTunnel: { route: 'engine' },
  Attack: { route: 'engine' },
  HexAttack: { route: 'engine' },
  Strafe: { route: 'engine' },
  Bomb: { route: 'engine' },
  Physical: { route: 'engine' },
  RequestSpot: { route: 'engine' },
  Pass: { route: 'engine' },
  AdvancePhase: { route: 'engine' },
  Concede: { route: 'engine' },
  GmCorrection: { route: 'engine' },
  DeclareResult: { route: 'engine' },
  Eject: { route: 'engine' },
  Withdraw: { route: 'engine' },
  RevealUnit: { route: 'engine' },
  OccupySeat: { route: 'lobby', hostOnly: false, statuses: ['lobby'] },
  LeaveSeat: { route: 'lobby', hostOnly: false, statuses: ['lobby'] },
  ReassignSeat: { route: 'lobby', hostOnly: true, statuses: ['lobby'] },
  SetAiSlot: { route: 'lobby', hostOnly: true, statuses: ['lobby'] },
  SetHumanSlot: { route: 'lobby', hostOnly: true, statuses: ['lobby'] },
  SetReady: { route: 'lobby', hostOnly: false, statuses: ['lobby'] },
  PickUnit: { route: 'lobby', hostOnly: false, statuses: ['lobby'] },
  LaunchMatch: { route: 'lobby', hostOnly: true, statuses: ['lobby'] },
  // Who may give these depends on who is away: `awayDeciders`.
  MarkSeatAi: { route: 'lobby', hostOnly: false, statuses: ['active'] },
  TakeOver: { route: 'lobby', hostOnly: false, statuses: ['active'] },
  MarkAway: { route: 'lobby', hostOnly: false, statuses: ['active'] },
  EndAway: { route: 'lobby', hostOnly: false, statuses: ['active'] },
  DeclineConcede: { route: 'lobby', hostOnly: false, statuses: ['active'] },
  // The host of a co-op mission gives up for everyone. A lobby has no battle
  // to lose, so the order is for a match in progress.
  ForfeitMatch: { route: 'lobby', hostOnly: true, statuses: ['active'] },
  RewindRequest: { route: 'rewind' },
} as const satisfies Record<IIntentPayload['kind'], IntentPolicy>;

type IntentKindForRoute<R extends IntentPolicy['route']> = {
  [K in keyof typeof MATCH_INTENT_KINDS]: (typeof MATCH_INTENT_KINDS)[K]['route'] extends R
    ? K
    : never;
}[keyof typeof MATCH_INTENT_KINDS];

export type LobbyIntentKind = IntentKindForRoute<'lobby'>;
export type EngineIntent = Extract<
  IIntentPayload,
  { kind: IntentKindForRoute<'engine'> }
>;

export function isLobbyIntentKind(
  kind: IIntentPayload['kind'],
): kind is LobbyIntentKind {
  return MATCH_INTENT_KINDS[kind].route === 'lobby';
}

export function lobbyIntentAllowedInStatus(
  kind: LobbyIntentKind,
  status: MatchStatus,
): boolean {
  const statuses: readonly MatchStatus[] = MATCH_INTENT_KINDS[kind].statuses;
  return statuses.includes(status);
}

/** A reconnect may repeat setup, never a decision about a running battle. */
export function isLobbySetup(kind: IIntentPayload['kind']): boolean {
  return (
    isLobbyIntentKind(kind) &&
    lobbyIntentAllowedInStatus(kind, 'lobby') &&
    !lobbyIntentAllowedInStatus(kind, 'active')
  );
}
