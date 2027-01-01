/** Limit presentation facts before consulting a model index or any caches.
 * @spec docs/miniature-weapon-mounts.md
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
import { isQuadVee } from '@/utils/gameplay/movement/quadVee';
import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/utils/gameplay/viewerTokenVisibility';

import {
  omittedSectionsForLocations,
  type SectionId,
} from '../miniatureHierarchy/sectionHierarchy';
import { mechId } from './mechId';
import { recordedFittings, type IRecordedFitting } from './recordedFittings';

type SessionUnit = Pick<
  IGameUnit,
  | 'id'
  | 'side'
  | 'unitRef'
  | 'tonnage'
  | 'unitType'
  | 'isQuad'
  | 'isTripod'
  | 'conversionMode'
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
  /** CombatLocation strings per unit, from the same session snapshot the
   * tokens were projected from. Omit when that cannot be guaranteed. */
  readonly destroyedLocations?: Readonly<Record<string, readonly string[]>>;
}

export interface IBodyRequest {
  readonly reference: string;
  /** Viewer-local visual preference, never copied to the session. */
  readonly appearance?: string;
  /** The same for the weapons on an unarmed body: point to shape. */
  readonly weaponShapes?: Readonly<Record<string, string>>;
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
  /** Present only when at least one section is omitted. */
  readonly sectionLoss?: true;
}

interface IResolvedRequest {
  readonly request: IBodyRequest;
  /** Local ownership is a display fact, never part of the asset request. */
  readonly own: boolean;
  /** Resolved omitted sections, canonical order; [] when intact. Not in `key`. */
  readonly omitted: readonly SectionId[];
}

export interface IDisplayModel extends IResolvedRequest {
  readonly token: IMechToken;
  readonly key: string;
}

function requestFor(
  token: IMechToken,
  roster: IBattleRoster,
): IResolvedRequest | undefined {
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
  // The map sprite does not distinguish QuadVees or tripods. Read those
  // construction facts only for units whose loadout the viewer may see.
  const construction = !roster.solo || own ? unit : undefined;
  const quad = token.isQuad ?? construction?.isQuad;
  const tripod = construction?.isTripod;
  if (
    (token.isQuad !== undefined &&
      construction?.isQuad !== undefined &&
      token.isQuad !== construction.isQuad) ||
    (quad && tripod) ||
    (token.isLAM && (quad || tripod))
  )
    return;
  let configuration: MechConfiguration | undefined;
  if (quad) {
    configuration =
      construction && isQuadVee(construction)
        ? MechConfiguration.QUADVEE
        : MechConfiguration.QUAD;
  } else if (tripod) configuration = MechConfiguration.TRIPOD;
  else if (token.isLAM) configuration = MechConfiguration.LAM;
  const common = {
    reference: unit.unitRef,
    tonnage: unit.tonnage ?? adapted,
    weight: token.weightClass,
    configuration,
  };
  const snapshot = unit.customUnitDefinition;
  const disclosedLoss =
    construction &&
    roster.destroyedLocations &&
    Object.hasOwn(roster.destroyedLocations, unitId)
      ? omittedSectionsForLocations(
          roster.destroyedLocations[unitId] ?? [],
          configuration,
        )
      : [];
  const sectionLoss =
    disclosedLoss.length > 0 ? { sectionLoss: true as const } : {};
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
      request: {
        ...common,
        ...sectionLoss,
        custom: {
          chassis,
          tonnage,
          configuration: snapshot.configuration,
          equipment,
        },
      },
      own,
      omitted: disclosedLoss,
    };
  }
  const rows =
    construction && Object.hasOwn(roster.weapons, unitId)
      ? roster.weapons[unitId]
      : undefined;
  return {
    request: {
      ...common,
      ...sectionLoss,
      fittings: recordedFittings(unit.criticalSlotManifest, rows),
      weapons: rows?.map(({ id, name, location, mountingArc }) => ({
        id,
        name,
        location,
        mountingArc,
      })),
    },
    own,
    omitted: disclosedLoss,
  };
}

export function displayModels(
  tokens: readonly IUnitToken[],
  roster: IBattleRoster,
  choices?: ReadonlyMap<string, string>,
  shapes?: ReadonlyMap<string, NonNullable<IBodyRequest['weaponShapes']>>,
): IDisplayModel[] {
  const out: IDisplayModel[] = [];
  for (const token of tokens) {
    if (
      token.unitType !== TokenUnitType.Mech ||
      !isTokenVisibleToViewer(token) ||
      !viewerKnownTokenPosition(token)
    )
      continue;
    const resolved = requestFor(token, roster);
    if (!resolved) continue;
    const { request: facts, own, omitted } = resolved;
    const id =
      !facts.custom && facts.weapons ? mechId(facts.reference) : undefined;
    const appearance = id ? choices?.get(id) : undefined;
    const weaponShapes = id ? shapes?.get(id) : undefined;
    const request: IBodyRequest = {
      ...facts,
      ...(appearance && { appearance }),
      ...(weaponShapes && { weaponShapes }),
    };
    out.push({ token, request, key: JSON.stringify(request), own, omitted });
  }
  return out;
}
