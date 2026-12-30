import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import installed from '../../../../../public/miniature-mounts/manifest.json';
import { stockModel } from '../catalog';
import { ModelSource } from '../ModelSource';
import { assetUrl, type IMiniatureAsset } from '../pack';

describe('ModelSource', () => {
  const galleryAsset = stockModel('atlas-as7-d')!;
  const v1Mount = installed.models.find(
    (m) => m.id === 'trial-panther-new-kit',
  )! as IMiniatureAsset;

  it('keeps Atlas credit visible and downloads behind Source Details', () => {
    render(<ModelSource asset={galleryAsset} designId="atlas-as7-d" />);
    const summary = screen.getByText('Source Details');
    expect(summary.closest('details')).toHaveProperty('open', false);
    expect(screen.getByRole('link', { name: 'MekStation' })).toBeVisible();
    expect(screen.getByRole('link', { name: /CC / })).toBeVisible();
    expect(screen.getByText('Studio GLB')).not.toBeVisible();
    expect(screen.getByText('Board GLB')).not.toBeVisible();
    expect(document.body.textContent).not.toMatch(/fixed weapons/i);
    fireEvent.click(summary);
    expect(screen.getByText('Studio GLB')).toBeVisible();
    expect(screen.getByText('Board GLB')).toBeVisible();
  });

  it.each([
    ['a gallery print', galleryAsset, 'atlas-as7-d'],
    ['a complete v1 weapon mount', v1Mount, 'panther-pnt-9r'],
  ])(
    'shows Board GLB and Studio GLB download links for %s',
    (_label, asset, designId) => {
      render(<ModelSource asset={asset} designId={designId} />);
      const source = screen.getByText('Source Details').closest('details')!;
      if (!source.open) fireEvent.click(screen.getByText('Source Details'));
      expect(screen.getByRole('link', { name: 'Board GLB' })).toHaveAttribute(
        'href',
        assetUrl(asset, 'board'),
      );
      expect(screen.getByRole('link', { name: 'Studio GLB' })).toHaveAttribute(
        'href',
        assetUrl(asset, 'studio'),
      );
    },
  );

  it('hides Board GLB and Studio GLB links for an assembled mount while keeping credits and shared-parts copy', () => {
    const assembledMount: IMiniatureAsset = {
      ...v1Mount,
      mountTrial: {
        ...v1Mount.mountTrial!,
        parts: {
          body: 'panther-bare',
          pieces: ['right-arm|ppc@1'],
        },
      },
    };
    render(<ModelSource asset={assembledMount} designId="panther-pnt-9r" />);
    const details = screen.getByText('Source Details');
    if (!details.closest('details')!.open) fireEvent.click(details);
    expect(screen.queryByRole('link', { name: 'Board GLB' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Studio GLB' })).toBeNull();
    expect(
      screen.getByText(/assembled in the app from shared parts/i),
    ).toBeVisible();
    // Credits remain intact
    expect(screen.getByRole('link', { name: /CC /i })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/\btrial\b|\bpilot\b/i);
  });

  it('shows the whole source record of an adapted body and claims no licence for its source', () => {
    const designId = 'cicada-cda-2a';
    render(<ModelSource asset={stockModel(designId)!} designId={designId} />);
    expect(
      screen.getByText('Cicada 3M for Battletech', { exact: false }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'JediMaveriC' })).toBeVisible();
    expect(screen.getByText('after a design by olve3dtlac')).toBeVisible();
    expect(
      screen.getByRole('link', { name: /CC BY-NC-SA 4\.0/ }),
    ).toHaveTextContent('CC BY-NC-SA 4.0 for MekStation’s changes');
  });

  it.each(['awesome-aws-8q', 'banshee-bnc-3e'])(
    'credits the body of %s to MekStation alone',
    (designId) => {
      render(<ModelSource asset={stockModel(designId)!} designId={designId} />);
      expect(screen.getByRole('link', { name: 'MekStation' })).toBeVisible();
      expect(
        screen.getByRole('link', { name: /CC BY-NC-SA 4\.0/ }),
      ).toHaveTextContent(/^CC BY-NC-SA 4\.0$/);
      expect(document.body.textContent).not.toMatch(/BroncoEndoSteed|adapt/i);
    },
  );

  it('keeps a long note closed on a phone and leaves the licence line in view', () => {
    const stub = window.matchMedia;
    window.matchMedia = (media) =>
      ({
        ...stub(media),
        matches: media === '(max-width: 639px)',
      }) as MediaQueryList;
    try {
      const designId = 'cicada-cda-2a';
      render(<ModelSource asset={stockModel(designId)!} designId={designId} />);
      expect(
        screen.getByText('Source Details').closest('details'),
      ).not.toHaveProperty('open', true);
      expect(
        screen.getByRole('link', { name: /CC BY-NC-SA 4\.0/ }),
      ).toHaveTextContent('for MekStation’s changes');
    } finally {
      window.matchMedia = stub;
    }
  });

  it('leaves it to the picker to say that an unarmed body shows no guns', () => {
    render(
      <ModelSource asset={stockModel('zeus-zeu-6s')!} designId="zeus-zeu-6s" />,
    );
    const text = document.body.textContent;
    expect(text).not.toMatch(/no guns|unarmed|fixed weapons|artist’s STL/i);
    expect(text).toMatch(/stock item or Internals.*fitted equipment/);
    expect(text).toMatch(/this design on this device/);
  });

  it('keeps the two downloads on a row of their own', () => {
    const designId = 'cicada-cda-2a';
    render(<ModelSource asset={stockModel(designId)!} designId={designId} />);
    const row = screen.getByRole('link', { name: 'Board GLB' }).parentElement!;
    expect(row).toHaveTextContent(/^Board GLBStudio GLB$/);
  });
});
