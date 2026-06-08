/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { DEFAULT_ALBUM_ART } from '../utils/nostr';

interface AlbumArtProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'key'> {
  src?: string;
  className?: string;
  alt?: string;
  key?: string | number;
}

const STALE_ART_ID = '1514525253161-7a46d19cd819';

const getProcessedSrc = (src?: string) => {
  if (!src || src.includes(STALE_ART_ID) || src.startsWith('blob:')) {
    return DEFAULT_ALBUM_ART;
  }
  return src;
};

/**
 * AlbumArt handles resilient artwork rendering.
 * It automatically falls back to the DEFAULT_ALBUM_ART SVG if:
 * 1. src is missing, empty, a local blob, or the stale Unsplash URL.
 * 2. The image fails to load (onError)
 * 
 * Optimized to prevent flickering by calculating initial source synchronously.
 */
export default function AlbumArt({ src, className = "", alt = "", ...props }: AlbumArtProps) {
  // Synchronous initialization to prevent the "SVG flicker" on every mount
  const [imgSrc, setImgSrc] = useState<string>(() => getProcessedSrc(src));
  const [hasError, setHasError] = useState(false);

  // Sync state if the src prop changes
  useEffect(() => {
    const nextSrc = getProcessedSrc(src);
    setImgSrc(nextSrc);
    setHasError(false);
  }, [src]);

  const handleError = () => {
    if (!hasError && imgSrc !== DEFAULT_ALBUM_ART) {
      setImgSrc(DEFAULT_ALBUM_ART);
      setHasError(true);
    }
  };

  return (
    <img 
      src={imgSrc} 
      alt={alt}
      className={className}
      onError={handleError}
      referrerPolicy="no-referrer"
      {...props}
    />
  );
}
