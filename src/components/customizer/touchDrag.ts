/**
 * Dragging with a finger. Browsers send drag events for a mouse; many send
 * none for touch. Holding a `draggable` element and then moving sends the same
 * events from here, so every row keeps its one set of drag and drop rules.
 */

/** Held this long without moving, a finger picks the element up. */
const HOLD_MS = 300;
/** A finger that moves further than this before that is scrolling. */
const STILL_PX = 8;

interface ITouchDrag {
  readonly source: HTMLElement;
  readonly startX: number;
  readonly startY: number;
  held: boolean;
  /** Set once the element is on the move. */
  moving?: {
    readonly data: DataTransfer;
    readonly ghost: HTMLElement;
    over: Element | null;
  };
}

/** Returns false when a handler cancelled the event. */
function send(
  type: string,
  target: Element,
  touch: Touch,
  dataTransfer: DataTransfer,
): boolean {
  return target.dispatchEvent(
    new DragEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: touch.clientX,
      clientY: touch.clientY,
      dataTransfer,
    }),
  );
}

function createGhost(source: HTMLElement): HTMLElement {
  const ghost = source.cloneNode(true) as HTMLElement;
  const { width, height } = source.getBoundingClientRect();
  ghost.setAttribute('aria-hidden', 'true');
  ghost.dataset.testid = 'touch-drag-ghost';
  Object.assign(ghost.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    margin: '0',
    width: `${width}px`,
    height: `${height}px`,
    opacity: '0.85',
    pointerEvents: 'none',
    transition: 'none',
    zIndex: '100',
  });
  return ghost;
}

/** Starts listening on the page. Returns the function that stops it. */
export function listenForTouchDrag(): () => void {
  let drag: ITouchDrag | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    clearTimeout(timer);
    drag?.moving?.ghost.remove();
    drag = undefined;
  };

  const cancel = (touch: Touch | undefined) => {
    const current = drag;
    stop();
    if (!current?.moving || !touch) return;
    const { over, data } = current.moving;
    if (over) send('dragleave', over, touch, data);
    send('dragend', current.source, touch, data);
  };

  const onStart = (event: TouchEvent) => {
    if (drag) return cancel(event.changedTouches[0]);
    if (event.touches.length !== 1 || !(event.target instanceof Element))
      return;
    const source = event.target.closest<HTMLElement>('[draggable="true"]');
    if (!source) return;
    const { clientX, clientY } = event.touches[0];
    const started: ITouchDrag = {
      source,
      startX: clientX,
      startY: clientY,
      held: false,
    };
    drag = started;
    timer = setTimeout(() => {
      started.held = true;
    }, HOLD_MS);
  };

  const onMove = (event: TouchEvent) => {
    if (!drag) return;
    const touch = event.touches[0];
    const far =
      Math.hypot(touch.clientX - drag.startX, touch.clientY - drag.startY) >
      STILL_PX;
    if (!drag.held) {
      if (far) stop();
      return;
    }
    // Held: the page must not scroll under the finger.
    event.preventDefault();
    if (!drag.moving) {
      if (!far) return;
      const data = new DataTransfer();
      if (!send('dragstart', drag.source, touch, data)) return stop();
      drag.moving = { data, ghost: createGhost(drag.source), over: null };
      document.body.append(drag.moving.ghost);
    }
    const { moving } = drag;
    // Above the finger, which would hide it.
    moving.ghost.style.transform = `translate(${touch.clientX}px, ${touch.clientY}px) translate(-50%, -120%)`;
    const over = document.elementFromPoint(touch.clientX, touch.clientY);
    if (over !== moving.over) {
      if (moving.over) send('dragleave', moving.over, touch, moving.data);
      moving.over = over;
    }
    if (over) send('dragover', over, touch, moving.data);
  };

  const onEnd = (event: TouchEvent) => {
    const current = drag;
    stop();
    if (!current?.moving) return;
    // The drop is the whole gesture; no click follows it.
    event.preventDefault();
    const touch = event.changedTouches[0];
    const { over, data } = current.moving;
    if (over) send('drop', over, touch, data);
    send('dragend', current.source, touch, data);
  };

  const onCancel = (event: TouchEvent) => cancel(event.changedTouches[0]);

  // A browser with its own touch drag takes over from here.
  const onNativeDrag = (event: DragEvent) => {
    if (event.isTrusted) stop();
  };

  const events = new AbortController();
  const { signal } = events;
  document.addEventListener('touchstart', onStart, { passive: true, signal });
  document.addEventListener('touchmove', onMove, { passive: false, signal });
  document.addEventListener('touchend', onEnd, { passive: false, signal });
  document.addEventListener('touchcancel', onCancel, { signal });
  document.addEventListener('dragstart', onNativeDrag, {
    capture: true,
    signal,
  });
  return () => {
    stop();
    events.abort();
  };
}
