/**
 * The save dialog's chassis and variant fields for one open session. Opening,
 * reopening or new initial names reset the fields while rendering, so the first
 * paint already shows the initial names and no later effect replaces text the
 * user typed into that paint.
 */
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

export interface ShownNames {
  readonly chassis: string;
  readonly variant: string;
}

export function useOpenSessionNames(
  isOpen: boolean,
  initialChassis: string,
  initialVariant: string,
): {
  readonly chassis: string;
  readonly setChassis: (chassis: string) => void;
  readonly variant: string;
  readonly setVariant: (variant: string) => void;
  /**
   * The names the fields show now: the committed ones, or text typed after
   * that commit. An effect of the commit reads these, never stale render values.
   */
  readonly shownNames: RefObject<ShownNames>;
} {
  const [chassis, setChassisState] = useState(initialChassis);
  const [variant, setVariantState] = useState(initialVariant);
  // The same reset-while-rendering as useDeferredSave's scope. A fresh mount
  // that is already open starts from the initial names, so it needs none.
  const [scope, setScope] = useState({
    isOpen,
    initialChassis,
    initialVariant,
  });
  if (
    scope.isOpen !== isOpen ||
    scope.initialChassis !== initialChassis ||
    scope.initialVariant !== initialVariant
  ) {
    setScope({ isOpen, initialChassis, initialVariant });
    if (isOpen) {
      setChassisState(initialChassis);
      setVariantState(initialVariant);
    }
  }
  const shownNames = useRef<ShownNames>({ chassis, variant });
  // Only a change of the committed names updates shownNames: StrictMode
  // re-runs a fresh mount's effects with the mount's names, which must not
  // replace text a setter wrote since.
  const committed = useRef<ShownNames>({ chassis, variant });
  useLayoutEffect(() => {
    const last = committed.current;
    if (last.chassis === chassis && last.variant === variant) return;
    committed.current = { chassis, variant };
    shownNames.current = { chassis, variant };
  }, [chassis, variant]);
  const setChassis = useCallback((value: string) => {
    shownNames.current = { ...shownNames.current, chassis: value };
    setChassisState(value);
  }, []);
  const setVariant = useCallback((value: string) => {
    shownNames.current = { ...shownNames.current, variant: value };
    setVariantState(value);
  }, []);
  return { chassis, setChassis, variant, setVariant, shownNames };
}
