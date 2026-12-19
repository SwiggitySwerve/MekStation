import { render, screen, waitFor } from '@testing-library/react';
/**
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 */
import React from 'react';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureLoadout } from '../loadout/types';

import { withMiniatureCanvas } from '../../tabletop/miniatureRendering/miniatureImage.test-helpers';
import { workshopItems } from '../catalog';
import { EditedMiniature } from '../EditedMiniature';
import { Sculpt } from '../Sculpt';

const index = getNodeCanonicalUnitService().getIndexSync({
  family: 'battlemechs',
  strict: true,
});
const getIndex = jest.fn(async (_?: unknown) => index);
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex }),
}));

const ref = index.find((u) => u.id === 'marauder-mad-3r')!;
const [item] = workshopItems([{ ...ref, variants: [ref.variant] }]);
const one = {
  instanceId: 'id:/1',
  equipmentId: 'ac-5',
  location: L.RIGHT_TORSO,
  name: 'AC/5',
};
const two = {
  instanceId: 'id:/10',
  equipmentId: 'medium-laser',
  location: L.LEFT_ARM,
  name: 'Medium Laser',
};
const three = {
  instanceId: 'inside',
  equipmentId: 'single-heat-sink',
  location: L.LEFT_ARM,
  name: 'Heat Sink',
};
const loadout: IMiniatureLoadout = {
  equipment: [one, two, three],
  detail: 4,
  selectedInstanceId: one.instanceId,
};
const props = {
  chassis: 'Marauder',
  tonnage: 75,
  configuration: C.BIPED,
  angle: 143,
  loadout,
};
const candidate = () => document.querySelector('svg[data-sculpt="candidate"]')!;
beforeEach(() => getIndex.mockClear());
it('projects the current model unchanged and only highlights the exact fitted instance', () => {
  const { rerender } = render(<Sculpt item={item} current />);
  const plain = document.querySelector('svg')!.innerHTML;
  rerender(<Sculpt item={item} current loadout={loadout} />);
  expect(document.querySelector('svg')!.innerHTML).toBe(plain);
  rerender(<Sculpt item={item} loadout={loadout} />);
  const selected = () =>
    [...candidate().querySelectorAll('[data-highlighted]')].map((n) =>
      n.getAttribute('data-instance-id'),
    );
  expect(new Set(selected())).toEqual(new Set([one.instanceId]));
  expect(candidate().querySelector('[data-family="autocannon"]')).toBeTruthy();
  expect(candidate().querySelector('[data-family="heat-sink"]')).toBeNull();
  const detailed = Number(candidate().getAttribute('data-parts'));
  rerender(<Sculpt item={item} loadout={{ ...loadout, detail: 1 }} />);
  expect(Number(candidate().getAttribute('data-parts'))).toBeLessThan(detailed);
  rerender(
    <Sculpt
      item={item}
      loadout={{
        ...loadout,
        showInternals: true,
        selectedInstanceId: three.instanceId,
      }}
    />,
  );
  expect(candidate().querySelector('[data-family="heat-sink"]')).toBeTruthy();
  expect(new Set(selected())).toEqual(new Set([three.instanceId]));
});
it('uses the same projected solids in the editor, including unsaved movement, re-facing and removal', async () => {
  const { rerender } = render(
    <Sculpt item={item} angle={props.angle} loadout={loadout} />,
  );
  const expected = candidate().innerHTML;
  rerender(<EditedMiniature {...props} />);
  await waitFor(() =>
    expect(candidate()).toHaveAttribute('data-model-id', item.id),
  );
  expect(candidate().innerHTML).toEqual(expected);
  expect(getIndex).toHaveBeenCalledWith({
    family: 'battlemechs',
    strict: true,
  });
  const prior = candidate()
    .querySelector('[data-highlighted]')!
    .getAttribute('d');
  rerender(
    <EditedMiniature
      {...props}
      loadout={{
        ...loadout,
        equipment: [{ ...one, location: L.LEFT_TORSO, isRearMounted: true }],
      }}
    />,
  );
  const changed = candidate().querySelector('[data-highlighted]')!;
  expect(changed.getAttribute('d')).not.toBe(prior);
  expect(changed).toHaveAttribute('data-location', 'Left Torso');
  expect(changed).toHaveAttribute('data-rear', 'true');
  rerender(
    <EditedMiniature {...props} loadout={{ ...loadout, equipment: [] }} />,
  );
  expect(candidate().querySelector('[data-instance-id]')).toBeNull();
  expect(getIndex).toHaveBeenCalledTimes(1);
});
it('requires matching chassis, mass and configuration and follows changes without remounting', async () => {
  const { rerender } = render(<EditedMiniature {...props} />);
  await waitFor(() =>
    expect(candidate()).toHaveAttribute('data-model-id', item.id),
  );
  for (const change of [
    { tonnage: 40 },
    { chassis: 'Marauder draft' },
    { configuration: C.QUAD },
  ]) {
    rerender(<EditedMiniature {...props} {...change} />);
    expect(screen.getByText(/Custom frame/)).toBeInTheDocument();
    expect(candidate().getAttribute('data-model-id')).not.toBe(item.id);
    expect(candidate().querySelector('[data-highlighted]')).toBeTruthy();
  }
  rerender(<EditedMiniature {...props} chassis="Atlas" tonnage={100} />);
  expect(candidate()).toHaveAttribute('data-model-id', 'atlas-as7-d');
  expect(screen.queryByText(/Custom frame/)).toBeNull();
});
it('keeps a labelled configuration-specific preview available when the index fails', async () => {
  getIndex.mockRejectedValueOnce(new Error('offline'));
  const { rerender } = render(<EditedMiniature {...props} />);
  expect(await screen.findByText(/Catalog unavailable/i)).toBeInTheDocument();
  const frames = new Set<string>();
  for (const configuration of Object.values(C)) {
    rerender(<EditedMiniature {...props} configuration={configuration} />);
    frames.add(candidate().querySelector('path')!.getAttribute('d')!);
  }
  expect(frames.size).toBe(Object.values(C).length);
});

/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
it('paints the shared model, keeps the exact selection and shows internals outside the paint pass', () => {
  withMiniatureCanvas((frames) => {
    const { rerender } = render(
      <Sculpt item={item} angle={143} loadout={loadout} />,
    );
    const image = () =>
      candidate().querySelector('[data-miniature-render="smooth"]');
    expect(image()).toHaveAttribute('pointer-events', 'none');
    expect(frames).toHaveLength(1);
    expect(candidate().querySelector('[data-highlighted]')).toHaveAttribute(
      'data-instance-id',
      one.instanceId,
    );
    const outline = candidate().querySelector('path')!.getAttribute('d');
    rerender(
      <Sculpt
        item={item}
        angle={143}
        loadout={{ ...loadout, selectedInstanceId: two.instanceId }}
      />,
    );
    expect(frames).toHaveLength(1);
    expect(candidate().querySelector('[data-highlighted]')).toHaveAttribute(
      'data-instance-id',
      two.instanceId,
    );
    rerender(
      <Sculpt
        item={item}
        angle={143}
        loadout={{
          ...loadout,
          showInternals: true,
          selectedInstanceId: three.instanceId,
        }}
      />,
    );
    expect(candidate().querySelector('[data-highlighted]')).toHaveAttribute(
      'data-family',
      'heat-sink',
    );
    expect(image()).toBeTruthy();
    expect(
      Buffer.compare(Buffer.from(frames.at(-1)!), Buffer.from(frames[0])),
    ).toBe(0);
    rerender(<Sculpt item={item} angle={143} loadout={loadout} silhouette />);
    expect(image()).toBeNull();
    expect(candidate().querySelector('path')).toHaveAttribute('d', outline);
    rerender(
      <Sculpt
        item={item}
        angle={143}
        loadout={{ ...loadout, equipment: [] }}
      />,
    );
    expect(image()).toBeTruthy();
    expect(candidate().querySelector('[data-instance-id]')).toBeNull();
    expect(candidate().querySelector('path')!.getAttribute('d')).not.toBe(
      outline,
    );
    expect(
      Buffer.compare(Buffer.from(frames.at(-1)!), Buffer.from(frames[0])),
    ).not.toBe(0);
    rerender(<Sculpt item={item} current />);
    expect(document.querySelector('[data-miniature-render]')).toBeNull();
  });
});
