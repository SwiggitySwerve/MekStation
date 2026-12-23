/**
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/custom-unit-combat/spec.md
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { ISavedDesignEligibility } from '@/types/unit/SavedDesignEligibility';

import { SavedDesignEligibility } from '@/components/units/SavedDesignEligibility';
import {
  fetchSavedDesignEligibility,
  type SavedDesignEligibilityLoad,
} from '@/hooks/units/useSavedDesignEligibility';
import { SavedDesignEligibilityReason } from '@/types/unit/SavedDesignEligibility';

const eligible: ISavedDesignEligibility = {
  designId: 'custom-1',
  name: 'Atlas AS7-X',
  unitType: 'BattleMech',
  currentVersion: 3,
  combat: {
    eligible: true,
    message: 'The combat engine accepts this design.',
  },
  solo: {
    eligible: true,
    message: 'Can join a new Solo campaign at saved version 3.',
  },
};

const vehicle: ISavedDesignEligibility = {
  ...eligible,
  unitType: 'Tracked',
  solo: {
    eligible: false,
    reason: SavedDesignEligibilityReason.FAMILY_NOT_ENROLLABLE,
    message: "Solo campaigns don't enroll saved Tracked designs yet.",
    nextStep: 'Use a saved BattleMech to start a Solo campaign.',
  },
};

const quad: ISavedDesignEligibility = {
  ...eligible,
  combat: {
    eligible: false,
    reason: SavedDesignEligibilityReason.UNSUPPORTED_CONFIGURATION,
    message: "Saved Quad BattleMech designs can't enter combat yet.",
    nextStep: 'Combat accepts saved BattleMech designs only as Biped.',
  },
  solo: {
    eligible: false,
    reason: SavedDesignEligibilityReason.NOT_COMBAT_ELIGIBLE,
    message: 'Solo campaigns enroll only designs that can enter combat.',
    nextStep: 'Combat accepts saved BattleMech designs only as Biped.',
  },
};

function ready(eligibility: ISavedDesignEligibility) {
  return jest.fn(
    async (): Promise<SavedDesignEligibilityLoad> => ({
      kind: 'ready',
      eligibility,
    }),
  );
}

function row(name: string) {
  return screen.getByRole('listitem', { name });
}

describe('SavedDesignEligibility', () => {
  it('shows both verdicts as eligible with their messages', async () => {
    const load = ready(eligible);
    render(<SavedDesignEligibility designId="custom-1" load={load} />);
    expect(screen.getByRole('status')).toHaveTextContent('Checking…');
    expect(
      await screen.findByRole('listitem', { name: 'Combat' }),
    ).toHaveTextContent('Eligible');
    expect(row('Combat')).toHaveTextContent(
      'The combat engine accepts this design.',
    );
    expect(row('Solo Campaign')).toHaveTextContent('Eligible');
    expect(row('Solo Campaign')).toHaveTextContent('saved version 3');
    expect(row('Solo Campaign').querySelector('[data-next-step]')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Saved version 3');
    expect(load).toHaveBeenCalledWith('custom-1', expect.any(AbortSignal));
  });

  it('shows the concrete reason and next step for each refusal', async () => {
    render(<SavedDesignEligibility designId="custom-1" load={ready(quad)} />);
    const combat = await screen.findByRole('listitem', { name: 'Combat' });
    expect(combat).toHaveTextContent('Not Eligible');
    expect(combat).toHaveTextContent("Saved Quad BattleMech designs can't");
    expect(combat.querySelector('[data-next-step]')).toHaveTextContent(
      'Combat accepts saved BattleMech designs only as Biped.',
    );
    const solo = row('Solo Campaign');
    expect(solo).toHaveTextContent('Not Eligible');
    expect(solo).toHaveTextContent('enroll only designs that can enter combat');
    expect(combat).toHaveAttribute(
      'data-reason',
      SavedDesignEligibilityReason.UNSUPPORTED_CONFIGURATION,
    );
  });

  it('lets long server text wrap inside a phone-width row', async () => {
    render(<SavedDesignEligibility designId="custom-1" load={ready(quad)} />);
    const combat = await screen.findByRole('listitem', { name: 'Combat' });
    expect(combat).toHaveClass('min-w-0', '[overflow-wrap:anywhere]');
    expect(screen.getByRole('list')).toHaveClass('grid-cols-1');
  });

  it('can be eligible for combat and not for Solo', async () => {
    render(
      <SavedDesignEligibility designId="custom-1" load={ready(vehicle)} />,
    );
    expect(
      await screen.findByRole('listitem', { name: 'Combat' }),
    ).toHaveTextContent('Eligible');
    expect(row('Combat')).not.toHaveTextContent('Not Eligible');
    expect(row('Solo Campaign')).toHaveTextContent('Not Eligible');
    expect(
      row('Solo Campaign').querySelector('[data-next-step]'),
    ).toHaveTextContent('Use a saved BattleMech to start a Solo campaign.');
  });

  it('marks results stale when the page shows an older saved version', async () => {
    const onReload = jest.fn();
    render(
      <SavedDesignEligibility
        designId="custom-1"
        version={2}
        onReload={onReload}
        load={ready(eligible)}
      />,
    );
    const stale = await screen.findByTestId('saved-design-eligibility-stale');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved version 3 · Unsaved edits excluded',
    );
    expect(stale).toHaveTextContent(
      'Results are for version 3. This page shows version 2.',
    );
    fireEvent.click(within(stale).getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('is not stale when the page shows the checked version', async () => {
    render(
      <SavedDesignEligibility
        designId="custom-1"
        version={3}
        load={ready(eligible)}
      />,
    );
    await screen.findByRole('listitem', { name: 'Combat' });
    expect(
      screen.queryByTestId('saved-design-eligibility-stale'),
    ).not.toBeInTheDocument();
  });

  it('limits the check to the saved version even with no editor mounted', async () => {
    render(
      <SavedDesignEligibility
        designId="custom-1"
        version={3}
        load={ready(eligible)}
      />,
    );
    await screen.findByRole('listitem', { name: 'Combat' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved version 3 · Unsaved edits excluded',
    );
  });

  it('rechecks when a new version is saved', async () => {
    const load = ready(eligible);
    const { rerender } = render(
      <SavedDesignEligibility designId="custom-1" version={3} load={load} />,
    );
    await screen.findByRole('listitem', { name: 'Combat' });
    rerender(
      <SavedDesignEligibility designId="custom-1" version={4} load={load} />,
    );
    await screen.findByRole('listitem', { name: 'Combat' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shows an error with Retry, then the result', async () => {
    const load = jest
      .fn<Promise<SavedDesignEligibilityLoad>, [string, AbortSignal]>()
      .mockResolvedValueOnce({ kind: 'error', message: 'Database locked' })
      .mockResolvedValueOnce({ kind: 'ready', eligibility: eligible });
    render(<SavedDesignEligibility designId="custom-1" load={load} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Check failed: Database locked');
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry Eligibility Check' }),
    );
    expect(
      await screen.findByRole('listitem', { name: 'Combat' }),
    ).toHaveTextContent('Eligible');
  });

  it('treats a rejected load as an error', async () => {
    const load = jest.fn(async (): Promise<SavedDesignEligibilityLoad> => {
      throw new Error('offline');
    });
    render(<SavedDesignEligibility designId="custom-1" load={load} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('offline');
  });

  it('explains a design missing from the library', async () => {
    const load = jest.fn(
      async (): Promise<SavedDesignEligibilityLoad> => ({ kind: 'not-found' }),
    );
    render(<SavedDesignEligibility designId="custom-gone" load={load} />);
    expect(
      await screen.findByText('Not in the library. Save to check.'),
    ).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it.each(['atlas-as7-d', '', 'vehicles:custom-1'])(
    'renders nothing and loads nothing for %p',
    (designId) => {
      const load = ready(eligible);
      const { container } = render(
        <SavedDesignEligibility designId={designId} load={load} />,
      );
      expect(container).toBeEmptyDOMElement();
      expect(load).not.toHaveBeenCalled();
    },
  );

  it('ignores a result that arrives after the design changed', async () => {
    let resolveFirst: (value: SavedDesignEligibilityLoad) => void = () => {};
    const load = jest
      .fn<Promise<SavedDesignEligibilityLoad>, [string, AbortSignal]>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveFirst = resolve)),
      )
      .mockResolvedValueOnce({ kind: 'ready', eligibility: vehicle });
    const { rerender } = render(
      <SavedDesignEligibility designId="custom-1" load={load} />,
    );
    rerender(<SavedDesignEligibility designId="custom-2" load={load} />);
    await screen.findByRole('listitem', { name: 'Combat' });
    expect(load.mock.calls[0][1].aborted).toBe(true);
    await act(async () => resolveFirst({ kind: 'ready', eligibility: quad }));
    expect(row('Combat')).not.toHaveTextContent('Not Eligible');
  });
});

describe('fetchSavedDesignEligibility', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  function respond(status: number, body: unknown) {
    const fetchMock = jest.fn(async () => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  }

  it('reads a valid answer without the cache', async () => {
    const check = { ...eligible, designId: 'custom-1 x' };
    const fetchMock = respond(200, check);
    await expect(fetchSavedDesignEligibility('custom-1 x')).resolves.toEqual({
      kind: 'ready',
      eligibility: check,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/units/custom/custom-1%20x/eligibility',
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('does not report a verdict for a different design', async () => {
    respond(200, { ...eligible, designId: 'custom-wrong' });
    await expect(
      fetchSavedDesignEligibility('custom-1'),
    ).resolves.toMatchObject({ kind: 'error' });
  });

  it('maps 404 to not-found', async () => {
    respond(404, { error: 'Saved design not found' });
    await expect(fetchSavedDesignEligibility('custom-1')).resolves.toEqual({
      kind: 'not-found',
    });
  });

  it('carries the server error message', async () => {
    respond(500, { error: 'Database locked' });
    await expect(fetchSavedDesignEligibility('custom-1')).resolves.toEqual({
      kind: 'error',
      message: 'Database locked',
    });
  });

  it('refuses a malformed answer instead of showing it', async () => {
    respond(200, { ...eligible, combat: { eligible: false } });
    await expect(
      fetchSavedDesignEligibility('custom-1'),
    ).resolves.toMatchObject({ kind: 'error' });
  });
});
