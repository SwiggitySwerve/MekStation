// @spec openspec/changes/complete-multiplayer-game-surface/specs/multiplayer-game-surface/spec.md
import { cleanup } from '@testing-library/react';

/**
 * jsdom has no top layer: `HTMLDialogElement.showModal` and `close` are
 * missing, and nothing is laid out, so the native dialog's focus filter and
 * focus return find no rendered element. Call inside a `describe` whose
 * tests open a top-layer confirmation; the stubs only toggle `open` and
 * report one client rect, and every prototype is restored after each test.
 */
export function useNativeDialogStub(): void {
  const restore: Array<() => void> = [];

  function stub<T extends object>(proto: T, key: string, value: unknown) {
    const previous = Object.getOwnPropertyDescriptor(proto, key);
    Object.defineProperty(proto, key, { configurable: true, value });
    restore.push(() => {
      if (previous) Object.defineProperty(proto, key, previous);
      else Reflect.deleteProperty(proto, key);
    });
  }

  beforeEach(() => {
    stub(
      HTMLDialogElement.prototype,
      'showModal',
      function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    );
    stub(
      HTMLDialogElement.prototype,
      'close',
      function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    );
    stub(Element.prototype, 'getClientRects', () => [{}]);
  });

  afterEach(() => {
    // Unmount while the stubs still exist: closing calls `close()`.
    cleanup();
    while (restore.length) restore.pop()?.();
  });
}
