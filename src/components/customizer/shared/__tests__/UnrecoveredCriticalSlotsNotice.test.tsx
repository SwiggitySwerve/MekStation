import { render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { legacyCriticalSlots } from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import crewSaveLosses from '../../../../../e2e/fixtures/mech-crew-save-losses.json';
import starLeagueCrab from '../../../../../public/data/units/battlemechs/2-star-league/advanced/King Crab KGC-000.json';
import crab from '../../../../../public/data/units/battlemechs/3-succession-wars/standard/King Crab KGC-0000.json';
import daedalus from '../../../../../public/data/units/battlemechs/4-clan-invasion/standard/Daedalus DAD-4A.json';
import celerity from '../../../../../public/data/units/battlemechs/6-dark-age/standard/Celerity CLR-03-O.json';
import scarecrow from '../../../../../public/data/units/battlemechs/6-dark-age/standard/Scarecrow UCU-F4.json';
import uni from '../../../../../public/data/units/battlemechs/6-dark-age/standard/Uni ATAE-70 ArtilleryMech.json';
import {
  EditorLoadDiagnostics,
  keptSlotsLine,
} from '../UnrecoveredCriticalSlotsNotice';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

it.each([
  ['triskelion-trk-4v', undefined],
  ['triskelion-trk-4v', 105],
  ['poseidon-psd-v2', undefined],
  ['boreas-a', undefined],
] as const)(
  'matches the pinned legacy crew-dialog groups for %s at %s tons',
  (id, tonnage) => {
    const pinned = crewSaveLosses.units[id];
    const source = parseUnit(
      JSON.parse(readFileSync(join(process.cwd(), pinned.sourcePath), 'utf8')),
    );
    const store = createUnitStore(
      legacyCriticalSlots(new UnitLoaderService().mapToUnitState(source, true)),
    );
    if (tonnage !== undefined) store.getState().setTonnage(tonnage);
    expect(store.getState().unrecoveredCriticalSlots).toEqual(pinned.entries);
    render(
      <UnitStoreContext.Provider value={store}>
        <EditorLoadDiagnostics />
      </UnitStoreContext.Provider>,
    );
    const region = screen.getByRole('region', {
      name: 'Unrecovered critical-slot entries',
    });
    const indexes = pinned.noticeGroups.flatMap((group) =>
      group.kinds.flatMap((kind) => kind.entryIndexes),
    );
    expect(indexes.slice().sort((a, b) => a - b)).toEqual(
      pinned.entries.map((_, i) => i),
    );
    const entryText = (index: number) => {
      const { text, location, slot } = pinned.entries[index];
      return `${text} — ${location}, slot ${slot + 1}`;
    };
    expect(
      within(region)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(indexes.map(entryText));
    expect(
      within(region)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(
      pinned.noticeGroups.map(
        (group) =>
          `${group.title} (${group.kinds.flatMap((kind) => kind.entryIndexes).length})`,
      ),
    );
    for (const group of pinned.noticeGroups) {
      for (const kind of group.kinds) {
        const heading = within(region).getByRole('heading', {
          level: 4,
          name: `${kind.title} (${kind.entryIndexes.length})`,
        });
        const kindSection = heading.parentElement;
        if (!kindSection) throw new Error('Missing notice kind section');
        expect(
          within(kindSection)
            .getAllByRole('listitem')
            .map((item) => item.textContent),
        ).toEqual(kind.entryIndexes.map(entryText));
      }
    }
  },
);

it.each([
  [scarecrow, 9, 7],
  [celerity, 2, 14],
  [uni, 21, 0],
  [starLeagueCrab, 0, 14],
] as const)(
  'shows legacy loss groups and counts for $chassis $model',
  (source, other, markers) => {
    const state = legacyCriticalSlots(
      new UnitLoaderService().mapToUnitState(parseUnit(source), true),
    );
    render(
      <UnitStoreContext.Provider value={createUnitStore(state)}>
        <EditorLoadDiagnostics />
      </UnitStoreContext.Provider>,
    );
    const criticalNotice = within(
      screen.getByRole('note', {
        name: 'Critical-slot entries lost on save',
      }),
    );
    const headings = criticalNotice
      .getAllByRole('heading')
      .map((h) => h.textContent);
    if (other)
      expect(headings[0]).toBe(`Other critical-slot entries (${other})`);
    else
      expect(
        headings.some((h) => h?.startsWith('Other critical-slot entries')),
      ).toBe(false);
    if (markers)
      expect(headings).toContain(`Placement markers only (${markers})`);
    else
      expect(
        headings.some((h) => h?.startsWith('Placement markers only')),
      ).toBe(false);
    expect(criticalNotice.getAllByRole('listitem')).toHaveLength(
      other + markers,
    );
  },
);

it.each([scarecrow, celerity, uni, crab])(
  'shows one exact loader-owned notice on open for $chassis $model',
  (source) => {
    const state = new UnitLoaderService().mapToUnitState(
      parseUnit(source),
      true,
    );
    const store = createUnitStore(state);
    render(
      <UnitStoreContext.Provider value={store}>
        <EditorLoadDiagnostics />
      </UnitStoreContext.Provider>,
    );
    const entries = state.unrecoveredCriticalSlots ?? [];
    const kept = state.bvContext?.sourceOnlySlots ?? [];
    if (kept.length) {
      const notice = screen.getByRole('note', { name: PLACEMENT_NOTE });
      expect(
        within(notice)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(kept.map(cellText));
    }
    if (entries.length === 0) {
      expect(screen.queryByRole('note', { name: LOSS_NOTE })).toBeNull();
      return;
    }
    const notices = screen.getAllByRole('note', {
      name: 'Critical-slot entries lost on save',
    });
    expect(notices).toHaveLength(1);
    expect(
      within(notices[0])
        .getAllByRole('listitem')
        .map((item) => item.textContent)
        .sort(),
    ).toEqual(
      entries
        .map(
          ({ text, location, slot }) =>
            `${text} — ${location}, slot ${slot + 1}`,
        )
        .sort(),
    );
    expect(notices[0]).toHaveTextContent(
      'These critical-slot entries could not be loaded as equipment and will not be kept if you save. Saving will remove them from this design.',
    );
    expect(notices[0]).toHaveTextContent('Why?');
  },
);

const LOSS_NOTE = 'Critical-slot entries lost on save';
const PLACEMENT_NOTE = 'Slots kept from the original file';
const cellText = ({
  text,
  location,
  slot,
}: {
  text: string;
  location: string;
  slot: number;
}) => `${text} — ${location}, slot ${slot + 1}`;
const SOURCE_ONLY = [
  {
    text: 'Triple Strength Myomer',
    location: MechLocation.LEFT_LEG,
    slot: 4,
    kind: 'mobility',
  },
  {
    text: 'Triple Strength Myomer',
    location: MechLocation.RIGHT_ARM,
    slot: 11,
    kind: 'mobility',
  },
] as const;

function renderWithSourceOnly(source: unknown) {
  const state = legacyCriticalSlots(
    new UnitLoaderService().mapToUnitState(
      parseUnit(source as typeof crab),
      true,
    ),
  );
  if (!state.bvContext) throw new Error('Loader kept no source context');
  render(
    <UnitStoreContext.Provider
      value={createUnitStore({
        ...state,
        bvContext: { ...state.bvContext, sourceOnlySlots: SOURCE_ONLY },
      })}
    >
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  return state.unrecoveredCriticalSlots ?? [];
}

it('lists read-only source placements apart from actual losses and never calls them lost', () => {
  const losses = renderWithSourceOnly(scarecrow);
  expect(losses.length).toBeGreaterThan(0);
  const placementNote = screen.getByRole('note', { name: PLACEMENT_NOTE });
  expect(
    within(placementNote)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(SOURCE_ONLY.map(cellText));
  expect(within(placementNote).getByRole('group')).not.toHaveAttribute('open');
  expect(
    within(placementNote).getByText(
      '2 Triple Strength Myomer slots stay as in the original file',
    ),
  ).toBeVisible();
  expect(document.body).not.toHaveTextContent('zero-based');
  expect(placementNote).not.toHaveTextContent(/lost|remove/i);
  // The loss notice still lists exactly the loader's loss list, nothing more.
  expect(
    within(screen.getByRole('note', { name: LOSS_NOTE }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
      .sort(),
  ).toEqual(losses.map(cellText).sort());
});

it('shows read-only placements without any loss notice when nothing is lost', () => {
  expect(renderWithSourceOnly(crab)).toEqual([]);
  expect(screen.queryByRole('note', { name: LOSS_NOTE })).toBeNull();
  expect(
    within(screen.getByRole('note', { name: PLACEMENT_NOTE }))
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(SOURCE_ONLY.map(cellText));
});

it('shows no placement notice when the loader kept no read-only placements', () => {
  render(
    <UnitStoreContext.Provider
      value={createUnitStore(
        new UnitLoaderService().mapToUnitState(parseUnit(crab), true),
      )}
    >
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  expect(screen.queryByRole('note', { name: PLACEMENT_NOTE })).toBeNull();
});

it('shows Daedalus DAD-4A Triple Strength Myomer as read-only placements, never as losses', () => {
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(daedalus),
    true,
  );
  render(
    <UnitStoreContext.Provider value={createUnitStore(state)}>
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  const tsm = Object.entries(daedalus.criticalSlots).flatMap(([key, slots]) =>
    slots.flatMap((text, slot) =>
      text === 'Triple Strength Myomer'
        ? [
            cellText({
              text,
              location: MechLocation[key as keyof typeof MechLocation],
              slot,
            }),
          ]
        : [],
    ),
  );
  expect(tsm).toHaveLength(6);
  const placements = within(screen.getByRole('note', { name: PLACEMENT_NOTE }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
  expect(placements).toEqual(expect.arrayContaining(tsm));
  const lost = (state.unrecoveredCriticalSlots ?? []).map(cellText);
  expect(lost.filter((cell) => placements.includes(cell))).toEqual([]);
  const lossNote = screen.queryByRole('note', { name: LOSS_NOTE });
  if (lossNote)
    expect(lossNote).not.toHaveTextContent('Triple Strength Myomer');
});

it.each([
  [['IS Endo Steel'], '1 Endo Steel slot stays as in the original file'],
  [
    ['Clan Endo Steel', 'Clan Endo Steel', 'Clan Ferro-Lamellor'],
    '2 Endo Steel and 1 Ferro-Lamellor slots stay as in the original file',
  ],
  [
    ['IS Endo Steel', 'IS Ferro-Fibrous', 'Supercharger'],
    '3 slots stay as in the original file',
  ],
])('names what stays in one short line: %j', (texts, line) => {
  expect(
    keptSlotsLine(
      texts.map((text, slot) => ({
        text,
        location: MechLocation.LEFT_ARM,
        slot,
      })),
    ),
  ).toBe(line);
});
