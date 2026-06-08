/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo } from 'react';
import { 
  Music, 
  AlertTriangle, 
  Loader, 
  CheckCircle, 
  Check, 
  Trash2 
} from 'lucide-react';
import AlbumArt from '../AlbumArt';
import { UploadQueueItem } from '../../types';

interface UploadQueueItemRowProps {
  item: UploadQueueItem;
  idx: number;
  isSelected: boolean;
  globalStatus: string;
  onSelect: (idx: number) => void;
  onRemove: (idx: number) => void;
}

export const UploadQueueItemRow = memo(function UploadQueueItemRow({
  item,
  idx,
  isSelected,
  globalStatus,
  onSelect,
  onRemove
}: UploadQueueItemRowProps) {
  const isFlac = item.file.name.toLowerCase().endsWith('.flac') || item.file.type === 'audio/flac';
  const hasCompanion = !!item.companion;

  return (
    <div style={{ height: '72px' }} className="w-full pb-2 animate-fade-in">
      <div
        onClick={() => globalStatus === 'idle' && onSelect(idx)}
        className={`h-[64px] flex items-center px-3 rounded-xl border transition-all cursor-pointer group relative ${
          isSelected 
            ? 'bg-orange-500/10 border-orange-500/50' 
            : 'bg-[#20202A] border-white/5 hover:border-white/10'
        }`}
      >
        <div className="flex items-center gap-3 w-full">
          <div className="w-10 h-10 rounded-lg bg-black/20 border border-white/5 overflow-hidden shrink-0 relative flex items-center justify-center">
            {item.coverUrl ? (
              <AlbumArt src={item.coverUrl} className="w-full h-full object-cover" />
            ) : (
              <Music className={`w-5 h-5 ${isSelected ? 'text-orange-400' : 'text-zinc-700'}`} />
            )}
            
            {/* Status Overlay */}
            {(item.status !== 'pending' || (item.companion && item.companion.status !== 'pending')) && (
              <div className={`absolute inset-0 flex items-center justify-center ${
                item.status === 'success' ? 'bg-black/20' : 'bg-black/40'
              }`}>
                {(item.status === 'err' || item.companion?.status === 'err') ? (
                  <AlertTriangle className="w-5 h-5 text-rose-500 shadow-sm" />
                ) : 
                ((item.status === 'hashing' || item.status === 'uploading' || item.status === 'publishing') || 
                 (item.companion && (item.companion.status === 'hashing' || item.companion.status === 'uploading' || item.companion.status === 'publishing'))) ? (
                  <Loader className="w-5 h-5 text-orange-500 animate-spin shadow-sm" />
                ) : 
                (item.status === 'success' && (!item.companion || item.companion.status === 'success')) ? (
                  <CheckCircle className="w-5 h-5 text-emerald-500 shadow-sm" />
                ) : null}
              </div>
            )}
          </div>
          <div className="flex-1 text-left min-w-0 py-1">
            <p className="text-xs font-bold text-zinc-100 truncate leading-tight">{item.title || item.file.name}</p>
            <p className="text-[10px] text-zinc-500 font-mono truncate leading-tight mt-0.5">{item.artist}</p>
            <div className="flex items-center gap-2 mt-1">
              <div className="flex gap-1 shrink-0">
                {isFlac && (
                  <span className="text-[7px] font-black px-1 rounded bg-orange-500/10 text-orange-500 border border-orange-500/20 flex items-center gap-0.5">
                    FLAC
                    {(item.message === 'Reused file' || item.message === 'Already in library' || item.status === 'success') && (
                      <Check className="w-2 h-2" />
                    )}
                  </span>
                )}
                {hasCompanion && (
                  <span className={`text-[7px] font-black px-1 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center gap-0.5 ${item.companion?.status === 'encoding' ? 'animate-pulse' : ''}`}>
                    MP3
                    {(item.companion?.message === 'Reused' || item.companion?.message === 'Already in library' || item.companion?.status === 'success') && (
                      <Check className="w-2 h-2" />
                    )}
                  </span>
                )}
              </div>
              
              {(item.message || item.companion?.message) && (
                <div className="flex gap-1">
                  {item.message && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[8px] font-black uppercase tracking-wider shrink-0">
                      {item.message === 'Already in library' ? 'In Library' : 'Reused'}
                    </span>
                  )}
                  {item.companion?.message && item.companion.message !== item.message && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[8px] font-black uppercase tracking-wider shrink-0">
                      MP3: {item.companion.message === 'Already in library' ? 'In Library' : 'Reused'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {globalStatus === 'idle' && (
            <button
              onClick={(e) => { e.stopPropagation(); onRemove(idx); }}
              className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-rose-500/10 hover:text-rose-500 rounded transition-all border-none bg-transparent shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        
        {/* Dual Progress Bars - Pinned to bottom, extremely thin */}
        <div className="absolute bottom-0 left-0 right-0 flex flex-col gap-[1px]">
          {(item.status === 'uploading' || item.status === 'hashing') && (
            <div 
              className={`h-[1px] transition-all duration-300 ${item.status === 'hashing' ? 'bg-emerald-500/50' : 'bg-orange-500'}`} 
              style={{ width: `${item.progress || 0}%` }} 
            />
          )}
          {item.companion && (item.companion.status === 'uploading' || item.companion.status === 'hashing' || item.companion.status === 'encoding') && (
            <div 
              className={`h-[1px] transition-all duration-300 ${item.companion.status === 'encoding' ? 'bg-amber-500/50' : item.companion.status === 'hashing' ? 'bg-emerald-500/50' : 'bg-orange-500'}`} 
              style={{ width: `${item.companion.progress || 0}%` }} 
            />
          )}
        </div>
      </div>
    </div>
  );
});
