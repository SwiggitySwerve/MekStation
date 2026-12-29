import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import React from 'react';

import {
  QUAD_SILHOUETTE,
  TRIPOD_SILHOUETTE,
} from '@/components/customizer/armor/shared/MechSilhouette';
import { COMPACT_BIPED_SILHOUETTE } from '@/components/customizer/armor/shared/MechSilhouette.compact';
import { MechLocation } from '@/types/construction';

import type { IRecordSheetLocationRow } from '../recordSheetLiveFacts';

import { ArmorSilhouette } from '../ArmorSilhouette';
import { getStatusColor } from '../recordSheet.helpers';
import { SHEET_TONE } from '../RecordSheetPanels.styles';

const row = (
  location: string,
  values: Partial<IRecordSheetLocationRow> = {},
): IRecordSheetLocationRow => ({
  location,
  label: location,
  armor: 20,
  maxArmor: 20,
  structure: 10,
  maxStructure: 10,
  destroyed: false,
  ...values,
});

function part(root: Element, location: string) {
  return root.querySelector(`[data-armor-part="${location}"]`)!;
}

it('keeps eight sections in body order even when damage reorders the matrix', () => {
  const rows = [
    row('right_leg', { armor: 7 }),
    row('left_arm', { destroyed: true, armor: 0, structure: 0 }),
    row('right_arm'),
    row('head'),
    row('left_leg'),
    row('center_torso'),
    row('left_torso'),
    row('right_torso'),
  ];
  const { container } = render(<ArmorSilhouette rows={rows} />);
  const svg = container.querySelector('svg[data-armor-silhouette]')!;
  expect(svg).toHaveAttribute('aria-hidden', 'true');
  expect(svg).toHaveAttribute('pointer-events', 'none');
  expect(svg.querySelectorAll('[data-armor-part]')).toHaveLength(8);
  const lost = part(svg, 'left_arm');
  expect(lost.children).toHaveLength(1);
  expect(lost.firstElementChild).toHaveAttribute('fill', 'none');
  expect(lost.firstElementChild).toHaveAttribute(
    'stroke',
    'var(--tactical-danger)',
  );
  expect(lost.firstElementChild).toHaveAttribute(
    'd',
    COMPACT_BIPED_SILHOUETTE.locations[MechLocation.LEFT_ARM]!.path,
  );
  expect(lost.querySelector('[stroke-dasharray]')).toBeNull();
  expect(part(svg, 'right_arm').querySelector('[stroke-dasharray]')).toBeNull();
  expect(part(svg, 'right_leg').firstElementChild).toHaveClass(
    getStatusColor(7, 20),
  );
  expect(part(svg, 'left_leg').firstElementChild).toHaveClass(SHEET_TONE.text);
});

it('projects a quad’s arm and leg slots onto its front and rear legs', () => {
  const { container } = render(
    <ArmorSilhouette
      isQuad
      rows={[
        row('right_leg'),
        row('left_arm', { destroyed: true, armor: 0, structure: 0 }),
        row('right_arm'),
        row('left_leg'),
      ]}
    />,
  );
  for (const [slot, location] of [
    ['left_arm', MechLocation.FRONT_LEFT_LEG],
    ['right_arm', MechLocation.FRONT_RIGHT_LEG],
    ['left_leg', MechLocation.REAR_LEFT_LEG],
    ['right_leg', MechLocation.REAR_RIGHT_LEG],
  ] as const) {
    expect(part(container, slot).firstElementChild).toHaveAttribute(
      'd',
      QUAD_SILHOUETTE.locations[location]!.path,
    );
  }
  expect(part(container, 'left_arm').firstElementChild).toHaveAttribute(
    'fill',
    'none',
  );
});

it('uses the shared tripod outline and its separate center leg', () => {
  const rows = [row('center_leg', { armor: 1 }), row('right_leg')];
  const { container, rerender } = render(<ArmorSilhouette rows={rows} />);
  expect(part(container, 'center_leg')).toBeNull();
  rerender(<ArmorSilhouette rows={rows} isTripod />);
  const leg = part(container, 'center_leg').firstElementChild;
  expect(leg).toHaveAttribute(
    'd',
    TRIPOD_SILHOUETTE.locations[MechLocation.CENTER_LEG]!.path,
  );
  expect(leg).toHaveClass(SHEET_TONE.coral);
  expect(part(container, 'right_leg').firstElementChild).toHaveClass(
    SHEET_TONE.text,
  );
});

it('uses amber for light hits without drawing dots on the silhouette', () => {
  const { container } = render(
    <ArmorSilhouette
      rows={[
        row('left_arm', { armor: 19 }),
        row('right_arm'),
        row('center_torso', { rearArmor: 9, maxRearArmor: 10 }),
      ]}
    />,
  );
  const hit = part(container, 'left_arm');
  expect(hit.firstElementChild).toHaveClass(SHEET_TONE.amber);
  expect(hit.querySelector('circle')).toBeNull();
  expect(part(container, 'right_arm').querySelector('circle')).toBeNull();
  expect(part(container, 'center_torso').querySelector('circle')).toBeNull();
});

it('keeps rear damage independent of the front and thickens a breached rear', () => {
  const { container } = render(
    <ArmorSilhouette
      rows={[
        row('left_torso', { rearArmor: 9, maxRearArmor: 10 }),
        row('center_torso', { rearArmor: 0, maxRearArmor: 14 }),
        row('right_torso', { armor: 0, rearArmor: 10, maxRearArmor: 10 }),
      ]}
    />,
  );
  const left = part(container, 'left_torso');
  const center = part(container, 'center_torso');
  const right = part(container, 'right_torso');
  const scratch = left.querySelector('[stroke="currentColor"]')!;
  const breach = center.querySelector('[stroke="currentColor"]')!;
  expect(scratch).toHaveClass(SHEET_TONE.amber);
  expect(breach).toHaveClass(SHEET_TONE.coral);
  expect(Number(breach.getAttribute('stroke-width'))).toBeGreaterThan(
    Number(scratch.getAttribute('stroke-width')),
  );
  expect(center.firstElementChild).toHaveClass(SHEET_TONE.text);
  expect(right.firstElementChild).toHaveClass(SHEET_TONE.coral);
  expect(right.querySelector('[stroke="currentColor"]')).toBeNull();
});

it('leaves absent or zero-capacity readings unmarked', () => {
  const { container } = render(
    <ArmorSilhouette
      rows={[
        row('left_torso', { rearArmor: 0 }),
        row('center_torso', { maxRearArmor: 14, structure: undefined }),
        row('right_torso', {
          rearArmor: 0,
          maxRearArmor: 0,
          armor: 0,
          maxArmor: 0,
        }),
      ]}
    />,
  );
  expect(container.querySelector('[stroke="currentColor"]')).toBeNull();
  expect(container.querySelector('[fill^="url"]')).toBeNull();
  expect(part(container, 'right_torso').firstElementChild).toHaveClass(
    SHEET_TONE.text,
  );
});

it('hatches only damaged structure, using a pattern local to each sheet', () => {
  const rows = [row('head', { structure: 9 }), row('right_leg', { armor: 0 })];
  const { container } = render(
    <>
      <ArmorSilhouette rows={rows} />
      <ArmorSilhouette rows={rows} />
    </>,
  );
  const figures = container.querySelectorAll('svg');
  const patterns = [...figures].map((svg) => {
    const id = svg.querySelector('pattern')!.id;
    expect(part(svg, 'head').querySelector('[fill^="url"]')).toHaveAttribute(
      'fill',
      `url(#${id})`,
    );
    expect(part(svg, 'right_leg').querySelector('[fill^="url"]')).toBeNull();
    return id;
  });
  expect(patterns[0]).not.toBe(patterns[1]);
});
