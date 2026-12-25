import { useEffect, useRef, type RefObject } from 'react';

/**
 * Brings a game master's form into view from its first line and gives it the
 * focus, once for each `tool`. The form takes the focus itself, not its first
 * field, so a phone does not open its keyboard over it.
 */
export function useFormInView<E extends HTMLElement>(
  tool: string,
): RefObject<E | null> {
  const form = useRef<E>(null);
  useEffect(() => {
    form.current?.focus({ preventScroll: true });
    form.current?.scrollIntoView?.({ block: 'start' });
  }, [tool]);
  return form;
}
