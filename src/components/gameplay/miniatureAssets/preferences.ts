/**
 * Per-browser cosmetic choices: one per stock design, one force paint and a switch
 * for weapon mounts. Never serialized with a unit, session or replay. Server
 * rendering starts on automatic with team colors and the switch off.
 */
import { useMemo, useSyncExternalStore } from 'react';

import { availableModels, weaponMounts } from './catalog';
import { type MiniaturePaint, normalizePaint, TEAM_PAINT } from './paint';

interface IStoredText {
  readonly read: () => string;
  readonly subscribe: (notify: () => void) => () => void;
  readonly write: (raw: string) => void;
}
/** One `localStorage` key that survives unavailable storage for this page
 * and follows other tabs. When storage cannot be written, or cannot be read
 * back, this tab keeps the value it wrote in memory until another tab
 * changes the key. */
function storedText(key: string, changed: string): IStoredText {
  let temporary: string | undefined;
  const stored = (): string | undefined => {
    try {
      return localStorage.getItem(key) ?? '';
    } catch {
      return undefined;
    }
  };
  const read = () => temporary ?? stored() ?? '';
  const subscribe = (notify: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === key) {
        temporary = undefined;
        notify();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(changed, notify);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(changed, notify);
    };
  };
  const write = (raw: string) => {
    try {
      localStorage.setItem(key, raw);
      temporary = stored() === raw ? undefined : raw;
    } catch {
      temporary = raw;
    }
    window.dispatchEvent(new Event(changed));
  };
  return { read, subscribe, write };
}
const choiceText = storedText(
  'mekstation.miniatures.v1',
  'mekstation-miniatures-changed',
);
const mountText = storedText(
  'mekstation.miniatures.mounts.v1',
  'mekstation-miniature-mounts-changed',
);
const paintText = storedText(
  'mekstation.miniatures.paint.v1',
  'mekstation-miniature-paint-changed',
);
const automatic = () => '';

export function useMiniaturePaint(): MiniaturePaint {
  const raw = useSyncExternalStore(
    paintText.subscribe,
    paintText.read,
    automatic,
  );
  return useMemo(() => {
    if (!raw) return TEAM_PAINT;
    try {
      return normalizePaint(JSON.parse(raw));
    } catch {
      return TEAM_PAINT;
    }
  }, [raw]);
}

export function setMiniaturePaint(choice: MiniaturePaint): void {
  paintText.write(JSON.stringify(normalizePaint(choice)));
}

function permitted(id: string, value: unknown): value is string {
  return availableModels(id).some((m) => m.id === value);
}
function parse(raw: string) {
  const choices = new Map<string, string>();
  if (!raw) return choices;
  try {
    const object: unknown = JSON.parse(raw);
    if (object && typeof object === 'object' && !Array.isArray(object)) {
      for (const [id, value] of Object.entries(object))
        if (permitted(id, value)) choices.set(id, value);
    }
  } catch {
    /* A corrupt preference is equivalent to no override. */
  }
  return choices;
}
export function useMiniatureChoices(): ReadonlyMap<string, string> {
  const raw = useSyncExternalStore(
    choiceText.subscribe,
    choiceText.read,
    automatic,
  );
  return useMemo(() => parse(raw), [raw]);
}

export function setMiniatureChoice(designId: string, choice: string): void {
  if (choice && !permitted(designId, choice)) return;
  const next = parse(choiceText.read());
  if (choice) next.set(designId, choice);
  else next.delete(designId);
  choiceText.write(JSON.stringify(Object.fromEntries(next)));
}

/** "Show fitted weapon mounts when available". Anything but the exact stored
 * word, including a corrupt value, reads as off. */
const mountsOn = 'on';
export function useMountSwitch(): boolean {
  return (
    useSyncExternalStore(mountText.subscribe, mountText.read, automatic) ===
    mountsOn
  );
}
export function setMountSwitch(on: boolean): void {
  mountText.write(on ? mountsOn : 'off');
}

/** Explicit per-design choices always win. With the switch on, a design
 * without one uses its approved mount; with it off, the choices are
 * returned unchanged. */
export function effectiveChoices(
  choices: ReadonlyMap<string, string>,
  showMounts: boolean,
): ReadonlyMap<string, string> {
  if (!showMounts) return choices;
  const out = new Map(choices);
  for (const [designId, mount] of weaponMounts())
    if (!out.has(designId)) out.set(designId, mount.id);
  return out;
}
export function useEffectiveMiniatureChoices(): ReadonlyMap<string, string> {
  const choices = useMiniatureChoices();
  const showMounts = useMountSwitch();
  return useMemo(
    () => effectiveChoices(choices, showMounts),
    [choices, showMounts],
  );
}
