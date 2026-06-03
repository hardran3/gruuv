/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Users } from 'lucide-react';

interface ArtistCollageProps {
  images: string[];
  artistName: string;
  className?: string;
}

export default function ArtistCollage({ images, artistName, className = "" }: ArtistCollageProps) {
  // If no images are available, show the default user icon
  if (!images || images.length === 0) {
    return (
      <div className={`${className} bg-gradient-to-br from-[#20202A] to-[#12121A] flex items-center justify-center border border-white/5 shadow-inner`}>
        <Users className="w-1/2 h-1/2 text-zinc-600 group-hover:text-orange-500 transition-colors" />
      </div>
    );
  }

  const count = images.length;

  if (count === 1) {
    return (
      <div className={`${className} bg-[#12121A] border border-white/5 shadow-inner overflow-hidden`}>
        <img 
          src={images[0]} 
          alt={artistName} 
          className="w-full h-full object-cover" 
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }

  if (count === 2) {
    return (
      <div className={`${className} grid grid-cols-2 bg-[#12121A] border border-white/5 shadow-inner overflow-hidden`}>
        {images.map((img, i) => (
          <img 
            key={i}
            src={img} 
            alt={`${artistName} ${i}`} 
            className="w-full h-full object-cover border-r border-zinc-900 last:border-r-0" 
            referrerPolicy="no-referrer"
          />
        ))}
      </div>
    );
  }

  if (count === 3) {
    return (
      <div className={`${className} grid grid-cols-2 grid-rows-2 bg-[#12121A] border border-white/5 shadow-inner overflow-hidden`}>
        <img 
          src={images[0]} 
          alt={artistName} 
          className="col-span-1 row-span-2 w-full h-full object-cover border-r border-zinc-900" 
          referrerPolicy="no-referrer"
        />
        <img 
          src={images[1]} 
          alt={artistName} 
          className="col-span-1 row-span-1 w-full h-full object-cover border-b border-zinc-900" 
          referrerPolicy="no-referrer"
        />
        <img 
          src={images[2]} 
          alt={artistName} 
          className="col-span-1 row-span-1 w-full h-full object-cover" 
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }

  // 4 or more images: 2x2 grid
  return (
    <div className={`${className} grid grid-cols-2 grid-rows-2 bg-[#12121A] border border-white/5 shadow-inner overflow-hidden`}>
      {images.slice(0, 4).map((img, i) => (
        <img 
          key={i}
          src={img}
          alt={`${artistName} artwork ${i + 1}`}
          className="w-full h-full object-cover border-[0.5px] border-zinc-900"
          referrerPolicy="no-referrer"
        />
      ))}
    </div>
  );
}
