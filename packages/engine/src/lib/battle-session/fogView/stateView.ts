import type {
  GameSide,
  IGameConfig,
  IGameCreatedPayload,
  IGameSession,
  IGameState,
  IGameUnit,
  IPassenger,
  IUnitGameState,
} from '@/types/gameplay';
/** The battle state as one audience may know it, built from an allow-list. */
import type {
  FogAudience,
  FogDetail,
  IFogContact,
  IFogView,
} from '@/types/gameplay/FogView';

import { battleSides } from '@/utils/gameplay/battleSides';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { SideKnowledge } from './knowledge';

import { minefieldFor } from '../hiddenMinefields';
import { withKnownMarks } from './marks';
import { knownRosterUnit, lostUnitState, seenUnitState } from './unitView';
import { ViewCopy } from './viewCopy';

type StateKey = keyof IGameState;

/**
 * `open` travels as it is, `cut` is rebuilt below, `never` stays on the
 * server. A new field does not compile until it is decided.
 */
const STATE_KEYS = {
  directResolution: 'open',
  wholeTorsoLoss: 'open',
  meleeDamageOnce: 'open',
  minesMetOnTheWay: 'open',
  movementHeatWaits: 'open',
  flightSight: 'open',
  sequencedTurns: 'open',
  sideOrder: 'open',
  rangedRules: 'open',
  ecmLineEndsOnly: 'open',
  coreC3UnderEcm: 'open',
  coreProbeSmoke: 'open',
  coreProbeEcm: 'open',
  probesSeeThroughWoods: 'open',
  ghostTargets: 'open',
  gameId: 'open',
  status: 'open',
  turn: 'open',
  phase: 'open',
  initiativeWinner: 'open',
  firstMover: 'open',
  result: 'open',
  objectives: 'open',
  retreatVictory: 'open',
  electromagneticInterference: 'open',
  units: 'cut',
  minefields: 'cut',
  groundObjects: 'cut',
  c3State: 'cut',
  c3Network: 'cut',
  activationIndex: 'cut',
  turnEvents: 'cut',
  terrainOverrides: 'cut',
  fogView: 'cut',
  demolitionCharges: 'cut',
  limbsInHex: 'cut',
  windDirection: 'open',
  customVictory: 'open',
  victoryProposal: 'open',
  victoryPoints: 'open',
  mission: 'cut',
  reinforcements: 'cut',
  passengers: 'cut',
  below: 'cut',
  // Both name every unit of the battle and what it opened with.
  pointsAtOpening: 'never',
  crippleVictory: 'never',
  // Rises when an enemy is lost, seen or not.
  battleMorale: 'never',
} as const satisfies Record<StateKey, 'open' | 'cut' | 'never'>;

/** `seed` would tell every roll to come. */
const CONFIG_KEYS = {
  houseRules: 'open',
  mapRadius: 'open',
  mapHalfWidth: 'open',
  turnLimit: 'open',
  victoryConditions: 'open',
  optionalRules: 'open',
  neuralInterfaceMode: 'open',
  fogOfWar: 'open',
  fogDetail: 'open',
  deployRow: 'open',
  environmentalConditions: 'open',
  encounterId: 'open',
  campaignId: 'open',
  contractId: 'open',
  scenarioId: 'open',
  forcedWithdrawal: 'open',
  seed: 'never',
} as const satisfies Record<keyof IGameConfig, 'open' | 'never'>;

/** The parts of the opening that travel as they are. */
const OPENING_KEYS = {
  replayFidelityVersion: 'open',
  turnSequence: 'open',
  searchlights: 'open',
  wholeTorsoLoss: 'open',
  meleeDamageOnce: 'open',
  minesMetOnTheWay: 'open',
  badAirGetsIn: 'open',
  movementHeatWaits: 'open',
  flightSight: 'open',
  directResolution: 'open',
  hexTerrain: 'open',
  tunnels: 'open',
  objectives: 'open',
  // Rebuilt in the view, for this audience.
  config: 'cut',
  units: 'cut',
  groundObjects: 'cut',
  minefields: 'cut',
  c3Network: 'cut',
  // Names the units that leave; the state holds what this audience may know.
  mission: 'never',
  // Both sum up the forces.
  encounterMeta: 'never',
  quickMeta: 'never',
} as const satisfies Record<
  keyof IGameCreatedPayload,
  'open' | 'cut' | 'never'
>;

export interface IFogViewSource {
  readonly opening: IGameCreatedPayload;
  readonly session: Pick<
    IGameSession,
    'config' | 'createdAt' | 'units' | 'currentState' | 'events'
  >;
  readonly audience: FogAudience;
  readonly contacts: SideKnowledge;
  /** A unit of another side with no more of its flight than was seen. */
  readonly flightInSight: (unit: IUnitGameState) => IUnitGameState;
}

/** Whether the audience owns the unit. Watchers own nothing. */
export function ownsUnit(
  audience: FogAudience,
  unit: Pick<IUnitGameState, 'side'>,
): boolean {
  return unit.side === audience;
}

const seenBefore = new WeakMap<
  IUnitGameState,
  {
    readonly detail: FogDetail;
    readonly entry: IGameUnit | undefined;
    readonly shown: IUnitGameState;
  }
>();

/**
 * What is seen of a state, worked out once: a state is never changed in place,
 * and most events leave most units alone.
 */
function seenOnce(
  unit: IUnitGameState,
  detail: FogDetail,
  entry: IGameUnit | undefined,
): IUnitGameState {
  const last = seenBefore.get(unit);
  if (last?.detail === detail && last.entry === entry) return last.shown;
  const shown = seenUnitState(unit, detail, entry);
  seenBefore.set(unit, { detail, entry, shown });
  return shown;
}

/** `contact` for a mark of an old place, `null` for a unit with no mark. */
function unitOnBoard(
  unit: IUnitGameState,
  entry: IGameUnit | undefined,
  contact: IFogContact | undefined,
  flightInSight: IFogViewSource['flightInSight'],
): IUnitGameState | null {
  if (!contact) return null;
  if (contact.seen) return seenOnce(flightInSight(unit), contact.detail, entry);
  return contact.lastKnown ? lostUnitState(unit, contact.lastKnown) : null;
}

/** An empty list would tell the audience that the other side has entries. */
const orLeftOut = <T extends object>(list: T): T | undefined =>
  Object.keys(list).length > 0 ? list : undefined;

/**
 * A passenger of an enemy. The space it takes would tell its strength, and the
 * hex and facing it boarded with would tell where: it has its carrier's.
 */
function seenPassenger(
  { carrierId, unit, ...place }: IPassenger,
  { detail }: IFogContact,
  entry: IGameUnit | undefined,
  carrier: IUnitGameState | undefined,
): IPassenger {
  const { position, facing } = carrier ?? unit;
  return {
    carrierId,
    ...(detail === 'exact' ? place : {}),
    unit: seenUnitState({ ...unit, position, facing }, detail, entry),
  } as IPassenger;
}

function knownPassengers(
  { session, audience, contacts }: IFogViewSource,
  own: ReadonlySet<string>,
  entries: ReadonlyMap<string, IGameUnit>,
  sides: readonly GameSide[],
): IGameState['passengers'] {
  const { passengers, units } = session.currentState;
  const known = Object.entries(passengers ?? {}).flatMap(
    ([id, passenger]): readonly (readonly [string, IPassenger])[] => {
      if (own.has(id)) return [[id, passenger]];
      const contact = contacts[id];
      return contact?.seen
        ? [
            [
              id,
              seenPassenger(
                passenger,
                contact,
                entries.get(id),
                units[passenger.carrierId],
              ),
            ],
          ]
        : [];
    },
  );
  return orLeftOut(
    Object.fromEntries(
      known.map(([id, passenger]) => {
        const unit = withKnownMarks(passenger.unit, audience, sides);
        return [
          id,
          unit === passenger.unit ? passenger : { ...passenger, unit },
        ];
      }),
    ),
  );
}

function ownNetworks(
  networks: IGameState['c3Network'],
  own: ReadonlySet<string>,
): IGameState['c3Network'] {
  const known = orLeftOut(
    (networks?.networks ?? []).filter((network) =>
      network.members.every((member) => own.has(member.entityId)),
    ),
  );
  return known && { networks: known };
}

/** The entries whose key the table calls `open`. */
function openEntries<T extends object>(
  value: T,
  table: Readonly<Record<string, string>>,
): T {
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key]) => Object.hasOwn(table, key) && table[key] === 'open',
    ),
  ) as T;
}

/**
 * The map is open to all, except that a wreck tells of a lost unit: its rubble
 * shows once the wreck was seen. No change names the unit or event behind it.
 */
function knownTerrain(
  { session, contacts }: IFogViewSource,
  own: ReadonlySet<string>,
): NonNullable<IGameState['terrainOverrides']> {
  return Object.fromEntries(
    Object.entries(session.currentState.terrainOverrides ?? {}).flatMap(
      ([hex, override]) => {
        const { sourceUnitId, sourceEventId: _event, ...shown } = override;
        const known =
          override.reason !== 'battlefield_wreckage' ||
          (sourceUnitId !== undefined &&
            (own.has(sourceUnitId) ||
              contacts[sourceUnitId]?.lastKnown?.destroyed));
        return known ? [[hex, shown]] : [];
      },
    ),
  );
}

/**
 * What lies in the hexes where the audience has a unit, which can pick it up.
 * Anywhere else a limb would tell of a unit that lost it out of sight.
 */
function limbsAtHand(
  { units, limbsInHex }: IGameState,
  own: ReadonlySet<string>,
): IGameState['limbsInHex'] {
  const at = new Set(
    Object.values(units)
      .filter(({ id }) => own.has(id))
      .map(({ position }) => coordToKey(position)),
  );
  return orLeftOut(
    Object.fromEntries(
      Object.entries(limbsInHex ?? {}).filter(
        ([hex, count]) => count > 0 && at.has(hex),
      ),
    ),
  );
}

/** The mission: its goal is open, the units it names are the side's own. */
function knownMission(
  { mission }: IGameState,
  own: ReadonlySet<string>,
): IGameState['mission'] {
  return (
    mission && {
      ...mission,
      crippledAtStart: mission.crippledAtStart.filter((id) => own.has(id)),
      ...(mission.exit && {
        exit: {
          ...mission.exit,
          unitIds: mission.exit.unitIds.filter((id) => own.has(id)),
        },
      }),
    }
  );
}

/**
 * The view of `audience`. `contacts` is what it knows of units it does not
 * own. The result is plain JSON and shares nothing with the full state. With the
 * `copy` of the view before, what did not change is not built again.
 */
export function buildFogView(
  source: IFogViewSource,
  copy: ViewCopy = new ViewCopy(),
): IFogView {
  const { session, audience, contacts } = source;
  const { currentState: state } = session;
  // Those still on their way are the side's own too.
  const own = new Set(
    Object.values(battleUnits(state)).flatMap((unit) =>
      ownsUnit(audience, unit) ? [unit.id] : [],
    ),
  );
  const entries = new Map(session.units.map((unit) => [unit.id, unit]));
  const sides = battleSides(state.units);
  const units: Record<string, IUnitGameState> = {};
  for (const [id, unit] of Object.entries(state.units)) {
    const shown = own.has(id)
      ? unit
      : unitOnBoard(unit, entries.get(id), contacts[id], source.flightInSight);
    if (shown) units[id] = withKnownMarks(shown, audience, sides);
  }
  // One that boarded or went below out of sight leaves its mark: without it, all
  // would know.
  for (const [id, { unit }] of Object.entries({
    ...state.passengers,
    ...state.below,
  })) {
    const contact = contacts[id];
    if (!own.has(id) && contact?.lastKnown && !contact.seen)
      units[id] = lostUnitState(unit, contact.lastKnown);
  }
  const roster: Record<string, IGameUnit> = {};
  for (const unit of session.units) {
    const contact = contacts[unit.id];
    if (own.has(unit.id)) roster[unit.id] = unit;
    else if (contact) roster[unit.id] = knownRosterUnit(unit, contact.detail);
  }
  const activeId = getActivePhaseUnitId(session);
  const active = activeId === null ? undefined : state.units[activeId];
  const knowsActive =
    activeId !== null && (own.has(activeId) || contacts[activeId]?.seen);
  const c3State = ownNetworks(state.c3State, own);
  const c3Network = ownNetworks(state.c3Network, own);
  const view: IFogView = {
    config: openEntries(session.config, CONFIG_KEYS),
    createdAt: session.createdAt,
    opening: openEntries<IFogView['opening']>(source.opening, OPENING_KEYS),
    roster,
    state: {
      ...openEntries(state, STATE_KEYS),
      activationIndex: 0,
      turnEvents: [],
      units,
      ...(c3State ? { c3State } : {}),
      ...(c3Network ? { c3Network } : {}),
      minefields: Object.fromEntries(
        Object.entries(state.minefields ?? {}).flatMap(([key, field]) => {
          const known = minefieldFor(field, {
            audience,
            sides,
          });
          return known ? [[key, known]] : [];
        }),
      ),
      groundObjects: Object.fromEntries(
        Object.entries(state.groundObjects ?? {}).filter(
          ([, { carriedByUnitId: by }]) =>
            by === undefined || own.has(by) || contacts[by]?.seen,
        ),
      ),
      terrainOverrides: knownTerrain(source, own),
      limbsInHex: limbsAtHand(state, own),
      mission: knownMission(state, own),
      reinforcements: orLeftOut(
        Object.fromEntries(
          Object.entries(state.reinforcements ?? {}).filter(
            ([, { unit }]) => unit.side === audience,
          ),
        ),
      ),
      passengers: knownPassengers(source, own, entries, sides),
      below: orLeftOut(
        Object.fromEntries(
          Object.entries(state.below ?? {}).filter(([id]) => own.has(id)),
        ),
      ),
      demolitionCharges: orLeftOut(
        (state.demolitionCharges ?? []).filter(({ side }) => side === audience),
      ),
      fogView: {
        contacts,
        activeSide: active?.side ?? null,
        activeUnitId: knowsActive ? activeId : null,
      },
    },
  };
  return copy.of(view, unknownUnits(source));
}

/** Units of the battle the audience has never had a contact for. */
export function unknownUnits({
  session,
  audience,
  contacts,
}: IFogViewSource): ReadonlySet<string> {
  return new Set(
    Object.values(battleUnits(session.currentState))
      .filter((unit) => !ownsUnit(audience, unit) && !contacts[unit.id])
      .map((unit) => unit.id),
  );
}

/** What the event rules may ask about the audience. */
export interface IFogEventAudience {
  readonly audience: FogAudience;
  /** The sides of the battle. */
  readonly sides: readonly GameSide[];
  owns(unitId: string): boolean;
  /** In sight right after the event. Own units always are. */
  sees(unitId: string): boolean;
  /** In sight right before the event. Own units always are. */
  saw(unitId: string): boolean;
  /** The step reached for a unit; `exact` for an own unit. */
  detail(unitId: string): FogDetail | null;
  /** Whether a unit in this hex would be in sight right after the event. */
  seesHex(
    unitId: string,
    hex: { readonly q: number; readonly r: number },
  ): boolean;
}
