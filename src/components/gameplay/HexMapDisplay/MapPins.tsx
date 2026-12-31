/**
 * Pins a player sets on the battle map for themselves. They live only in this
 * browser, under the battle and the player: no order, event or message carries
 * them, so the match record and other players never have them. Those of a
 * battle that is never saved are held in memory alone.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_PIN_PAINT } from '@/constants/mapOverlays';
import { heldPinTexts, mapPinKey } from '@/stores/heldMapPins';
import { coordToKey, hexEquals, keyToCoord } from '@/utils/gameplay/hexMath';
import { isUnsavedBattle } from '@/utils/gameplay/unsavedBattles';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';

export interface IMapPin {
  readonly hex: IHexCoordinate;
  /** Empty when the player gave none. */
  readonly name: string;
}

export interface IMapPins {
  readonly pins: readonly IMapPin[];
  /** Pins the hex, or renames the pin that is there. */
  readonly place: (hex: IHexCoordinate, name: string) => void;
  readonly remove: (hex: IHexCoordinate) => void;
}

/** Longer names would run over the neighbouring hexes. */
export const MAP_PIN_NAME_LENGTH = 24;
const CHANGED = 'mekstation-map-pins-changed';

/** `stored` is false for pins that are never written to the browser. */
function readText(key: string, stored: boolean): string {
  const held = heldPinTexts.get(key);
  if (held !== undefined || !stored) return held ?? '';
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeText(key: string, text: string, stored: boolean): void {
  try {
    if (!stored) heldPinTexts.set(key, text);
    else {
      if (text) localStorage.setItem(key, text);
      else localStorage.removeItem(key);
      heldPinTexts.delete(key);
    }
  } catch {
    heldPinTexts.set(key, text);
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(notify: () => void): () => void {
  window.addEventListener('storage', notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(CHANGED, notify);
  };
}

/** Stored as names by hex key; anything unreadable counts as no pins. */
function parsePins(text: string): readonly IMapPin[] {
  if (!text) return [];
  try {
    const names: unknown = JSON.parse(text);
    if (!names || typeof names !== 'object') return [];
    return Object.entries(names).flatMap(([key, name]) =>
      /^-?\d+,-?\d+$/.test(key) && typeof name === 'string'
        ? [{ hex: keyToCoord(key), name }]
        : [],
    );
  } catch {
    return [];
  }
}

function savePins(
  key: string,
  pins: readonly IMapPin[],
  stored: boolean,
): void {
  writeText(
    key,
    pins.length
      ? JSON.stringify(
          Object.fromEntries(
            pins.map(({ hex, name }) => [coordToKey(hex), name]),
          ),
        )
      : '',
    stored,
  );
}

/** One player's pins in one battle. */
export function useMapPins(battleId: string, viewer: string): IMapPins {
  const key = mapPinKey(battleId, viewer);
  const stored = !isUnsavedBattle(battleId);
  const text = useSyncExternalStore(
    subscribe,
    useCallback(() => readText(key, stored), [key, stored]),
    () => '',
  );
  return useMemo(() => {
    const others = (hex: IHexCoordinate): readonly IMapPin[] =>
      parsePins(readText(key, stored)).filter(
        (pin) => !hexEquals(pin.hex, hex),
      );
    return {
      pins: parsePins(text),
      place: (hex, name) =>
        savePins(
          key,
          [
            ...others(hex),
            { hex, name: name.trim().slice(0, MAP_PIN_NAME_LENGTH) },
          ],
          stored,
        ),
      remove: (hex) => savePins(key, others(hex), stored),
    };
  }, [key, stored, text]);
}

/** Null on boards that offer no pins: replays, previews and spectators. */
export const MapPinsContext = createContext<IMapPins | null>(null);

/** The player's pins, above the ground and below the units. */
export function MapPinsLayer(): React.ReactElement | null {
  const pins = useContext(MapPinsContext)?.pins;
  const projection = useOverlayTabletopProjection();
  if (!pins?.length) return null;
  return (
    <g data-testid="map-pins-layer" pointerEvents="none">
      {pins.map(({ hex, name }) => {
        const key = coordToKey(hex);
        return (
          <g
            key={key}
            role="img"
            aria-label={`Your pin${name ? ` ${name}` : ''} at hex ${hex.q}, ${hex.r}`}
            data-testid={`map-pin-${key}`}
            data-map-key="pin"
          >
            <OverlayUpright
              projection={projection}
              anchor={overlayHexCenter(projection, hex)}
            >
              {({ x, y }) => (
                <g transform={`translate(${x} ${y})`}>
                  {/* A drop whose point stands in the hex. */}
                  <path
                    d="M0 4 C-4 -5 -11 -9 -11 -17 A11 11 0 1 1 11 -17 C11 -9 4 -5 0 4 Z"
                    fill={MAP_PIN_PAINT.fill}
                    stroke={MAP_PIN_PAINT.edge}
                    strokeWidth={2}
                  />
                  <circle cy={-17} r={4} fill={MAP_PIN_PAINT.edge} />
                  {name && (
                    <text
                      y={HEX_SIZE * 0.5}
                      textAnchor="middle"
                      fontSize={HEX_SIZE * 0.3}
                      fontWeight="bold"
                      fill={MAP_PIN_PAINT.fill}
                      stroke={MAP_PIN_PAINT.edge}
                      strokeWidth={4}
                      strokeLinejoin="round"
                      paintOrder="stroke"
                    >
                      {name}
                    </text>
                  )}
                </g>
              )}
            </OverlayUpright>
          </g>
        );
      })}
    </g>
  );
}
