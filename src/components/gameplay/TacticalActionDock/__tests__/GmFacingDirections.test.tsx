import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { Facing } from '@/types/gameplay';

import { FACING_LABELS, FACING_ORDER } from '../../FacingPicker.model';
import { TabletopProjectionContext } from '../../HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  tabletopHeadingDegrees,
} from '../../HexMapDisplay/tabletopProjection';
import { GmValueEntry } from '../TacticalActionDock.gmValueEntry';

function expectHeading(button: HTMLElement, facing: Facing, step: 3 | 1) {
  const arrow = button.querySelector<SVGSVGElement>(
    '[data-icon-name="arrow-up"]',
  );
  const angle = arrow?.style.transform.match(/^rotate\(([-.\d]+)deg\)$/);
  expect(Number(angle?.[1])).toBeCloseTo(
    tabletopHeadingDegrees(facing, step),
    8,
  );
}

it('turns the GM facing arrows with the tabletop while preserving world choices and correction', () => {
  const session = createDemoSession();
  const unit = Object.values(session.currentState.units)[0];
  const onChange = jest.fn();
  const entry = (step: 3 | 1) => (
    <TabletopProjectionContext.Provider
      value={createTabletopProjection([unit.position], new Map(), step)}
    >
      <GmValueEntry
        request={{
          commandId: 'gm.set-position-facing',
          ctx: { selectedUnitId: unit.id, activeUnitId: null },
        }}
        session={session}
        onChange={onChange}
      />
    </TabletopProjectionContext.Provider>
  );
  const { rerender } = render(entry(3));
  const trigger = screen.getByRole('button', { name: 'Facing' });
  expectHeading(trigger, unit.facing, 3);
  fireEvent.click(trigger);
  const choices = () =>
    within(screen.getByRole('group', { name: 'Facing choices' }));
  for (const step of [3, 1] as const) {
    if (step === 1) rerender(entry(step));
    expect(trigger).toHaveAttribute('title', FACING_LABELS[unit.facing]);
    expectHeading(trigger, unit.facing, step);
    const list = choices();
    expect(list.getAllByRole('button')).toHaveLength(6);
    for (const facing of FACING_ORDER) {
      const option = list.getByRole('button', { name: FACING_LABELS[facing] });
      expect(option).toHaveAttribute('value', String(facing));
      expect(option).toHaveAttribute(
        'aria-pressed',
        String(facing === unit.facing),
      );
      expectHeading(option, facing, step);
    }
  }
  expect(onChange).not.toHaveBeenCalled();
  const facing =
    unit.facing === Facing.Northeast ? Facing.Southwest : Facing.Northeast;
  fireEvent.click(
    choices().getByRole('button', { name: FACING_LABELS[facing] }),
  );
  expectHeading(trigger, facing, 1);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveAttribute('title', FACING_LABELS[facing]);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({
    family: 'reposition-facing',
    unitId: unit.id,
    position: unit.position,
    facing,
    secondaryFacing: facing,
  });
});
