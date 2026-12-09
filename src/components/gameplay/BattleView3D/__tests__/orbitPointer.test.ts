import { attachOrbitPointer } from '../BattleView3D.orbitPointer';

function pointer(
  type: string,
  init: { clientX?: number; clientY?: number; button?: number } = {},
): Event {
  // jsdom has no PointerEvent; the handlers only read MouseEvent fields.
  return new MouseEvent(type, { bubbles: true, ...init });
}

function setup() {
  const el = document.createElement('canvas');
  document.body.appendChild(el);
  const onDrag = jest.fn();
  const onRelease = jest.fn();
  const detach = attachOrbitPointer(el, window, { onDrag, onRelease });
  const drag = (): void => {
    el.dispatchEvent(pointer('pointerdown', { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer('pointermove', { clientX: 30, clientY: 14 }));
  };
  return { el, onDrag, onRelease, drag, detach };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('attachOrbitPointer', () => {
  it('reports drag deltas past the threshold and a dragged release on pointerup', () => {
    const { onDrag, onRelease, drag } = setup();
    drag();
    expect(onDrag).toHaveBeenCalledWith(20, 4);
    window.dispatchEvent(pointer('pointerup'));
    expect(onRelease).toHaveBeenCalledWith(true);
  });

  it('ignores moves under the threshold, so a click is not a drag', () => {
    const { el, onDrag, onRelease } = setup();
    el.dispatchEvent(pointer('pointerdown', { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer('pointermove', { clientX: 11, clientY: 11 }));
    window.dispatchEvent(pointer('pointerup'));
    expect(onDrag).not.toHaveBeenCalled();
    expect(onRelease).toHaveBeenCalledWith(false);
  });

  it.each(['pointercancel', 'lostpointercapture'])(
    'ends the drag on %s like pointerup, so the camera stops orbiting',
    (type) => {
      const { el, onDrag, onRelease, drag } = setup();
      drag();
      (type === 'pointercancel' ? window : el).dispatchEvent(pointer(type));
      expect(onRelease).toHaveBeenCalledWith(true);
      onDrag.mockClear();
      window.dispatchEvent(
        pointer('pointermove', { clientX: 80, clientY: 40 }),
      );
      expect(onDrag).not.toHaveBeenCalled();
    },
  );

  it('ignores middle-button presses and removes every listener on detach', () => {
    const { el, onDrag, onRelease, detach } = setup();
    el.dispatchEvent(
      pointer('pointerdown', { clientX: 10, clientY: 10, button: 1 }),
    );
    window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 10 }));
    expect(onDrag).not.toHaveBeenCalled();
    detach();
    el.dispatchEvent(pointer('pointerdown', { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 10 }));
    window.dispatchEvent(pointer('pointercancel'));
    expect(onDrag).not.toHaveBeenCalled();
    expect(onRelease).not.toHaveBeenCalled();
  });
});
