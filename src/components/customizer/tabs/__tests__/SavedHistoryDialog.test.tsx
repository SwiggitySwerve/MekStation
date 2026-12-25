import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useLayoutEffect } from 'react';

import { SavedHistoryDialog } from '@/components/customizer/tabs/SavedHistoryDialog';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getVersionHistory: jest.fn(),
    getVersion: jest.fn(),
    revert: jest.fn(),
  },
}));

const LA_VERSIONS = [
  {
    version: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    notes: null,
    revertSource: null,
  },
  {
    version: 2,
    savedAt: '2026-01-02T00:00:00.000Z',
    notes: null,
    revertSource: null,
  },
  {
    version: 3,
    savedAt: '2026-01-03T00:00:00.000Z',
    notes: null,
    revertSource: null,
  },
];

const LB_VERSIONS = [
  {
    version: 1,
    savedAt: '2026-02-01T00:00:00.000Z',
    notes: null,
    revertSource: null,
  },
];

interface CommitSnapshot {
  versionRows: string[];
  restoreLabel: string;
  restoreDisabled: boolean;
  isLoading: boolean;
}

interface HostProps {
  isOpen: boolean;
  tabId: string;
  libraryId: string;
  unitName: string;
  currentVersion: number;
  onClose: () => void;
  onRestoreDraft: (version: number) => Promise<void>;
  onOpenCommit?: () => void;
}

function captureCommitSnapshot(): CommitSnapshot {
  const versionRows = screen
    .queryAllByRole('button')
    .filter((button) => /^v\d+/.test(button.textContent?.trim() ?? ''))
    .map((button) => button.textContent?.trim().match(/^v\d+/)?.[0] ?? '');
  const restoreButton = screen.getByRole('button', {
    name: /Restore v.+ into Draft/i,
  }) as HTMLButtonElement;
  return {
    versionRows,
    restoreLabel: restoreButton.textContent?.trim() ?? '',
    restoreDisabled: restoreButton.disabled,
    isLoading: Boolean(screen.queryByText(/Loading\.\.\./i)),
  };
}

function SavedHistoryHost({
  isOpen,
  tabId,
  libraryId,
  unitName,
  currentVersion,
  onClose,
  onRestoreDraft,
  onOpenCommit,
}: HostProps): React.ReactElement {
  useLayoutEffect(() => {
    if (!isOpen) return;
    onOpenCommit?.();
  });

  return (
    <SavedHistoryDialog
      isOpen={isOpen}
      tabId={tabId}
      libraryId={libraryId}
      unitName={unitName}
      currentVersion={currentVersion}
      onClose={onClose}
      onRestoreDraft={onRestoreDraft}
    />
  );
}

/** Lets the answered requests reach the page. No clock: a wait of one second
 * ran out on a busy runner. */
const settle = () => act(async () => undefined);

describe('SavedHistoryDialog session keying', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(customUnitApiService.getVersionHistory)
      .mockImplementation(async (unitId) =>
        unitId === 'LA' ? LA_VERSIONS : LB_VERSIONS,
      );
    jest
      .mocked(customUnitApiService.getVersion)
      .mockImplementation(async (unitId, version) => ({
        version,
        savedAt: '2026-01-01T00:00:00.000Z',
        notes: null,
        revertSource: null,
        data: {
          id: unitId,
          unitType: 'BattleMech',
          chassis: unitId === 'LA' ? 'Atlas' : 'Locust',
          variant: unitId === 'LA' ? 'AS7-D' : 'LCT-1V',
          tonnage: unitId === 'LA' ? 100 : 20,
          techBase: 'INNER_SPHERE',
          era: 'Succession Wars',
        },
      }));
  });

  it('starts fresh with no previous rows and Restore disabled in the first open commit for another unit', async () => {
    const onClose = jest.fn();
    const onRestoreDraft = jest.fn().mockResolvedValue(undefined);
    const lbCommits: CommitSnapshot[] = [];

    const view = render(
      <SavedHistoryHost
        isOpen={false}
        tabId=""
        libraryId=""
        unitName=""
        currentVersion={0}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    view.rerender(
      <SavedHistoryHost
        isOpen
        tabId="tab-a"
        libraryId="LA"
        unitName="Atlas AS7-D"
        currentVersion={3}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    await settle();
    const v2Row = screen.getByRole('button', { name: /^v2\b/ });
    fireEvent.click(v2Row);
    await settle();
    expect(screen.getByText('Version 2 Details')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restore v2 into Draft' }),
    ).toBeEnabled();

    view.rerender(
      <SavedHistoryHost
        isOpen={false}
        tabId=""
        libraryId=""
        unitName=""
        currentVersion={0}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    view.rerender(
      <SavedHistoryHost
        isOpen
        tabId="tab-b"
        libraryId="LB"
        unitName="Locust LCT-1V"
        currentVersion={1}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
        onOpenCommit={() => {
          lbCommits.push(captureCommitSnapshot());
        }}
      />,
    );

    expect(lbCommits[0]).toEqual({
      versionRows: [],
      restoreLabel: 'Restore v? into Draft',
      restoreDisabled: true,
      isLoading: true,
    });

    await settle();
    expect(screen.getByRole('button', { name: /^v1\b/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^v2\b/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restore v? into Draft' }),
    ).toBeDisabled();
  });

  it('does not call onRestoreDraft if Restore is clicked in the first open commit for another unit', async () => {
    const onClose = jest.fn();
    const onRestoreDraft = jest.fn().mockResolvedValue(undefined);
    let clickOnFirstCommit = false;

    const view = render(
      <SavedHistoryHost
        isOpen={false}
        tabId=""
        libraryId=""
        unitName=""
        currentVersion={0}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    view.rerender(
      <SavedHistoryHost
        isOpen
        tabId="tab-a"
        libraryId="LA"
        unitName="Atlas AS7-D"
        currentVersion={3}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^v2\b/ }));
    await settle();
    expect(screen.getByText('Version 2 Details')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restore v2 into Draft' }),
    ).toBeEnabled();

    view.rerender(
      <SavedHistoryHost
        isOpen={false}
        tabId=""
        libraryId=""
        unitName=""
        currentVersion={0}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    clickOnFirstCommit = true;
    view.rerender(
      <SavedHistoryHost
        isOpen
        tabId="tab-b"
        libraryId="LB"
        unitName="Locust LCT-1V"
        currentVersion={1}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
        onOpenCommit={() => {
          if (!clickOnFirstCommit) return;
          clickOnFirstCommit = false;
          const restoreButton = screen.getByRole('button', {
            name: /Restore v.+ into Draft/i,
          }) as HTMLButtonElement;
          restoreButton.click();
        }}
      />,
    );

    await settle();
    expect(screen.getByRole('button', { name: /^v1\b/ })).toBeInTheDocument();
    expect(onRestoreDraft).not.toHaveBeenCalled();
  });

  it('remounts fresh when reopened for the same unit or switched to another tab with the same library id', async () => {
    const onClose = jest.fn();
    const onRestoreDraft = jest.fn().mockResolvedValue(undefined);
    const reopenCommits: CommitSnapshot[] = [];
    const tabSwitchCommits: CommitSnapshot[] = [];

    const view = render(
      <SavedHistoryHost
        isOpen
        tabId="tab-a"
        libraryId="LA"
        unitName="Atlas AS7-D"
        currentVersion={3}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^v2\b/ }));
    await settle();
    expect(screen.getByText('Version 2 Details')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restore v2 into Draft' }),
    ).toBeEnabled();

    // Closing while keeping the same tabId/libraryId props must still clear state on reopen.
    view.rerender(
      <SavedHistoryHost
        isOpen={false}
        tabId="tab-a"
        libraryId="LA"
        unitName="Atlas AS7-D"
        currentVersion={3}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
      />,
    );

    view.rerender(
      <SavedHistoryHost
        isOpen
        tabId="tab-a"
        libraryId="LA"
        unitName="Atlas AS7-D"
        currentVersion={3}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
        onOpenCommit={() => {
          reopenCommits.push(captureCommitSnapshot());
        }}
      />,
    );

    expect(reopenCommits[0]).toEqual({
      versionRows: [],
      restoreLabel: 'Restore v? into Draft',
      restoreDisabled: true,
      isLoading: true,
    });

    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^v2\b/ }));
    await settle();
    expect(screen.getByText('Version 2 Details')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restore v2 into Draft' }),
    ).toBeEnabled();

    // Switching tabs that share the same libraryId while open must also remount fresh.
    view.rerender(
      <SavedHistoryHost
        isOpen
        tabId="tab-b"
        libraryId="LA"
        unitName="Atlas AS7-D"
        currentVersion={3}
        onClose={onClose}
        onRestoreDraft={onRestoreDraft}
        onOpenCommit={() => {
          tabSwitchCommits.push(captureCommitSnapshot());
        }}
      />,
    );

    expect(tabSwitchCommits[0]).toEqual({
      versionRows: [],
      restoreLabel: 'Restore v? into Draft',
      restoreDisabled: true,
      isLoading: true,
    });

    await settle();
    expect(screen.getByRole('button', { name: /^v1\b/ })).toBeInTheDocument();
  });
});
