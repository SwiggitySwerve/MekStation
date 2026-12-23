/**
 * The library list holds almost ten thousand units. Building every row takes
 * seconds, so rows are built in groups, when the list scrolls near them.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

const ROWS_PER_GROUP = 100;

/** Groups this close to the visible part of the list are built, in pixels. */
const BUILD_MARGIN = 2000;

export interface LibraryRowGroup<T> {
  readonly index: number;
  /** Position of the group's first row in the whole list. */
  readonly start: number;
  readonly rows: readonly T[];
  /** False while a blank row of the same height stands in for the rows. */
  readonly isBuilt: boolean;
}

/**
 * Splits `rows` into groups. The first and last group are always built, so
 * Tab enters the list at its real ends. A group stays built once it was near
 * the visible part of `list`. Without IntersectionObserver all are built.
 *
 * Attach `bodyRef` to the element that holds the rows and set
 * `data-row-group` to the group's index on each stand-in row.
 */
export function useLibraryRowGroups<T>(
  rows: readonly T[],
  list: RefObject<HTMLElement | null>,
): {
  bodyRef: RefObject<HTMLTableSectionElement | null>;
  groups: readonly LibraryRowGroup<T>[];
  /** Average height of the rows in the first group. */
  rowHeight: number;
} {
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const [reached, setReached] = useState<ReadonlySet<number>>(new Set());
  const [rowHeight, setRowHeight] = useState(0);
  const firstGroupRows = Math.min(rows.length, ROWS_PER_GROUP);

  const measure = useCallback(() => {
    const body = bodyRef.current;
    const last = body?.children[firstGroupRows - 1];
    if (!body || !last) return;
    const top = body.getBoundingClientRect().top;
    setRowHeight((last.getBoundingClientRect().bottom - top) / firstGroupRows);
  }, [firstGroupRows]);

  useLayoutEffect(measure, [measure, rows]);

  useEffect(() => {
    if (!bodyRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(bodyRef.current);
    return () => observer.disconnect();
  }, [measure]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const near = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) =>
            Number((entry.target as HTMLElement).dataset.rowGroup),
          );
        if (near.length > 0)
          setReached((before) => new Set([...before, ...near]));
      },
      { root: list.current, rootMargin: `${BUILD_MARGIN}px 0px` },
    );
    for (const standIn of Array.from(
      body.querySelectorAll(':scope > [data-row-group]'),
    ))
      observer.observe(standIn);
    return () => observer.disconnect();
  }, [list, rows, reached]);

  const buildAll = typeof IntersectionObserver === 'undefined';
  const count = Math.ceil(rows.length / ROWS_PER_GROUP);
  const groups = Array.from({ length: count }, (_, index) => {
    const start = index * ROWS_PER_GROUP;
    return {
      index,
      start,
      rows: rows.slice(start, start + ROWS_PER_GROUP),
      isBuilt:
        buildAll || index === 0 || index === count - 1 || reached.has(index),
    };
  });
  return { bodyRef, groups, rowHeight };
}

/** Rough width of a text, in tenths of the font size. */
function roughWidth(text: string): number {
  let width = 0;
  for (const letter of text) {
    if (/[mw]/i.test(letter)) width += 9;
    else if (/[A-Z&%]/.test(letter)) width += 7;
    else if (/[fijlrtI'().,;:!|/ -]/.test(letter)) width += 3;
    else width += 5.5;
  }
  return width;
}

interface TextSize {
  /** The text with every digit as 0: digits are equally wide. */
  readonly shape: string;
  readonly width: number;
  /** The widest part that a line break cannot split. */
  readonly word: string;
  readonly wordWidth: number;
}

/** Sizes by text. The library repeats a few thousand texts on every search. */
const textSizes = new Map<string, TextSize>();

function textSize(text: string): TextSize {
  let size = textSizes.get(text);
  if (!size) {
    let word = '';
    let wordWidth = 0;
    const shape = text.replace(/\d/g, '0');
    for (const part of shape.split(/[\s-]+/)) {
      const width = roughWidth(part);
      if (width > wordWidth) {
        word = part;
        wordWidth = width;
      }
    }
    size = { shape, width: roughWidth(shape), word, wordWidth };
    textSizes.set(text, size);
  }
  return size;
}

/** The estimate is rough, so this many of the widest texts are kept. */
const WIDEST_TEXTS = 12;

/**
 * The rows that can set a column's width: those with the widest texts, and
 * with the widest single words, in any of `columns`.
 */
export function rowsWithWidestTexts<T>(
  rows: readonly T[],
  columns: readonly ((row: T) => string)[],
): T[] {
  const found = new Set<T>();
  for (const textOf of columns) {
    const rowOfText = new Map<string, T>();
    for (const row of rows) rowOfText.set(textSize(textOf(row)).shape, row);
    const rowOfWord = new Map<string, T>();
    for (const [text, row] of Array.from(rowOfText))
      rowOfWord.set(textSize(text).word, row);

    const keepWidest = (
      rowOf: ReadonlyMap<string, T>,
      widthOf: (text: string) => number,
    ): void => {
      Array.from(rowOf)
        .map(([text, row]) => ({ row, width: widthOf(text) }))
        .sort((a, b) => b.width - a.width)
        .slice(0, WIDEST_TEXTS)
        .forEach(({ row }) => found.add(row));
    };
    keepWidest(rowOfText, (text) => textSize(text).width);
    keepWidest(rowOfWord, (word) => textSize(word).width);
  }
  return Array.from(found);
}
