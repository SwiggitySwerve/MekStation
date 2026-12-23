import type { ICapitalShipView } from './capitalShipView';

const openViews = new Map<string, ICapitalShipView>();

/** Keep an opened view for its editor tab. */
export function registerCapitalShipView(
  view: ICapitalShipView,
): ICapitalShipView {
  openViews.set(view.id, view);
  return view;
}

export function getCapitalShipView(id: string): ICapitalShipView | undefined {
  return openViews.get(id);
}

/** A view exists only for the lifetime of its tab. */
export function releaseCapitalShipView(id: string): void {
  openViews.delete(id);
}
