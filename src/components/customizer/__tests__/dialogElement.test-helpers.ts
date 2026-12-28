/** JSDOM lifecycle fixture only; does not model UA top-layer or inertness. */
export function dialogElementStub() {
  const originals = (['showModal', 'close'] as const).map(
    (key) =>
      [
        key,
        Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, key),
      ] as const,
  );

  function install() {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    });
  }

  function restore() {
    for (const [key, descriptor] of originals) {
      if (descriptor)
        Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, key);
    }
  }

  return { install, restore };
}

/** Stubs the dialog methods for every test in the surrounding suite. */
export function stubDialogElement() {
  const stub = dialogElementStub();
  beforeAll(stub.install);
  afterAll(stub.restore);
}
