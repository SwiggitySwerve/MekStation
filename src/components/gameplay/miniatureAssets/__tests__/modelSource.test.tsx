/**
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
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

  it('shows Board GLB and Studio GLB download links for a gallery print', () => {
    render(<ModelSource asset={galleryAsset} designId="atlas-as7-d" />);
    expect(screen.getByRole('link', { name: 'Board GLB' })).toHaveAttribute(
      'href',
      assetUrl(galleryAsset, 'board'),
    );
    expect(screen.getByRole('link', { name: 'Studio GLB' })).toHaveAttribute(
      'href',
      assetUrl(galleryAsset, 'studio'),
    );
  });

  it('shows Board GLB and Studio GLB download links for a complete v1 weapon mount', () => {
    render(<ModelSource asset={v1Mount} designId="panther-pnt-9r" />);
    expect(screen.getByRole('link', { name: 'Board GLB' })).toHaveAttribute(
      'href',
      assetUrl(v1Mount, 'board'),
    );
    expect(screen.getByRole('link', { name: 'Studio GLB' })).toHaveAttribute(
      'href',
      assetUrl(v1Mount, 'studio'),
    );
  });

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
