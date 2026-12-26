import { useMemo } from 'react';
import { encode } from 'uqr';

/** Empty rings a scanner needs around the code. */
const QUIET = 4;

/**
 * `text` as a picture code (QR) a phone's camera opens. Always black on white:
 * many cameras do not read a light code on a dark page.
 */
export function PictureCode({
  text,
  label,
}: {
  readonly text: string;
  readonly label: string;
}): React.ReactElement {
  const { size, path } = useMemo(() => {
    const code = encode(text, { ecc: 'M', border: QUIET });
    const dots = code.data.flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
    );
    return { size: code.size, path: dots.join('') };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="h-44 w-44 shrink-0 rounded sm:h-28 sm:w-28"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
