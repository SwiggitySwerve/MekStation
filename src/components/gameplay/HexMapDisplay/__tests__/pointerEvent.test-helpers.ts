// jsdom has no PointerEvent, so `pointerType` would never reach listeners.
class TestPointerEvent extends MouseEvent {
  readonly pointerType: string;
  readonly isPrimary: boolean;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? '';
    this.isPrimary = init.isPrimary ?? false;
  }
}

/** Installs the stand-in for the whole suite and restores jsdom afterwards. */
export function installTestPointerEvent(): void {
  const originalPointerEvent = window.PointerEvent;
  beforeAll(() => {
    window.PointerEvent = TestPointerEvent as unknown as typeof PointerEvent;
  });
  afterAll(() => {
    window.PointerEvent = originalPointerEvent;
  });
}
