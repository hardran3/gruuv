/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo } from 'react';
import { Info } from 'lucide-react';
import { UploadQueueItem, Track } from '../types';

interface UploadSuccessItemProps {
  item: UploadQueueItem;
  onShowReport: (track: Track) => void;
}

const UploadSuccessItem = memo(function UploadSuccessItem({ 
  item, 
  onShowReport 
}: UploadSuccessItemProps) {
  return (
    <div className="bg-[#16161E] border border-white/5 rounded-2xl p-4 flex items-center gap-4 group relative">
      <img 
        src={item.resultTrack?.image || item.coverUrl || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&auto=format&fit=crop&q=60'} 
        className="w-16 h-16 rounded-xl object-cover"
        alt=""
      />
      <div className="truncate flex-1">
        <h4 className="font-bold text-white truncate">{item.title}</h4>
        <p className="text-xs text-orange-400 font-bold truncate">{item.artist}</p>
        <p className="text-[10px] text-zinc-500 font-mono mt-1 uppercase tracking-wider">{item.album}</p>
      </div>
      
      {/* Info Report Button */}
      {item.resultTrack && (
        <button
          onClick={() => onShowReport(item.resultTrack!)}
          className="p-2 text-zinc-500 hover:text-white hover:bg-white/5 rounded-lg transition-all cursor-pointer border-none bg-transparent"
          title="View verification report"
        >
          <Info className="w-4 h-4" />
        </button>
      )}
    </div>
  );
});

export default UploadSuccessItem;
