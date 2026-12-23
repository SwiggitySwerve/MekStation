import { useSyncExternalStore } from 'react';

import {
  useAccessibilityStore,
  type AccessibilityState,
} from '@/stores/useAccessibilityStore';
import {
  useAppearanceStore,
  type AppearanceState,
} from '@/stores/useAppearanceStore';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

interface MatchMediaTarget {
  readonly matchMedia?: (query: string) => MediaQueryList;
}

const accessibilityReducesMotion = (state: AccessibilityState): boolean =>
  state.reduceMotion;

/** Any level below full; the draft is the Settings page's live preview. */
const appearanceReducesMotion = (state: AppearanceState): boolean =>
  (state.draftAppearance?.animationLevel ?? state.animationLevel) !== 'full';

/** True when the system, Reduce Motion or Animation Level asks for less motion. */
export function getPrefersReducedMotion(
  target: MatchMediaTarget | undefined = browserWindow(),
): boolean {
  return (
    accessibilityReducesMotion(useAccessibilityStore.getState()) ||
    appearanceReducesMotion(useAppearanceStore.getState()) ||
    systemReducesMotion(target)
  );
}

function systemReducesMotion(target: MatchMediaTarget | undefined): boolean {
  return target?.matchMedia?.(REDUCED_MOTION_QUERY)?.matches ?? false;
}

export function subscribePrefersReducedMotion(
  callback: (enabled: boolean) => void,
  target: MatchMediaTarget | undefined = browserWindow(),
): () => void {
  const media = target?.matchMedia?.(REDUCED_MOTION_QUERY);
  if (!media) return () => undefined;

  const listener = (event: MediaQueryListEvent) => {
    callback(event.matches);
  };

  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }

  media.addListener(listener);
  return () => media.removeListener(listener);
}

/**
 * The live value of {@link getPrefersReducedMotion}. The server cannot know the
 * system setting, so a server-drawn page starts with full motion and corrects
 * itself right after hydration.
 */
export function usePrefersReducedMotion(): boolean {
  const accessibility = useAccessibilityStore(accessibilityReducesMotion);
  const appearance = useAppearanceStore(appearanceReducesMotion);
  const system = useSyncExternalStore(
    subscribePrefersReducedMotion,
    () => systemReducesMotion(browserWindow()),
    () => false,
  );

  return accessibility || appearance || system;
}

function browserWindow(): MatchMediaTarget | undefined {
  return typeof window === 'undefined' ? undefined : window;
}
