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

describe('sliding and pinching', () => {
  const touch = (type: string, id: number, clientX: number, clientY = 0) =>
    Object.assign(new MouseEvent(type, { clientX, clientY }), {
      pointerId: id,
      pointerType: 'touch',
    });

  function fingers() {
    const el = document.createElement('canvas');
    const on = {
      onDrag: jest.fn(),
      onRelease: jest.fn(),
      onPan: jest.fn(),
      onPinch: jest.fn(),
    };
    attachOrbitPointer(el, window, on);
    return { el, ...on };
  }

  it('slides the board with the right button and does not turn it', () => {
    const { el, onDrag, onPan, onRelease } = fingers();
    el.dispatchEvent(
      pointer('pointerdown', { clientX: 10, clientY: 10, button: 2 }),
    );
    window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 25 }));
    window.dispatchEvent(pointer('pointerup'));
    expect(onPan).toHaveBeenCalledWith(30, 15);
    expect(onDrag).not.toHaveBeenCalled();
    // Nothing turned, so no heading is to be settled.
    expect(onRelease).toHaveBeenCalledWith(false);
  });

  it('slides and zooms with two fingers, and turns with one', () => {
    const { el, onDrag, onPan, onPinch } = fingers();
    el.dispatchEvent(touch('pointerdown', 1, 100));
    el.dispatchEvent(touch('pointerdown', 2, 200));
    window.dispatchEvent(touch('pointermove', 2, 300));
    expect(onPinch).toHaveBeenCalledWith(2);
    expect(onPan).toHaveBeenCalledWith(50, 0);
    expect(onDrag).not.toHaveBeenCalled();
    window.dispatchEvent(touch('pointerup', 2, 300));
    // The finger that stays must not jerk the board round.
    window.dispatchEvent(touch('pointermove', 1, 140));
    expect(onDrag).not.toHaveBeenCalled();
    window.dispatchEvent(touch('pointerup', 1, 140));
    el.dispatchEvent(touch('pointerdown', 1, 100));
    window.dispatchEvent(touch('pointermove', 1, 140));
    expect(onDrag).toHaveBeenCalledWith(40, 0);
  });
});
