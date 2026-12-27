import { render, screen } from '@testing-library/react';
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

  it.each([
    ['a gallery print', galleryAsset, 'atlas-as7-d'],
    ['a complete v1 weapon mount', v1Mount, 'panther-pnt-9r'],
  ])(
    'shows Board GLB and Studio GLB download links for %s',
    (_label, asset, designId) => {
      render(<ModelSource asset={asset} designId={designId} />);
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
    expect(screen.queryByRole('link', { name: 'Board GLB' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Studio GLB' })).toBeNull();
    expect(
      screen.getByText(/assembled in the app from shared parts/i),
    ).toBeVisible();
    // Credits remain intact
    expect(screen.getByRole('link', { name: /CC /i })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/\btrial\b|\bpilot\b/i);
  });
});
