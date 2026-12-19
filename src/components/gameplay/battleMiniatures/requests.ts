/** Limit presentation facts before consulting a model index or any caches.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import type {
  IGameUnit,
  IMechToken,
  IUnitToken,
  IWeaponStatus,
  GameSide,
} from '@/types/gameplay';

import { TokenUnitType } from '@/types/gameplay';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/utils/gameplay/viewerTokenVisibility';

import { mechId } from './mechId';
import { recordedFittings, type IRecordedFitting } from './recordedFittings';

type SessionUnit = Pick<
  IGameUnit,
  | 'id'
  | 'side'
  | 'unitRef'
  | 'tonnage'
  | 'unitType'
  | 'customUnitDefinition'
  | 'criticalSlotManifest'
>;
type Weapon = Pick<IWeaponStatus, 'name' | 'id' | 'mountingArc'> & {
  readonly location?: string;
};
type MechSnapshot = Extract<
  NonNullable<IGameUnit['customUnitDefinition']>,
  { unitType: 'BattleMech' }
>;

export interface IBattleRoster {
  readonly units: readonly SessionUnit[];
  readonly fogOfWar: boolean;
  readonly playerSide: GameSide;
  /** Only the original interactive board has a full-information roster. */
  readonly weapons: Readonly<Record<string, readonly Weapon[]>>;
  /** Solo operations disclose only the player's adapted profiles. */
  readonly solo?: {
    readonly playerIds: ReadonlySet<string>;
    readonly tonnageByUnit: ReadonlyMap<string, number>;
  };
}

export interface IBodyRequest {
  readonly reference: string;
  /** Viewer-local visual preference, never copied to the session. */
  readonly appearance?: string;
  readonly tonnage?: number;
  readonly weight?: IMechToken['weightClass'];
  readonly configuration?: MechConfiguration;
  readonly custom?: Pick<
    MechSnapshot,
    'chassis' | 'tonnage' | 'configuration' | 'equipment'
  >;
  /** Missing and explicitly empty rosters both prohibit equipment lookups.
   * Only the latter can match a stock profile with no combat weapons. */
  readonly weapons?: readonly Weapon[];
  readonly fittings?: readonly IRecordedFitting[];
}

export interface IDisplayModel {
  readonly token: IMechToken;
  readonly request: IBodyRequest;
  readonly key: string;
}

function requestFor(
  token: IMechToken,
  roster: IBattleRoster,
): IBodyRequest | undefined {
  const { unitId, side } = token;
  const own = roster.solo
    ? roster.solo.playerIds.has(unitId)
    : side === roster.playerSide;
  if (roster.fogOfWar && (token.fogStatus !== 'visible' || !own)) return;
  const unit = roster.units.find((u) => u.id === unitId);
  if (
    !unit ||
    unit.side !== side ||
    !unit.unitRef ||
    (unit.unitType !== undefined && !isMechUnit({ unitType: unit.unitType }))
  )
    return;
  const adapted = own ? roster.solo?.tonnageByUnit.get(unitId) : undefined;
  if (
    adapted !== undefined &&
    unit.tonnage !== undefined &&
    adapted !== unit.tonnage
  )
    return;
  if (token.isQuad && token.isLAM) return;
  const configuration = token.isQuad
    ? MechConfiguration.QUAD
    : token.isLAM
      ? MechConfiguration.LAM
      : undefined;
  const common = {
    reference: unit.unitRef,
    tonnage: unit.tonnage ?? adapted,
    weight: token.weightClass,
    configuration,
  };
  const snapshot = unit.customUnitDefinition;
  if (snapshot !== undefined) {
    if (
      !own ||
      snapshot?.unitType !== 'BattleMech' ||
      snapshot.id !== unit.unitRef ||
      snapshot.configuration !== 'Biped' ||
      !Array.isArray(snapshot.equipment) ||
      configuration !== undefined ||
      (common.tonnage !== undefined && common.tonnage !== snapshot.tonnage)
    )
      return;
    const { chassis, tonnage, equipment } = snapshot;
    return {
      ...common,
      custom: {
        chassis,
        tonnage,
        configuration: snapshot.configuration,
        equipment,
      },
    };
  }
  const rows =
    (!roster.solo || own) && Object.hasOwn(roster.weapons, unitId)
      ? roster.weapons[unitId]
      : undefined;
  return {
    ...common,
    fittings: rows?.length
      ? recordedFittings(unit.criticalSlotManifest, rows)
      : undefined,
    weapons: rows?.map(({ id, name, location, mountingArc }) => ({
      id,
      name,
      location,
      mountingArc,
    })),
  };
}

export function displayModels(
  tokens: readonly IUnitToken[],
  roster: IBattleRoster,
  choices?: ReadonlyMap<string, string>,
): IDisplayModel[] {
  const out: IDisplayModel[] = [];
  for (const token of tokens) {
    if (
      token.unitType !== TokenUnitType.Mech ||
      !isTokenVisibleToViewer(token) ||
      !viewerKnownTokenPosition(token)
    )
      continue;
    const facts = requestFor(token, roster);
    if (!facts) continue;
    const id =
      !facts.custom && facts.weapons ? mechId(facts.reference) : undefined;
    const appearance = id ? choices?.get(id) : undefined;
    const request = appearance ? { ...facts, appearance } : facts;
    out.push({ token, request, key: JSON.stringify(request) });
  }
  return out;
}
