/**
 * Where each unit stands when several share a hex, and which units the viewer
 * can count and pick there. A unit the viewer does not know at a hex takes no
 * place and is not counted, so a stack never gives a hidden unit away.
 */
import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import {
  findBattleArmorPassengerHost,
  isBattleArmorPassengerToken,
} from '@/components/gameplay/UnitToken/BattleArmorPassengerBadges';
import { HEX_SIZE } from '@/constants/hexMap';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { coordToKey, hexEquals, keyToCoord } from '@/utils/gameplay/hexMath';

export interface IHexPlace {
  /** Offset from the hex centre on the ground, as the viewer faces it. */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface IHexStack {
  readonly hex: IHexCoordinate;
  readonly unitIds: readonly string[];
}

const place = (x: number, y: number, scale: number): IHexPlace => ({
  x: x * HEX_SIZE,
  y: y * HEX_SIZE,
  scale,
});

/** Side by side, a triangle, a square; the limits allow no more than four. */
const PLACES: Readonly<Record<number, readonly IHexPlace[]>> = {
  2: [place(-0.4, 0, 0.7), place(0.4, 0, 0.7)],
  // The top middle stays free for the count.
  3: [place(-0.4, -0.3, 0.6), place(0.4, -0.3, 0.6), place(0, 0.4, 0.6)],
  4: [
    place(-0.36, -0.36, 0.56),
    place(0.36, -0.36, 0.56),
    place(-0.36, 0.36, 0.56),
    place(0.36, 0.36, 0.56),
  ],
};

/** The place of one unit of a stack; a damaged record may hold more than four. */
export function placeInStack(index: number, count: number): IHexPlace {
  const listed = PLACES[count]?.[index];
  if (listed) return listed;
  const angle = (index / count) * 2 * Math.PI;
  return place(0.5 * Math.cos(angle), 0.5 * Math.sin(angle), 0.45);
}

/** One side stays together; a contact shows no side, so contacts come last. */
function standingOrder(a: IUnitToken, b: IUnitToken): number {
  const group = (token: IUnitToken) =>
    !isTokenVisibleToViewer(token)
      ? ALL_GAME_SIDES.length
      : ALL_GAME_SIDES.indexOf(token.side);
  const key = (token: IUnitToken) => `${group(token)} ${token.unitId}`;
  const [left, right] = [key(a), key(b)];
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * The units the viewer knows at a hex: those that can fight, then wrecks,
 * then contacts. A squad riding on a unit there is picked through its host.
 */
export function unitsKnownAt(
  tokens: readonly IUnitToken[],
  hex: IHexCoordinate,
): readonly IUnitToken[] {
  const rank = (token: IUnitToken): number =>
    !isTokenVisibleToViewer(token) ? 2 : token.isDestroyed ? 1 : 0;
  return tokens
    .filter((token) => {
      const known = viewerKnownTokenPosition(token);
      return known !== null && hexEquals(known, hex) && !rides(token, tokens);
    })
    .sort((a, b) => rank(a) - rank(b) || standingOrder(a, b));
}

function rides(token: IUnitToken, tokens: readonly IUnitToken[]): boolean {
  return (
    isTokenVisibleToViewer(token) &&
    isBattleArmorPassengerToken(token) &&
    findBattleArmorPassengerHost(token, tokens) !== undefined
  );
}

/**
 * Every hex that shows more than one unit, as text. Units are ordered within a
 * stack; the stacks themselves follow token order. Equal tokens in equal order
 * give the same key, so the map redraws only when a stack changes. Wrecks lie under
 * the units, and a unit on the move takes its place when it arrives.
 */
export function hexStackKey(
  tokens: readonly IUnitToken[],
  moving?: ReadonlyMap<string, unknown>,
): string {
  const byHex = new Map<string, IUnitToken[]>();
  for (const token of tokens) {
    const known = viewerKnownTokenPosition(token);
    if (
      !known ||
      (token.isDestroyed && isTokenVisibleToViewer(token)) ||
      moving?.has(token.unitId) ||
      rides(token, tokens)
    )
      continue;
    const key = coordToKey(known);
    const here = byHex.get(key);
    if (here) here.push(token);
    else byHex.set(key, [token]);
  }
  const stacks = Array.from(byHex)
    .filter(([, here]) => here.length > 1)
    .map(([key, here]) => [
      key,
      ...here.sort(standingOrder).map(({ unitId }) => unitId),
    ]);
  return stacks.length > 0 ? JSON.stringify(stacks) : '';
}

export function hexStacks(key: string): readonly IHexStack[] {
  if (!key) return [];
  return (JSON.parse(key) as [string, ...string[]][]).map(
    ([hex, ...unitIds]) => ({ hex: keyToCoord(hex), unitIds }),
  );
}

export function hexPlaces(
  stacks: readonly IHexStack[],
): ReadonlyMap<string, IHexPlace> {
  return new Map(
    stacks.flatMap(({ unitIds }) =>
      unitIds.map(
        (id, index) => [id, placeInStack(index, unitIds.length)] as const,
      ),
    ),
  );
}
