/**
 * Unit-vs-Point denominator and live construction-mass tests for ProtoMechStatusBar (F5).
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `loaders/BLKProtoMekFile.java:74-77` (single-unit tonnage; no point-count tag)
 *   - `verifier/TestProtoMek.java:135-177` (`calculateWeight()` single-unit kg-rounded mass)
 *   - `verifier/TestEntity.java:1011-1033,2069-2074` (`calculateWeightExact`, `usesKgStandard`)
 *   - `bays/ProtoMekBay.java:67,120-122,159-161` (bay transport is 50 t / 5-unit Point, distinct from unit mass)
 *   - `battleValue/ProtoMekBVCalculator.java:41-63` (single-unit BV)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ui/generalUnit/StatusBar.java:182-204` (live single-unit weight / max / remaining / overweight)
 *   - `ui/protoMek/PMStatusBar.java:46-73` (single-unit status bar)
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  createProtoMechStore,
  ProtoMechStoreContext,
} from '@/stores/useProtoMechStore';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';

import { ProtoMechStatusBar } from '../ProtoMechStatusBar';

type Store = ReturnType<typeof createProtoMechStore>;

function open(file: string): Store {
  return createProtoMechStore(
    mapProtoMechDefinitionToState(
      JSON.parse(
        fs
          .readFileSync(
            path.join(process.cwd(), 'public/data/units/protomechs', file),
            'utf8',
          )
          .replace(/^\uFEFF/, ''),
      ),
    ),
  );
}

function renderStatusBar(store: Store) {
  return render(
    <ProtoMechStoreContext.Provider value={store}>
      <ProtoMechStatusBar />
    </ProtoMechStoreContext.Provider>,
  );
}

function getStatusItemByLabel(label: string): HTMLElement {
  const heading = screen.getByText(label);
  const item = heading.parentElement;
  if (!item) throw new Error(`Missing StatusItem container for ${label}`);
  return item;
}

/** The words for "over weight" are in the checks panel, not on the strip. */
function openChecks(): HTMLElement {
  fireEvent.click(
    screen.getByRole('button', { name: /Review ProtoMech checks, \d+ error/ }),
  );
  return screen.getByRole('dialog');
}

describe('ProtoMechStatusBar Point BV vs single-unit denominators (F5)', () => {
  it('uses live pointSize (3) instead of hardcoded 5', () => {
    const store = open('Basilisk 2.json');
    store.getState().setPointSize(3);

    renderStatusBar(store);
    const singleBvItem = getStatusItemByLabel('BV');
    const pointBvItem = getStatusItemByLabel('Point BV');

    expect(within(singleBvItem).getByText('237')).toBeInTheDocument();
    expect(within(pointBvItem).getByText('711')).toBeInTheDocument();
    expect(within(pointBvItem).getByText('3-proto point')).toBeInTheDocument();
    expect(screen.queryByText('1185')).toBeNull();
    expect(screen.queryByText('5-proto aggregate')).toBeNull();
  });

  it('scales Point BV for pointSize 1 and 5 via calculateProtoPointBV', () => {
    const store = open('Basilisk 2.json');
    store.getState().setPointSize(1);
    const { unmount } = renderStatusBar(store);
    expect(
      within(getStatusItemByLabel('Point BV')).getByText('237'),
    ).toBeInTheDocument();
    expect(
      within(getStatusItemByLabel('Point BV')).getByText('1-proto point'),
    ).toBeInTheDocument();
    unmount();

    store.getState().setPointSize(5);
    renderStatusBar(store);
    expect(
      within(getStatusItemByLabel('Point BV')).getByText('1185'),
    ).toBeInTheDocument();
    expect(
      within(getStatusItemByLabel('Point BV')).getByText('5-proto point'),
    ).toBeInTheDocument();
  });

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['NaN', Number.NaN],
    ['zero', 0],
    ['negative', -2],
    ['fractional', 2.5],
    ['above Point max', 6],
  ])(
    'never fabricates a Point count when pointSize is %s',
    (_label, badPointSize) => {
      const store = open('Basilisk 2.json');
      store.setState({ pointSize: badPointSize as number });

      renderStatusBar(store);
      expect(
        within(getStatusItemByLabel('BV')).getByText('237'),
      ).toBeInTheDocument();
      const pointBvItem = getStatusItemByLabel('Point BV');
      const unavailableValue = within(pointBvItem).getByText('Unavailable');
      expect(unavailableValue).toBeInTheDocument();
      expect(unavailableValue).toHaveClass('text-warning');
      expect(
        within(pointBvItem).getByText('Point count unavailable'),
      ).toBeInTheDocument();
      expect(screen.queryByText('1185')).toBeNull();
    },
  );
});

describe('ProtoMechStatusBar live single-unit construction mass (F5)', () => {
  it('displays single-unit used and design mass in whole kg independently of pointSize', () => {
    const store = open('Basilisk ProtoMech (Quad) B.json');
    store.getState().setPointSize(3);

    renderStatusBar(store);
    const weightItem = getStatusItemByLabel('Weight');
    expect(within(weightItem).getByText('6,475')).toBeInTheDocument();
    expect(within(weightItem).getByText('/ 7,000 kg')).toBeInTheDocument();
    expect(weightItem.getAttribute('title')).toContain('6,475 kg');
    expect(weightItem.getAttribute('title')).toContain('7,000 kg');
    expect(screen.queryByText(/35\.0 t|21\.0 t|32\.38 t/)).toBeNull();
    expect(getStatusItemByLabel('Movement')).toHaveAttribute(
      'title',
      expect.stringMatching(/^QUAD: walk /),
    );
  });

  it('marks an exact-budget ProtoMech as fully used with success status', () => {
    const store = open('Centaur.json');
    renderStatusBar(store);

    const weightItem = getStatusItemByLabel('Weight');
    const valueEl = within(weightItem).getByText('5,000');
    expect(valueEl).toHaveClass('text-text-theme-primary');
    expect(within(weightItem).getByText('/ 5,000 kg')).toBeInTheDocument();
    expect(weightItem.querySelector('[data-status]')).toHaveAttribute(
      'data-status',
      'success',
    );
  });

  it('flags +1 kg and +4 kg overweight ProtoMechs as red errors and shows an under-budget build as normal', () => {
    // Centaur is 5,000 kg exact. -1 Torso armor (-50 kg) + LRM-2 (2) (+34 kg) + MG Proto (4) (+20 kg) = 5,004 kg.
    const over4Store = open('Centaur.json');
    over4Store.setState((state) => ({
      armorByLocation: {
        ...state.armorByLocation,
        [ProtoMechLocation.TORSO]:
          state.armorByLocation[ProtoMechLocation.TORSO] - 1,
      },
      equipment: [
        ...state.equipment,
        {
          id: 'lrm2-ammo-2',
          equipmentId: 'Clan Ammo ProtoMech LRM-2 (2)',
          name: 'Clan Ammo ProtoMech LRM-2 (2)',
          location: ProtoMechLocation.TORSO,
        },
        {
          id: 'mg-ammo-4',
          equipmentId: 'Clan Machine Gun Ammo - Proto (4)',
          name: 'Clan Machine Gun Ammo - Proto (4)',
          location: ProtoMechLocation.TORSO,
        },
      ],
    }));

    const first = renderStatusBar(over4Store);
    const over4Item = getStatusItemByLabel('Weight');
    const over4Val = within(over4Item).getByText('5,004');
    expect(over4Val).toHaveClass('text-red-400');
    expect(within(over4Item).getByText('/ 5,000 kg')).toBeInTheDocument();
    expect(openChecks()).toHaveTextContent(
      'Weight: 5004.0 kg is greater than 5000.0 kg',
    );
    first.unmount();

    // -2 Torso armor (-100 kg) + LRM-2 (2) (+34 kg) + LRM-2 (1) (+17 kg) + MG Proto (9) (+45 kg) = 4,996 kg (+4 kg free).
    const free4Store = open('Centaur.json');
    free4Store.setState((state) => ({
      armorByLocation: {
        ...state.armorByLocation,
        [ProtoMechLocation.TORSO]:
          state.armorByLocation[ProtoMechLocation.TORSO] - 2,
      },
      equipment: [
        ...state.equipment,
        {
          id: 'lrm2-ammo-2',
          equipmentId: 'Clan Ammo ProtoMech LRM-2 (2)',
          name: 'Clan Ammo ProtoMech LRM-2 (2)',
          location: ProtoMechLocation.TORSO,
        },
        {
          id: 'lrm2-ammo-1',
          equipmentId: 'Clan Ammo ProtoMech LRM-2 (1)',
          name: 'Clan Ammo ProtoMech LRM-2 (1)',
          location: ProtoMechLocation.TORSO,
        },
        {
          id: 'mg-ammo-9',
          equipmentId: 'Clan Machine Gun Ammo - Proto (9)',
          name: 'Clan Machine Gun Ammo - Proto (9)',
          location: ProtoMechLocation.TORSO,
        },
      ],
    }));

    renderStatusBar(free4Store);
    const free4Item = getStatusItemByLabel('Weight');
    const free4Val = within(free4Item).getByText('4,996');
    expect(free4Val).toHaveClass('text-text-theme-primary');
    expect(within(free4Item).getByText('/ 5,000 kg')).toBeInTheDocument();
    expect(free4Item.querySelector('[data-status]')).toHaveAttribute(
      'data-status',
      'normal',
    );
  });

  it('flags canonical overweight Svartalfa 3 with error status', () => {
    const store = open('Svartalfa 3.json');

    renderStatusBar(store);
    const weightItem = getStatusItemByLabel('Weight');
    const valueEl = within(weightItem).getByText('14,100');
    expect(valueEl).toHaveClass('text-red-400');
    expect(within(weightItem).getByText('/ 14,000 kg')).toBeInTheDocument();
    expect(openChecks()).toHaveTextContent(
      'Weight: 14100.0 kg is greater than 14000.0 kg',
    );
  });

  it('fails closed as Unavailable when an unknown mount prevents complete mass', () => {
    const store = open('Basilisk ProtoMech (Quad) B.json');
    store.setState((state) => ({
      equipment: [
        ...state.equipment,
        {
          id: 'bogus-mount',
          equipmentId: 'BogusProtoLaser',
          name: 'BogusProtoLaser',
          location: ProtoMechLocation.TORSO,
        },
      ],
    }));

    renderStatusBar(store);
    const weightItem = getStatusItemByLabel('Weight');
    const valueEl = within(weightItem).getByText('Unavailable');
    expect(valueEl).toHaveClass('text-warning');
    expect(within(weightItem).getByText('Unresolved mass')).toBeInTheDocument();
    expect(weightItem.getAttribute('title')).toContain('BogusProtoLaser');
  });

  it('flags error status when an incomplete build is already overweight on its known lower bound', () => {
    const store = open('Svartalfa 3.json');
    store.setState((state) => ({
      equipment: [
        ...state.equipment,
        {
          id: 'bogus-mount',
          equipmentId: 'BogusProtoLaser',
          name: 'BogusProtoLaser',
          location: ProtoMechLocation.TORSO,
        },
      ],
    }));

    renderStatusBar(store);
    const weightItem = getStatusItemByLabel('Weight');
    const valueEl = within(weightItem).getByText('Unavailable');
    expect(valueEl).toHaveClass('text-red-400');
    expect(
      within(weightItem).getByText('>= 14,100 kg used (Overweight)'),
    ).toBeInTheDocument();
    expect(weightItem.getAttribute('title')).toContain('BogusProtoLaser');
  });
});
