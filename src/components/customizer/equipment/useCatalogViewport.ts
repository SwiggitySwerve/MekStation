import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
} from 'react';

import type { EquipmentBrowserState } from '@/hooks/useEquipmentBrowser';

import { hasContentBelow } from '../shared/scrollOverflow';
import {
  getRowFillPadding,
  getWholeRowListHeight,
} from './EquipmentBrowser.model';

interface ICatalogPosition {
  selectedId: string | null;
  scrollTop: number;
}

const positions = new WeakMap<object, ICatalogPosition>();

function catalogPosition(owner?: object): ICatalogPosition {
  const saved = owner && positions.get(owner);
  if (saved) return saved;
  const position = { selectedId: null, scrollTop: 0 };
  if (owner) positions.set(owner, position);
  return position;
}

/** @spec openspec/specs/equipment-browser/spec.md */
export function useCatalogViewport({
  viewOwner,
  paginatedEquipment,
  isLoading,
  error,
}: EquipmentBrowserState): {
  scrollRef: RefObject<HTMLDivElement | null>;
  hasMoreBelow: boolean;
  selectedId: string | null;
  inspect: (id: string) => void;
} {
  const position = useMemo(() => catalogPosition(viewOwner), [viewOwner]);
  const [selectedId, setSelectedId] = useState(position.selectedId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  useLayoutEffect(() => {
    setSelectedId(position.selectedId);
  }, [position]);
  useLayoutEffect(() => {
    if (!isLoading && !error && scrollRef.current) {
      scrollRef.current.scrollTop = position.scrollTop;
    }
  }, [position, isLoading, error]);
  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport || isLoading || error) return;
    const update = () => {
      position.scrollTop = viewport.scrollTop;
      setHasMoreBelow(hasContentBelow(viewport));
    };
    // End the list on a whole row on every width, so the pager (or the
    // viewport edge above it) never cuts one, and grow the rows slightly so
    // those whole rows reach the pager instead of leaving an empty band.
    const fitRows = () => {
      viewport.style.maxHeight = '';
      viewport.style.removeProperty('--catalog-row-fill');
      const contentTop =
        viewport.getBoundingClientRect().top - viewport.scrollTop;
      const rowBottoms = Array.from(
        viewport.querySelectorAll(':scope > ul > li'),
        (row) => row.getBoundingClientRect().bottom - contentTop,
      );
      const height = getWholeRowListHeight(rowBottoms, viewport.clientHeight);
      const fill = getRowFillPadding(rowBottoms, viewport.clientHeight);
      const fitting = rowBottoms.filter(
        (bottom) => bottom <= viewport.clientHeight,
      ).length;
      if (fill > 0)
        viewport.style.setProperty('--catalog-row-fill', `${fill}px`);
      // max-height is border-box: add the bottom border back.
      if (height !== null)
        viewport.style.maxHeight = `${Math.ceil(height + fitting * fill) + viewport.offsetHeight - viewport.clientHeight}px`;
      update();
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(fitRows);
    if (viewport.parentElement) observer?.observe(viewport.parentElement);
    observer?.observe(viewport);
    for (const child of Array.from(viewport.children)) observer?.observe(child);
    viewport.addEventListener('scroll', update, { passive: true });
    fitRows();
    return () => {
      observer?.disconnect();
      viewport.removeEventListener('scroll', update);
    };
  }, [paginatedEquipment, selectedId, isLoading, error, position]);

  function inspect(id: string) {
    position.selectedId = selectedId === id ? null : id;
    setSelectedId(position.selectedId);
  }

  return { scrollRef, hasMoreBelow, selectedId, inspect };
}
