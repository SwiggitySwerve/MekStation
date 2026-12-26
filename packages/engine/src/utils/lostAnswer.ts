import { NoAnswerError, untilAnswered } from './loadJson';

/** The answer to a change, from whether the server turned out to have it. */
export const answerFrom = (
  stored: boolean,
): { success: boolean; error?: string } =>
  stored
    ? { success: true }
    : {
        success: false,
        error:
          'The connection was lost before the change was stored. Try again.',
      };

/**
 * Sends a change once. When its answer is lost, nobody knows whether it was
 * stored, and sending it again could do it, or charge it, twice. So `readBack`
 * asks what the server has now, until it answers, and gives the answer from
 * that. `silent` gets two sentences to choose from each time the server did not
 * answer: what is done about it, and that of `untilAnswered`. It stops asking
 * once `left` is aborted.
 */
export function sendOnce<T>(
  send: () => Promise<T>,
  readBack: () => Promise<T>,
  silent: (sentence: string, tryingAgain: string) => void,
  left?: AbortSignal,
): Promise<T> {
  let sent = false;
  return untilAnswered(
    () => {
      if (sent) return readBack();
      sent = true;
      return send().catch(() => {
        throw new NoAnswerError('The change got no answer');
      });
    },
    (tryingAgain) =>
      silent(
        'The server did not answer. Checking what was stored…',
        tryingAgain,
      ),
    left,
  );
}

/**
 * Whether a stored thing has these values. A value left out is not sent, and
 * an empty text is stored as none.
 */
export const holds = <T extends object>(
  stored: T | null | undefined,
  values: { readonly [K in keyof T]?: T[K] | null },
): boolean =>
  !!stored &&
  Object.entries(values).every(
    ([key, value]) =>
      value === undefined ||
      JSON.stringify(value || null) ===
        JSON.stringify(stored[key as keyof T] || null),
  );
