/**
 * The campaign page shell for page suites: the live campaign store, a plain
 * frame, and the action error as text.
 */
export function campaignPageShellMock() {
  return {
    useCampaignPageShell: () => {
      const store = jest
        .requireActual('@/stores/campaign/useCampaignStore')
        .useCampaignStore();
      return { campaign: store().campaign, store, isClient: true };
    },
    useCampaignLoadStatus: () => ({}),
    renderPendingCampaignPage: () => null,
    getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
    CampaignPageFrameFromShell: ({ children }: React.PropsWithChildren) => (
      <div>{children}</div>
    ),
    CampaignCommandBody: ({
      actionError,
      children,
    }: React.PropsWithChildren<{ actionError?: string | null }>) => (
      <>
        {actionError && <p data-testid="action-error">{actionError}</p>}
        {children}
      </>
    ),
  };
}
