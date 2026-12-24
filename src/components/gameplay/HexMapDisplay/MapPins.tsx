/**
 * Pins a player sets on the battle map for themselves. They live only in this
 * browser's storage, under the battle and the player: no order, event or
 * message carries them, so the match record and other players never have them.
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
import { coordToKey, hexEquals, keyToCoord } from '@/utils/gameplay/hexMath';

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
/** What this page wrote while storage was unavailable. */
const unsaved = new Map<string, string>();

function readText(key: string): string {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeText(key: string, text: string): void {
  try {
    if (text) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, text);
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

function savePins(key: string, pins: readonly IMapPin[]): void {
  writeText(
    key,
    pins.length
      ? JSON.stringify(
          Object.fromEntries(
            pins.map(({ hex, name }) => [coordToKey(hex), name]),
          ),
        )
      : '',
  );
}

/** One player's pins in one battle. */
export function useMapPins(battleId: string, viewer: string): IMapPins {
  const key = `mekstation.map-pins.v1:${JSON.stringify([battleId, viewer])}`;
  const text = useSyncExternalStore(
    subscribe,
    useCallback(() => readText(key), [key]),
    () => '',
  );
  return useMemo(() => {
    const others = (hex: IHexCoordinate): readonly IMapPin[] =>
      parsePins(readText(key)).filter((pin) => !hexEquals(pin.hex, hex));
    return {
      pins: parsePins(text),
      place: (hex, name) =>
        savePins(key, [
          ...others(hex),
          { hex, name: name.trim().slice(0, MAP_PIN_NAME_LENGTH) },
        ]),
      remove: (hex) => savePins(key, others(hex)),
    };
  }, [key, text]);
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
