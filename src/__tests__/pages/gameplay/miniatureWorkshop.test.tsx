import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '@/components/gameplay/tabletop/mechKitParts';
import { CONTROL_HEIGHT, CONTROL_SQUARE } from '@/components/ui/controlSize';
import MiniatureWorkshopPage, {
  getStaticProps,
} from '@/pages/gameplay/miniatures';

const MOCK_ARTIST_PARTS: readonly IMechPart[] = [
  {
    id: 'artist-body',
    assetId: 'atlas-original',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 22],
    size: [16, 14, 42],
    bevel: 1,
  },
];

jest.mock('@/components/gameplay/miniatureAssets/useSelectedModel', () => ({
  useSelectedModel: (asset?: { readonly id: string }) => ({
    parts: asset ? MOCK_ARTIST_PARTS : undefined,
    failed: false,
    retry: () => undefined,
  }),
}));

jest.mock(
  '@/components/gameplay/tabletop/miniatureRendering/miniatureImage',
  () => ({
    ...jest.requireActual(
      '@/components/gameplay/tabletop/miniatureRendering/miniatureImage',
    ),
    useMiniatureCanvas: () => true,
  }),
);

const waitForEquipment = () =>
  waitFor(() =>
    expect(
      screen.queryByText(/Loading stock equipment/),
    ).not.toBeInTheDocument(),
  );

it('jumps to the catalog and distinguishes default thumbnails from force paint', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  await waitForEquipment();
  const catalog = screen.getByRole('region', { name: 'Miniature Catalog' });
  expect(screen.getByText(/stock design.*weapons.*paint/i)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Choose Model' })).toHaveAttribute(
    'href',
    '#' + catalog.id,
  );
  expect(catalog).toHaveAttribute('tabindex', '-1');
  expect(
    screen.getByRole('link', { name: 'Back To Gameplay' }),
  ).toHaveAttribute('href', '/gameplay');
  expect(within(catalog).getByRole('searchbox')).toHaveAttribute(
    'placeholder',
    'Search Chassis Or Model',
  );
  expect(
    within(catalog).getByRole('option', { name: 'All Bodies' }),
  ).toBeVisible();
  expect(within(catalog).getByText(/default colors/i)).toBeVisible();
  for (const label of within(catalog).getAllByText('· 3D'))
    expect(label).not.toHaveClass('text-tactical-primary');
});

it('groups rotation with the preview before force paint and reports the active view while its controls are closed', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  await waitForEquipment();
  const paint = screen.getByRole('combobox', { name: 'Force Paint' });
  const rotation = screen.getByRole('group', { name: 'Rotation' });
  expect(within(rotation).getByText('Rotation')).toBeVisible();
  const angle = within(rotation).getByRole('slider', { name: 'Rotate Models' });
  const preview = screen.getByText(/Studio .*Drag To Rotate/);
  expect(preview.compareDocumentPosition(rotation)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(rotation.compareDocumentPosition(paint)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  fireEvent.click(
    within(rotation).getByRole('button', { name: 'Rotate Right' }),
  );
  expect(angle).toHaveValue('203');
  fireEvent.click(
    within(rotation).getByRole('button', { name: 'Rotate Left' }),
  );
  expect(angle).toHaveValue('143');
  const view = screen.getByText('View').closest('summary')!;
  expect(view.closest('details')).toHaveProperty('open', false);
  expect(view).toHaveTextContent(/Standing · Studio$/);
  fireEvent.click(view);
  fireEvent.change(screen.getByRole('combobox', { name: 'Pose' }), {
    target: { value: 'prone' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Map Angle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Opposing Colors' }));
  fireEvent.click(screen.getByRole('button', { name: 'Silhouette' }));
  fireEvent.click(view);
  expect(view.closest('details')).toHaveProperty('open', false);
  expect(view).toHaveTextContent('Prone · Map · Opposing colors · Silhouette');
  fireEvent.keyDown(view, { key: 'Escape' });
  expect(view).not.toHaveTextContent('Silhouette');
  expect(view).toHaveTextContent('Prone · Map · Opposing colors');
});

it('uses shared mouse and touch sizes for the studio and catalog controls', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  await waitForEquipment();
  fireEvent.click(screen.getByText('View'));
  fireEvent.click(screen.getByText('More Filters'));
  const search = screen.getByRole('searchbox', { name: 'Find A Miniature' });
  expect(screen.getByLabelText('Find A Miniature')).toBe(search);
  expect(search).toHaveClass(CONTROL_HEIGHT, 'py-0');
  expect(screen.getByRole('combobox', { name: 'Body Type' })).toHaveClass(
    CONTROL_HEIGHT,
    'py-0',
  );
  for (const name of [
    'Compare Current Map',
    'Internals',
    'Map Angle',
    'Opposing Colors',
    'Silhouette',
    'Reset View',
    '3D Only',
    'Weapon Mounts',
    'Voxel Studies',
  ]) {
    expect(screen.getByRole('button', { name })).toHaveClass(CONTROL_HEIGHT);
  }
  expect(screen.getByRole('combobox', { name: 'Pose' })).toHaveClass(
    CONTROL_HEIGHT,
  );
  for (const name of [
    'Rotate Left',
    'Rotate Right',
    'Previous Design',
    'Next Design',
    'Previous Page',
    'Next Page',
  ]) {
    expect(screen.getByRole('button', { name })).toHaveClass(CONTROL_SQUARE);
  }
});

it('rotates artist previews together in the comparison viewer', async () => {
  const { props } = await getStaticProps();
  const { container } = render(<MiniatureWorkshopPage {...props} />);
  const heading = await screen.findByRole('heading', {
    name: 'Atlas',
    level: 2,
  });
  expect(heading).toBeVisible();
  const match = screen.getByRole('region', { name: 'Model Comparison' });
  const models = () =>
    [...match.querySelectorAll('svg[data-sculpt]')].map((svg) => svg.innerHTML);
  // Open map comparison so both studio and battle-map artist previews rotate together.
  fireEvent.click(screen.getByRole('button', { name: 'Compare Current Map' }));
  expect(models()).toHaveLength(2);
  const angle = screen.getByRole('slider', { name: 'Rotate Models' });
  fireEvent.change(angle, { target: { value: '225' } });
  expect(angle).toHaveValue('225');
  fireEvent.click(screen.getByText('View'));
  fireEvent.change(screen.getByRole('combobox', { name: 'Pose' }), {
    target: { value: 'wrecked' },
  });
  expect(match.querySelectorAll('svg[data-posture=wrecked]')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Compare Current Map' }));
  expect(models()).toHaveLength(1);
  expect(container.querySelector('a[href="/gameplay/demo"]')).toBeNull();
});

it('finds exact homonyms across layouts, paginates, and clears empty results', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const query = await screen.findByRole('searchbox', {
    name: 'Find A Miniature',
  });
  const picker = screen.getByRole('region', { name: 'Miniature Catalog' });
  const entries = () =>
    within(picker).queryAllByRole('button', { name: /^Inspect / });
  expect(entries().length).toBeLessThan(props.entries.length);
  const initial = entries()[0].textContent;
  fireEvent.click(within(picker).getByRole('button', { name: 'Next Page' }));
  expect(entries()[0].textContent).not.toBe(initial);
  fireEvent.change(query, { target: { value: 'daedalus' } });
  expect(entries()).toHaveLength(2);
  fireEvent.click(
    within(picker).getByRole('button', { name: /Inspect Daedalus.*Quad/ }),
  );
  expect(
    screen.getByRole('region', { name: 'Model Comparison' }),
  ).toHaveTextContent('Quad');
  fireEvent.change(screen.getByRole('combobox', { name: 'Body Type' }), {
    target: { value: 'Biped' },
  });
  expect(entries()).toHaveLength(1);
  expect(entries()[0]).toHaveTextContent('Biped');
  fireEvent.change(query, { target: { value: 'unknown-and-invented' } });
  expect(entries()).toHaveLength(0);
  expect(screen.queryByRole('link', { name: 'Choose Model' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(entries()[0].textContent).toEqual(initial);
  await waitForEquipment();
});

it('shows clean unavailable notice for a stock variant absent from the gallery', async () => {
  const { props } = await getStaticProps();
  // Retain a real Workshop reference and simulate an unlisted variant.
  const item = props.entries.find((entry) => entry.id === 'pwwka-s-pw-1lam')!;
  render(
    <MiniatureWorkshopPage
      entries={[
        { ...item, variants: ['X1'], variantIds: ['unlisted-fixture-x1'] },
      ]}
    />,
  );
  const comparison = await screen.findByRole('region', {
    name: 'Model Comparison',
  });
  expect(comparison).toHaveTextContent(/No 3D artist model for this chassis/i);
  expect(comparison.querySelector('svg[data-sculpt="candidate"]')).toBeNull();
});

it('finds a non-representative variant and separates bodies with the same name', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const query = await screen.findByRole('searchbox', {
    name: 'Find A Miniature',
  });
  const viewer = screen.getByRole('region', { name: 'Model Comparison' });
  fireEvent.change(query, { target: { value: 'AS7-K' } });
  expect(
    screen.queryAllByRole('button', { name: /^Inspect Atlas Biped/ }),
  ).toHaveLength(1);
  expect(viewer).toHaveTextContent('AS7-K');
  fireEvent.change(query, { target: { value: 'Peacekeeper' } });
  const choices = screen.getAllByRole('button', {
    name: /Inspect Peacekeeper/,
  });
  expect(choices).toHaveLength(2);
  expect(choices.map((b) => b.getAttribute('aria-label'))).toEqual(
    expect.arrayContaining([
      expect.stringContaining('25 t'),
      expect.stringContaining('95 t'),
    ]),
  );
  fireEvent.change(query, { target: { value: 'CN11-OA' } });
  expect(viewer).toHaveTextContent('50 t');
  expect(viewer).toHaveTextContent('CN11-OA');
  await waitForEquipment();
});

it('keeps an explicitly selected model when browsing the next page', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const choose = await screen.findByRole('button', {
    name: /^Inspect Mad Cat Biped/,
  });
  fireEvent.click(choose);
  fireEvent.click(screen.getByRole('button', { name: 'Next Page' }));
  expect(
    screen.getByRole('region', { name: 'Model Comparison' }),
  ).toHaveTextContent('Mad Cat');
  await waitForEquipment();
});

it('keeps search and paging visible with secondary filters closed and names the active filter', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  await waitForEquipment();
  const catalog = within(
    screen.getByRole('region', { name: 'Miniature Catalog' }),
  );
  const summary = catalog.getByText('More Filters').closest('summary')!;
  expect(summary.closest('details')).toHaveProperty('open', false);
  expect(catalog.getByRole('searchbox')).toBeVisible();
  expect(catalog.getByRole('button', { name: 'Next Page' })).toBeVisible();
  const models = catalog.getByRole('button', { name: '3D Only' });
  expect(models).toHaveAttribute('aria-pressed', 'false');
  expect(within(models).getByText('Off')).toBeVisible();
  fireEvent.click(summary);
  expect(catalog.getByRole('button', { name: 'Voxel Studies' })).toBeVisible();
  fireEvent.click(catalog.getByRole('button', { name: 'Weapon Mounts' }));
  fireEvent.click(summary);
  expect(summary).toHaveTextContent('Weapon Mounts');
  expect(summary.closest('details')).toHaveProperty('open', false);
  fireEvent.click(models);
  expect(models).toHaveAttribute('aria-pressed', 'true');
  expect(within(models).getByText('On')).toBeVisible();
  fireEvent.click(models);
  expect(models).toHaveAttribute('aria-pressed', 'false');
  expect(within(models).getByText('Off')).toBeVisible();
  expect(summary).not.toHaveTextContent('Weapon Mounts');
  await waitForEquipment();
});

it('distinguishes both Stalker body weights on the first line of the catalog cards', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  await waitForEquipment();
  for (const tons of [75, 85]) {
    const card = screen.getByRole('button', {
      name: new RegExp('^Inspect Stalker Biped .*' + tons + ' t$'),
    });
    expect(within(card).getByText('Stalker · ' + tons + ' t')).toBeVisible();
  }
});
