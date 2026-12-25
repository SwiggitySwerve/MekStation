import type {
  IAttackDeclaredPayload,
  IGameUnit,
  IGameSession,
  IHexGrid,
  IToHitModifier,
  IToHitModifierDetail,
  IUnitGameState,
  IWeaponAttack,
  IWeaponAttackData,
  RangeBracket,
} from '@/types/gameplay';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import type { ILiveWeaponCandidate } from './attackLegality';
import type { ILOSInterveningTerrainEffect } from './lineOfSight';

export interface IDeclareAttackContext {
  readonly session: IGameSession;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weapons: readonly IWeaponAttack[];
  /** Full stable inventory for name-only legacy damage. Never the selected volley. */
  readonly attackerRoster?: readonly ILiveWeaponCandidate[];
  readonly range: number;
  readonly rangeBracket: RangeBracket;
  readonly indirectFireResolution: IIndirectFireResolution | undefined;
  readonly targetHex?: IHexCoordinate;
  readonly grid?: IHexGrid;
  readonly targetPartialCover: boolean;
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
  readonly targetTerrainModifier: IToHitModifierDetail | null;
  readonly selectedAMSWeaponIds?: IAttackDeclaredPayload['selectedAMSWeaponIds'];
  readonly selectedAMSWeaponMounts?: IAttackDeclaredPayload['selectedAMSWeaponMounts'];
  readonly volleyTargetIds?: readonly string[];
}

export interface IAttackParticipants {
  readonly attacker: IGameUnit;
  readonly attackerUnit: IUnitGameState;
  readonly targetUnit: IUnitGameState;
}

export interface IDeclaredAttackToHit {
  readonly finalToHit: number;
  readonly indirectFireResolution?: IIndirectFireResolution;
  readonly modifiers: readonly IToHitModifier[];
  readonly weaponToHits?: readonly Pick<
    IWeaponAttackData,
    'toHitNumber' | 'modifiers'
  >[];
}

export type DeclareAttack = (
  session: IGameSession,
  attackerId: string,
  targetId: string,
  weapons: readonly IWeaponAttack[],
  range: number,
  rangeBracket: RangeBracket,
  indirectFireResolution?: IIndirectFireResolution,
  targetHex?: IHexCoordinate,
  targetPartialCover?: boolean,
  interveningTerrainEffects?: readonly ILOSInterveningTerrainEffect[],
  targetTerrainModifier?: IToHitModifierDetail | null,
  selectedAMSWeaponIds?: IAttackDeclaredPayload['selectedAMSWeaponIds'],
  selectedAMSWeaponMounts?: IAttackDeclaredPayload['selectedAMSWeaponMounts'],
  attackerRoster?: readonly ILiveWeaponCandidate[],
  grid?: IHexGrid,
  volleyTargetIds?: readonly string[],
) => IGameSession;
