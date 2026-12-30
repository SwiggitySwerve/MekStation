/** Pre-rendered in the studio camera. No gallery-wide mesh requests.
 */
import Image from 'next/image';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { assetUrl, type IMiniatureAsset } from './pack';

/** A thumbnail that cannot load becomes a neutral placeholder. The image is
 * decorative, so the surrounding control keeps its own accessible name. */
export function ModelThumbnail({
  asset,
  className,
  onUnavailable,
}: {
  readonly asset: IMiniatureAsset;
  readonly className: string;
  /** Receives the URL that failed. */
  readonly onUnavailable?: (src: string) => void;
}): React.ReactElement {
  const src = assetUrl(asset, 'thumbnail');
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    if (failed !== src) return;
    const retry = () => setFailed(undefined);
    window.addEventListener('mekstation:previews-ready', retry);
    return () => window.removeEventListener('mekstation:previews-ready', retry);
  }, [failed, src]);
  if (failed === src)
    return (
      <span
        aria-hidden="true"
        data-thumbnail="unavailable"
        className={
          'bg-tactical-surface-raised text-tactical-text-secondary rounded-control grid place-items-center ' +
          className
        }
      >
        <AppIcon name="mech" />
      </span>
    );
  return (
    <Image
      unoptimized
      alt=""
      loading="lazy"
      decoding="async"
      width={224}
      height={224}
      src={src}
      onError={() => {
        setFailed(src);
        onUnavailable?.(src);
      }}
      className={'object-contain ' + className}
    />
  );
}

/** A failed thumbnail may be a flaky connection. The first failure of a page
 * visit asks for the same URL once, uncached; only a 404 counts as missing.
 * Nothing waits on or retries this request, and it ends with the visit. */
export function useThumbnailFileCheck(): readonly [
  boolean,
  (src: string) => void,
] {
  const [missing, setMissing] = useState(false);
  const visit = useRef<AbortController | null>(null);
  const checked = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    visit.current = controller;
    window.addEventListener(
      'mekstation:previews-ready',
      () => {
        checked.current = false;
        setMissing(false);
      },
      { signal: controller.signal },
    );
    return () => controller.abort();
  }, []);
  const check = useCallback((src: string) => {
    const signal = visit.current?.signal;
    if (checked.current || !signal || signal.aborted) return;
    checked.current = true;
    void Promise.resolve()
      .then(() => fetch(src, { cache: 'no-store', signal }))
      .then(
        (response) => {
          if (response.status === 404 && !signal.aborted) setMissing(true);
          // Only the status is read. An unread body keeps the request in
          // flight, so let it go.
          void response.body?.cancel().catch(() => undefined);
        },
        () => undefined,
      );
  }, []);
  return [missing, check];
}
