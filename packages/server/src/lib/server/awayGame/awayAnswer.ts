export type AwayAnswer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

export const refuse = (error: string) => ({ ok: false, error }) as const;
