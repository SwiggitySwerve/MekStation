/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IWeaponStatus } from '@/types/gameplay';

import type { ICompactShooting } from '../../compactBattle/useBattleShots';
import type { IWeaponPaletteRow } from '../composer.types';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { CompactShotStats } from '../CompactShotStats';
import { WeaponWheel } from '../WeaponWheel';

const IDS = ['ppc', 'laser', 'srm', 'ac', 'lrm', 'mg'];
const rows = IDS.map(
  (weaponId) =>
    ({
      weaponId,
      weaponName: weaponId.toUpperCase(),
      location: 'left_arm',
    }) as IWeaponPaletteRow,
);
const weapons = IDS.map((id) => ({ id }) as IWeaponStatus);

function setup(desktop = true) {
  const onAim = jest.fn();
  const onQuick = jest.fn();
  const onPreview = jest.fn();
  render(
    <BattleSurface.Provider value={{ desktop } as IBattleSurface}>
      <WeaponWheel
        rows={rows}
        selected={rows[0]}
        weapons={weapons}
        target={null}
        staleTarget={false}
        names={new Map()}
        waiting={[]}
        quad={false}
        onQuick={onQuick}
        onAim={onAim}
        onPreview={onPreview}
      />
    </BattleSurface.Provider>,
  );
  return { onAim, onQuick, onPreview };
}
const palette = () => screen.getByTestId('attack-weapon-palette');
const grip = () => screen.getByTestId('weapon-wheel-grip');
const mount = (id: string) => screen.getByTestId('weapon-toggle-' + id);
const currentId = () =>
  palette().querySelector('button[data-current]')!.getAttribute('data-testid');

function mouse(
  target: Element,
  type: string,
  init: { x?: number; y?: number; buttons?: number; pointerType?: string } = {},
) {
  return fireEvent(
    target,
    Object.assign(
      new MouseEvent(type, {
        bubbles: true,
        button: 0,
        buttons: init.buttons ?? 0,
        clientX: init.x ?? 275,
        clientY: init.y ?? 200,
      }),
      {
        pointerId: 1,
        isPrimary: true,
        pointerType: init.pointerType ?? 'mouse',
      },
    ),
  );
}
function scroll(target: Element, deltaY: number, init: WheelEventInit = {}) {
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaY,
    ...init,
  });
  fireEvent(target, event);
  return event;
}

it('marks the shared wheel with the live surface flag and keeps every phone test id', () => {
  setup();
  expect(palette()).toHaveAttribute('data-desktop', 'true');
  expect(palette()).toHaveAttribute('data-map-fit-inset');
  expect(grip()).toHaveAttribute('title', expect.stringMatching(/Scroll/));
  expect(mount('ppc')).toHaveAttribute('data-current', 'true');
  expect(screen.getByTestId('weapon-palette-row-ppc')).toBeInTheDocument();
  expect(screen.getByTestId('weapon-location-ppc')).toBeInTheDocument();
});

it('leaves the phone wheel unmarked and worded for touch', () => {
  setup(false);
  expect(palette()).not.toHaveAttribute('data-desktop');
  expect(grip()).toHaveAttribute('title', expect.stringMatching(/^Tap/));
});

it('turns one mount per mouse notch without aiming, then aims only the clicked mount', () => {
  const { onAim, onQuick } = setup();
  const down = scroll(grip(), 100);
  expect(down.defaultPrevented).toBe(true);
  expect(palette()).toHaveAttribute('data-expanded', 'true');
  expect(currentId()).toBe('weapon-toggle-laser');
  scroll(mount('laser'), 100);
  expect(currentId()).toBe('weapon-toggle-srm');
  scroll(mount('srm'), -100);
  expect(currentId()).toBe('weapon-toggle-laser');
  expect(onAim).not.toHaveBeenCalled();
  fireEvent.click(mount('laser'));
  expect(onAim).toHaveBeenCalledWith('laser');
  expect(onQuick).not.toHaveBeenCalled();
  expect(palette()).toHaveAttribute('data-expanded', 'false');
});

it('gathers small trackpad deltas into one step and leaves a zoom gesture to the browser', () => {
  setup();
  scroll(grip(), 20);
  scroll(grip(), 20);
  expect(palette()).toHaveAttribute('data-expanded', 'false');
  scroll(grip(), 20);
  expect(currentId()).toBe('weapon-toggle-laser');
  const zoom = scroll(grip(), 100, { ctrlKey: true });
  expect(zoom.defaultPrevented).toBe(false);
  expect(currentId()).toBe('weapon-toggle-laser');
});

it('captures a short mouse press on the pressed button so its click still lands there', () => {
  const { onQuick } = setup();
  const rail = jest.fn();
  const button = jest.fn();
  palette().setPointerCapture = rail;
  mount('ppc').setPointerCapture = button;
  mouse(mount('ppc'), 'pointerdown', { buttons: 1 });
  mouse(mount('ppc'), 'pointermove', { buttons: 1, y: 202 });
  mouse(mount('ppc'), 'pointerup');
  fireEvent.click(mount('ppc'), { detail: 1 });
  expect(button).toHaveBeenCalledWith(1);
  expect(rail).not.toHaveBeenCalled();
  expect(onQuick).toHaveBeenCalledWith('ppc');
  expect(palette()).toHaveAttribute('data-expanded', 'false');
});

it('survives a press the browser refuses to capture', () => {
  setup();
  grip().setPointerCapture = () => {
    throw new DOMException('gone', 'NotFoundError');
  };
  mouse(grip(), 'pointerdown', { buttons: 1 });
  mouse(grip(), 'pointerup');
  fireEvent.click(grip(), { detail: 1 });
  expect(palette()).toHaveAttribute('data-expanded', 'true');
});

it('never rolls the wheel under a mouse that lost its release', () => {
  const { onAim } = setup();
  mouse(grip(), 'pointerdown', { buttons: 1 });
  // The release went elsewhere. A plain hover follows with no button held.
  mouse(grip(), 'pointermove', { y: 120 });
  expect(palette()).toHaveAttribute('data-expanded', 'false');
  mouse(grip(), 'pointermove', { y: 60 });
  expect(palette()).toHaveAttribute('data-expanded', 'false');
  // The same mouse can start a real drag straight away.
  mouse(grip(), 'pointerdown', { buttons: 1, y: 200 });
  mouse(grip(), 'pointermove', { buttons: 1, y: 164 });
  expect(palette()).toHaveAttribute('data-expanded', 'true');
  expect(currentId()).toBe('weapon-toggle-laser');
  mouse(grip(), 'pointerup', { y: 164 });
  expect(onAim).toHaveBeenCalledWith('laser');
});

it('previews the mount under a resting mouse and ignores a touch that passes over it', () => {
  const { onPreview, onAim } = setup();
  fireEvent.click(grip());
  expect(currentId()).toBe('weapon-toggle-ppc');
  mouse(mount('laser'), 'pointerover', { pointerType: 'touch' });
  expect(currentId()).toBe('weapon-toggle-ppc');
  mouse(mount('laser'), 'pointerover');
  expect(currentId()).toBe('weapon-toggle-laser');
  expect(onPreview).toHaveBeenLastCalledWith('laser');
  // The arc itself does not turn under the cursor.
  expect(screen.getByTestId('weapon-palette-row-laser')).toHaveAttribute(
    'data-wheel-offset',
    '1',
  );
  fireEvent.keyDown(grip(), { key: 'ArrowDown' });
  expect(currentId()).toBe('weapon-toggle-laser');
  expect(screen.getByTestId('weapon-palette-row-laser')).toHaveAttribute(
    'data-wheel-offset',
    '0',
  );
  mouse(mount('srm'), 'pointerover');
  expect(currentId()).toBe('weapon-toggle-srm');
  fireEvent.pointerLeave(
    palette(),
    Object.assign({}, { pointerType: 'mouse' }),
  );
  expect(onAim).not.toHaveBeenCalled();
});

it('picks with Space once and does not let the released key reopen the wheel', () => {
  const { onAim } = setup();
  grip().focus();
  expect(grip().getAttribute('aria-keyshortcuts')?.split(' ')).toEqual(
    expect.arrayContaining([
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'Enter',
      'Space',
      'Escape',
    ]),
  );
  fireEvent.keyDown(grip(), { key: 'ArrowDown' });
  expect(fireEvent.keyDown(grip(), { key: ' ' })).toBe(false);
  expect(onAim).toHaveBeenCalledWith('laser');
  expect(fireEvent.keyUp(grip(), { key: ' ' })).toBe(false);
  expect(palette()).toHaveAttribute('data-expanded', 'false');
  expect(grip()).toHaveFocus();
  // An ordinary Space on the closed grip keeps its native click.
  expect(fireEvent.keyUp(grip(), { key: ' ' })).toBe(true);
});

it('scrolls through the ranked targets from the target name on desktop', () => {
  const selectTarget = jest.fn();
  const shooting = {
    selectTarget,
    choices: new Map([
      ['a', { combat: { distance: 6 }, option: { toHitNumber: 9 } }],
      ['b', { combat: { distance: 7 }, option: { toHitNumber: 6 } }],
      ['c', { combat: { distance: 3 }, option: { toHitNumber: 6 } }],
    ]),
  } as unknown as ICompactShooting;
  render(
    <BattleSurface.Provider value={{ desktop: true } as IBattleSurface}>
      <CompactShotStats
        targetId="c"
        shooting={shooting}
        names={new Map([['c', 'Catapult']])}
        rows={[]}
        staged={0}
        quad={false}
      />
    </BattleSurface.Provider>,
  );
  const pill = screen.getByTestId('attack-focused-target');
  expect(screen.getByTestId('compact-shot-stats')).toHaveAttribute(
    'data-desktop',
    'true',
  );
  expect(pill).toHaveAttribute('title', expect.stringMatching(/^Click/));
  expect(scroll(pill, 100).defaultPrevented).toBe(true);
  expect(selectTarget).toHaveBeenLastCalledWith('b');
  scroll(pill, -100);
  expect(selectTarget).toHaveBeenLastCalledWith('a');
  expect(selectTarget).toHaveBeenCalledTimes(2);
});
