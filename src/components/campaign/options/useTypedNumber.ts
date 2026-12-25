import { useState, type Dispatch, type SetStateAction } from 'react';

interface ITypedNumber {
  readonly draft: string | null;
  readonly setDraft: Dispatch<SetStateAction<string | null>>;
  readonly error: string | undefined;
  readonly setError: Dispatch<SetStateAction<string | undefined>>;
}

/**
 * What the player has typed into an option's number field and why it was
 * refused. Both are dropped when the stored value changes from outside, as on
 * a reset or a preset.
 */
export function useTypedNumber(stored: unknown): ITypedNumber {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(stored);
  if (saved !== stored) {
    setSaved(stored);
    setDraft(null);
    setError(undefined);
  }
  return { draft, setDraft, error, setError };
}
