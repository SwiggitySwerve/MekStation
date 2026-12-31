import type { IActionError } from './actionRecorder';

import { addressKind, errorKind } from './actionNames';

interface IRequestObserver {
  readonly begin: () => () => void;
  readonly fail: (error: IActionError) => void;
}

/**
 * Fetch resolves at the headers. The app can then read the body, leave it
 * unread, or cancel halfway through. Observe only the reads it actually makes.
 * Never read ahead, clone a stream or replace the caller's promises.
 */
export function observeRequests(
  ownerOf: (download: boolean) => IRequestObserver,
): void {
  const request = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const what = addressKind(input);
    const owner = ownerOf(what.startsWith('/miniature'));
    function watch<T>(pending: Promise<T>, ready?: (value: T) => void) {
      const end = owner.begin();
      pending.then(
        (value) => {
          end();
          ready?.(value);
        },
        (error: unknown) => {
          end();
          owner.fail({
            kind: errorKind(error) === 'AbortError' ? 'broken off' : 'request',
            what,
          });
        },
      );
      return pending;
    }

    return watch(request(input, init), (response) => {
      if (response.status >= 400) {
        owner.fail({ kind: 'request', what: `${response.status} ${what}` });
        return;
      }
      observeBody(response, watch);
    });
  };
}

/** Only this response belongs to this action. Leave the prototype alone. */
function observeBody(
  response: Response,
  watch: (read: Promise<unknown>) => void,
) {
  for (const method of [
    'arrayBuffer',
    'blob',
    'bytes',
    'formData',
    'json',
    'text',
  ] as const) {
    const read: () => Promise<unknown> = response[method];
    if (typeof read !== 'function') continue;
    Reflect.defineProperty(response, method, {
      configurable: true,
      writable: true,
      value(this: Response) {
        const pending = read.call(this);
        if (this === response) watch(pending);
        return pending;
      },
    });
  }
}
