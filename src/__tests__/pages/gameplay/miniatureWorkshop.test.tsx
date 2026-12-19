/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import MiniatureWorkshopPage, {
  getStaticProps,
} from '@/pages/gameplay/miniatures';

const waitForEquipment = () =>
  waitFor(() =>
    expect(
      screen.queryByText(/Loading stock equipment/),
    ).not.toBeInTheDocument(),
  );

it('rotates both fitted silhouettes together in the comparison viewer', async () => {
  const { props } = await getStaticProps();
  const { container } = render(<MiniatureWorkshopPage {...props} />);
  const heading = await screen.findByRole('heading', {
    name: 'Atlas',
    level: 2,
  });
  expect(heading).toBeVisible();
  const match = screen.getByRole('region', { name: 'Model comparison' });
  const models = () =>
    [...match.querySelectorAll('svg[data-sculpt]')].map((svg) => svg.innerHTML);
  const first = models();
  expect(first).toHaveLength(2);
  expect(first[0]).not.toEqual(first[1]);
  const angle = screen.getByRole('slider', { name: 'Rotate models' });
  fireEvent.change(angle, { target: { value: '225' } });
  expect(models()[0]).not.toBe(first[0]);
  expect(models()[1]).not.toBe(first[1]);
  fireEvent.change(screen.getByRole('combobox', { name: 'Pose' }), {
    target: { value: 'wrecked' },
  });
  expect(match.querySelectorAll('svg[data-posture=wrecked]')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Compare current map' }));
  expect(models()).toHaveLength(1);
  expect(container.querySelector('a[href="/gameplay/demo"]')).toBeNull();
});

it('finds exact homonyms across layouts, paginates, and clears empty results', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const query = await screen.findByRole('searchbox', {
    name: 'Find a miniature',
  });
  const picker = screen.getByRole('region', { name: 'Miniature catalog' });
  const entries = () =>
    within(picker).queryAllByRole('button', { name: /^Inspect / });
  expect(entries().length).toBeLessThan(props.entries.length);
  const initial = entries()[0].textContent;
  fireEvent.click(within(picker).getByRole('button', { name: 'Next page' }));
  expect(entries()[0].textContent).not.toBe(initial);
  fireEvent.change(query, { target: { value: 'daedalus' } });
  expect(entries()).toHaveLength(2);
  fireEvent.click(
    within(picker).getByRole('button', { name: /Inspect Daedalus.*Quad/ }),
  );
  expect(
    screen.getByRole('region', { name: 'Model comparison' }),
  ).toHaveTextContent('Quad');
  fireEvent.change(screen.getByRole('combobox', { name: 'Body type' }), {
    target: { value: 'Biped' },
  });
  expect(entries()).toHaveLength(1);
  expect(entries()[0]).toHaveTextContent('Biped');
  fireEvent.change(query, { target: { value: 'unknown-and-invented' } });
  expect(entries()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(entries()[0].textContent).toEqual(initial);
  await waitForEquipment();
});

it('keeps the wings of a prone LAM inside the frame as the camera turns', async () => {
  const { props } = await getStaticProps();
  render(
    <MiniatureWorkshopPage
      entries={props.entries.filter((item) => item.id === 'pwwka-s-pw-1lam')}
    />,
  );
  const comparison = await screen.findByRole('region', {
    name: 'Model comparison',
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Pose' }), {
    target: { value: 'prone' },
  });
  fireEvent.change(screen.getByRole('slider', { name: 'Rotate models' }), {
    target: { value: '60' },
  });
  const svg = comparison.querySelector('svg[data-sculpt="candidate"]')!;
  const top = Number(svg.getAttribute('viewBox')!.split(' ')[1]);
  const path = svg.querySelector('path')!.getAttribute('d')!;
  const y = Array.from(path.matchAll(/[ML][-0-9.]+ ([-0-9.]+)/g), (match) =>
    Number(match[1]),
  );
  expect(y.length).toBeGreaterThan(0);
  expect(Math.min(...y)).toBeGreaterThan(top + 1);
});

it('finds a non-representative variant and separates bodies with the same name', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const query = await screen.findByRole('searchbox', {
    name: 'Find a miniature',
  });
  const viewer = screen.getByRole('region', { name: 'Model comparison' });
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
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(
    screen.getByRole('region', { name: 'Model comparison' }),
  ).toHaveTextContent('Mad Cat');
  await waitForEquipment();
});
