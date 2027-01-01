import { useCallback, useEffect, useRef } from 'react';

/**
 * A button that is switched off or removed by its own press drops the focus.
 * Each time `stage` changes while nothing has the focus, it goes to the element
 * that holds the returned ref: the next step. It is never taken from another.
 */
export function useNextStepFocus(
  stage: string,
): (element: HTMLElement | null) => void {
  const nextStep = useRef<HTMLElement | null>(null);
  const seen = useRef(stage);
  useEffect(() => {
    if (seen.current === stage) return;
    seen.current = stage;
    const { activeElement, body } = document;
    if (!activeElement || activeElement === body) nextStep.current?.focus();
  }, [stage]);
  return useCallback((element) => {
    nextStep.current = element;
  }, []);
}
