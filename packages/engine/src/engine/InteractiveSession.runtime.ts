import type { BotPlayer } from '@/simulation/ai/BotPlayer';
import type { IWeapon } from '@/simulation/ai/types';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type {
  IGameConfig,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import type {
  CombatOutcomeJournal,
  IOutcomePublicationStorage,
} from './combatOutcomeJournal';

export interface IInteractiveSessionRuntimeContext {
  readonly gameConfig: IGameConfig;
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly movementByUnit: Map<string, IMovementCapability>;
  readonly gunneryByUnit: Map<string, number>;
  readonly pilotingByUnit: Map<string, number>;
  readonly tonnageByUnit: Map<string, number>;
  readonly grid: IHexGrid;
  readonly botPlayer: BotPlayer;
  readonly d6Roller: D6Roller | undefined;
  readonly startedAt: string;
  readonly linkage: IBattleLaunchLinkage;
  readonly getSession: () => IGameSession;
  readonly setSession: (session: IGameSession) => void;
  /** Commits events that are already settled, rolling nothing for them. */
  readonly adoptSession?: (session: IGameSession) => void;
  readonly outcomeJournal: CombatOutcomeJournal;
  readonly getOutcomePublicationStorage: () =>
    | IOutcomePublicationStorage
    | undefined;
  readonly getSuppressOutcomePublication: () => boolean;
  readonly getDeferCommandEffects?: () => boolean;
  readonly markMatchLogDiverged: () => void;
  readonly hasMatchLogDiverged: () => boolean;
  /** `taken`: another tab has gone on with this match and saved it. */
  readonly noteFailedSave: (why: 'failed' | 'taken') => void;
  readonly getFailedSave: () => 'failed' | 'taken' | undefined;
  /** The save of the match's ending while it runs. */
  readonly noteEndingSave: (saved: Promise<void>) => void;
  readonly getEndingSave: () => Promise<void> | undefined;
}
