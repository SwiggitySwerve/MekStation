import { useRef, useState } from 'react';
const COPIED_MS = 1500;

export function useCopyText(code: string) {
  const text = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<'idle' | 'copied' | 'selected'>('idle');

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
      window.setTimeout(() => setState('idle'), COPIED_MS);
    } catch {
      // Browsers offer no clipboard on a plain http address, which is how
      // others reach a game on the local network. Select it for them instead.
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setState('selected');
    }
  };

  return { text, copy, state };
}
