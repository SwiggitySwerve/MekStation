/**
 * The match a player is setting up, over the two pages of Create Match. It
 * lives in this browser tab, so Back and a reload keep it.
 */
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { IMapPlace } from '@/types/battlefield/MapChoice';
import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { TeamLayout } from '@/types/multiplayer/Lobby';

import { environmentalConditionsSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { TerrainPreset, type IImportedBoard } from '@/types/encounter';
import { mapNumberSchema } from '@/types/gameplay/BattleLimits';
import {
  defaultSeats,
  hasTwoSides,
  HOSTED_LAYOUTS,
  layoutWithUnits,
  MAX_SIDE_SEATS,
} from '@/types/multiplayer/Lobby';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';

/** Told apart from others where it is used, by the code that knows recipes. */
const storedObject = <T extends object>() =>
  z.custom<T>((value) => typeof value === 'object' && value !== null);

const STORAGE_KEY = 'mekstation.multiplayer.matchDraft';

/** Who plays a seat: a friend who joins, someone here, or the computer. */
const SEAT_PLAYERS = ['invite', 'here', 'computer'] as const;
export type SeatPlayer = (typeof SEAT_PLAYERS)[number];

const seatSchema = z
  .object({
    playedBy: z.enum(SEAT_PLAYERS),
    unitRef: z.string(),
    pilotName: z.string(),
    gunnery: z.number(),
    piloting: z.number(),
    savedPilotId: z.string(),
  })
  .partial();

const draftSchema = z.object({
  /** The players on each side; `seatLayout` has their seats. */
  layout: z.enum(HOSTED_LAYOUTS) satisfies z.ZodType<TeamLayout>,
  /** Absent is one; a free-for-all always has one. */
  unitsPerPlayer: z.number().int().min(1).max(MAX_SIDE_SEATS).optional(),
  /** Null until the player types one; then the signed-in name does not count. */
  displayName: z.string().nullable(),
  mapRadius: z.number(),
  /** Absent is open ground. */
  terrain: z.enum(TerrainPreset).optional(),
  mapNumber: mapNumberSchema.optional(),
  /** A loaded board; its size and ground replace the two above. */
  board: importedBoardSchema.optional(),
  /** Of a generated `board`: how it was made. Kept here, never sent. */
  origin: storedObject<IBattlefieldOrigin>().optional(),
  /** The planet and date it was made for. Kept here, never sent. */
  place: storedObject<IMapPlace>().optional(),
  turnLimit: z.number(),
  optionalRules: z.array(z.string()).readonly(),
  /** A Minefields select value; empty or absent is None. */
  minefields: z.string().optional(),
  /** The battle conditions chosen; empty or absent is an ordinary day. */
  conditions: environmentalConditionsSchema.partial().optional(),
  /** An objective select value (`matchObjective.ts`); empty is Destroy All. */
  objective: z.string().optional(),
  customObjective: z.string().optional(),
  /** A Hidden Information select value; empty or absent is Off. */
  hiddenInformation: z.string().optional(),
  /** What the player changed, by seat; every other seat has the defaults. */
  seats: z.record(z.string(), seatSchema),
});

/** One seat's changes. Typed values stay while a saved pilot replaces them. */
export type MatchDraftSeat = Readonly<z.infer<typeof seatSchema>>;

export interface IMatchDraft {
  readonly layout: TeamLayout;
  readonly unitsPerPlayer?: number;
  readonly displayName: string | null;
  readonly mapRadius: number;
  readonly terrain?: TerrainPreset;
  readonly mapNumber?: number;
  readonly board?: IImportedBoard;
  readonly origin?: IBattlefieldOrigin;
  readonly place?: IMapPlace;
  readonly turnLimit: number;
  readonly optionalRules: readonly string[];
  readonly minefields?: string;
  readonly conditions?: Partial<IEnvironmentalConditions>;
  readonly objective?: string;
  readonly customObjective?: string;
  readonly hiddenInformation?: string;
  readonly seats: Readonly<Record<string, MatchDraftSeat>>;
}

export const NEW_MATCH_DRAFT: IMatchDraft = {
  layout: '1v1',
  displayName: null,
  mapRadius: 8,
  turnLimit: 20,
  optionalRules: [],
  seats: {},
};

let current: IMatchDraft | null = null;
const listeners = new Set<() => void>();

/** The stored draft; a new one when nothing readable is stored. */
function read(): IMatchDraft {
  if (current) return current;
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    const parsed = draftSchema.safeParse(JSON.parse(stored ?? 'null'));
    current = parsed.success ? parsed.data : NEW_MATCH_DRAFT;
  } catch {
    current = NEW_MATCH_DRAFT;
  }
  return current;
}

type DraftSides = Pick<IMatchDraft, 'layout' | 'unitsPerPlayer'>;

/** The units each player may bring: everyone has one in a free-for-all. */
export const playedUnits = ({
  layout,
  unitsPerPlayer = 1,
}: DraftSides): number => (hasTwoSides(layout) ? unitsPerPlayer : 1);

/** Whether each side can hold the units of its players. */
export const unitsFit = (draft: DraftSides): boolean =>
  layoutWithUnits(draft.layout, playedUnits(draft)) !== null;

/** The seats of the match, one for each unit. */
export const seatLayout = (draft: DraftSides): TeamLayout =>
  layoutWithUnits(draft.layout, playedUnits(draft)) ?? draft.layout;

/** The seats a host gets who chooses nothing: the first player's. */
export const hostSeats = (draft: DraftSides): readonly string[] =>
  defaultSeats(seatLayout(draft))
    .slice(0, playedUnits(draft))
    .map(({ slotId }) => slotId);

/** Who plays the seat; unless chosen, the host the first and friends the rest. */
export function seatPlayer(
  draft: DraftSides & Pick<IMatchDraft, 'seats'>,
  slotId: string,
): SeatPlayer {
  return (
    draft.seats[slotId]?.playedBy ??
    (hostSeats(draft).includes(slotId) ? 'here' : 'invite')
  );
}

/**
 * The board played on. A generated map is made for two rows of starts, so a
 * free-for-all plays the preset; the map stays in the draft for two sides.
 */
export const playedBoard = ({
  layout,
  board,
  origin,
}: Pick<IMatchDraft, 'layout' | 'board' | 'origin'>):
  | IImportedBoard
  | undefined => (origin && !hasTwoSides(layout) ? undefined : board);

/** A seat the layout does not have gives its saved pilot back. */
function freePilots(draft: IMatchDraft): IMatchDraft['seats'] {
  const present = new Set(
    defaultSeats(seatLayout(draft)).map((seat) => seat.slotId),
  );
  return Object.fromEntries(
    Object.entries(draft.seats).map(([slotId, seat]) => {
      if (present.has(slotId)) return [slotId, seat];
      const { savedPilotId: _freed, ...rest } = seat;
      return [slotId, rest];
    }),
  );
}

export function updateMatchDraft(patch: Partial<IMatchDraft>): void {
  const next = { ...read(), ...patch };
  current = { ...next, seats: freePilots(next) };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Without storage the draft lasts until the next reload.
  }
  listeners.forEach((listener) => listener());
}

/**
 * Sets up one person against three computers. The units and the other settings
 * stay, but information is open: hidden, everybody chooses in the lobby, which
 * is made for guests.
 */
export function draftFreeForAll(): void {
  const layout = 'ffa-4';
  const { seats } = read();
  updateMatchDraft({
    layout,
    hiddenInformation: undefined,
    seats: {
      ...seats,
      ...Object.fromEntries(
        defaultSeats(layout).map(({ slotId }, index) => [
          slotId,
          { ...seats[slotId], playedBy: index === 0 ? 'here' : 'computer' },
        ]),
      ),
    },
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The draft; the server and the first paint after a reload see a new one. */
export function useMatchDraft(): IMatchDraft {
  return useSyncExternalStore(subscribe, read, () => NEW_MATCH_DRAFT);
}
