/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Play, Pause, Trash2, X, EyeOff, GripVertical, Award, Save, MoreVertical, Tag, Radio } from 'lucide-react';
import { Track } from '../types';
import { Reorder, useDragControls } from 'motion/react';
import React, { useState, useRef } from 'react';

interface QueueDrawerProps {
  queue: Track[];
  currentIndex: number;
  onTrackSelectByIndex: (index: number) => void;
  onRemoveFromQueue: (index: number) => void;
  onReorderQueue: (newQueue: Track[]) => void;
  onClearQueue: () => void;
  onSaveQueueAsPlaylist: () => void;
  onClose: () => void;
  onViewMetadata?: (track: Track) => void;
  isPlaying: boolean;
  isLive?: boolean;
  onToggleLive?: () => void;
  canGoLive?: boolean;
}

function QueueItem({ 
  track, 
  idx, 
  isActive, 
  onTrackSelectByIndex, 
  onRemoveFromQueue,
  onViewMetadata
}: { 
  track: Track; 
  idx: number; 
  isActive: boolean; 
  onTrackSelectByIndex: (idx: number) => void; 
  onRemoveFromQueue: (idx: number) => void;
  onViewMetadata?: (track: Track) => void;
  key?: string | number;
}) {
  const dragControls = useDragControls();
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    if (showMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showMenu]);

  return (
    <Reorder.Item
      value={track}
      dragListener={false}
      dragControls={dragControls}
      className={`flex items-center justify-between p-2 rounded-xl group border ${
        isActive 
          ? 'bg-orange-500/10 border-orange-500/30 text-white' 
          : 'border-transparent hover:bg-zinc-800/20'
      }`}
      whileDrag={{ 
        scale: 1.03, 
        backgroundColor: 'rgba(28, 28, 38, 0.95)',
        borderColor: 'rgba(249, 115, 22, 0.5)',
        boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.5), 0 8px 10px -6px rgb(0 0 0 / 0.5)',
        zIndex: 100
      }}
      transition={{ type: "spring", stiffness: 500, damping: 30, mass: 1 }}
      id={`queue-item-row-${idx}`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div 
          onPointerDown={(e) => dragControls.start(e)}
          className="cursor-grab active:cursor-grabbing p-1.5 -ml-1.5 hover:bg-white/5 rounded-lg transition-colors shrink-0"
        >
          <GripVertical className="w-4 h-4 text-zinc-500" />
        </div>
        
        <div 
          onClick={() => onTrackSelectByIndex(idx)}
          className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer"
        >
          <img
            src={track.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60'}
            alt={track.title}
            className="w-10 h-10 object-cover rounded border border-white/5 flex-shrink-0"
            referrerPolicy="no-referrer"
          />
          
          <div className="truncate text-left flex-1 min-w-0">
            <p className={`text-xs font-semibold truncate ${isActive ? 'text-orange-400 font-extrabold' : 'text-zinc-100'}`}>
              {track.title}
            </p>
            <p className="text-[10px] text-zinc-400 truncate mt-0.5">{track.artist}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <span className="text-[10px] text-zinc-500 font-mono group-hover:hidden mr-1">
          {Math.floor(track.duration / 60)}:{(track.duration % 60) < 10 ? '0' : ''}{Math.floor(track.duration % 60)}
        </span>
        
        {/* Track Options */}
        <div className="relative hidden group-hover:flex" ref={menuRef}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(!showMenu);
            }}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer border-none bg-transparent ${
              showMenu ? 'text-white bg-white/10' : 'text-zinc-500 hover:text-white hover:bg-white/5'
            }`}
            title="Track options"
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {showMenu && (
            <div className="absolute right-0 bottom-full mb-2 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 z-50 text-left animate-in fade-in slide-in-from-bottom-1">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (onViewMetadata) onViewMetadata(track);
                  setShowMenu(false);
                }}
                className="w-full px-3 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent font-medium"
              >
                <Tag className="w-3.5 h-3.5 text-zinc-500" />
                Track Info & Metadata
              </button>
            </div>
          )}
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemoveFromQueue(idx);
          }}
          className="hidden group-hover:flex text-zinc-500 hover:text-rose-400 hover:bg-[#1a111a] p-1.5 rounded-lg transition-colors cursor-pointer border-none bg-transparent"
          title="Remove from queue"
          id={`queue-remove-item-${idx}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </Reorder.Item>
  );
}

export default function QueueDrawer({ 
  queue, 
  currentIndex, 
  onTrackSelectByIndex, 
  onRemoveFromQueue, 
  onReorderQueue, 
  onClearQueue, 
  onSaveQueueAsPlaylist, 
  onClose,
  onViewMetadata,
  isPlaying,
  isLive,
  onToggleLive,
  canGoLive
}: QueueDrawerProps) {

  return (
    <div className="fixed bottom-24 right-4 sm:right-6 w-[calc(100vw-32px)] sm:w-96 bg-[#16161E] border border-white/10 rounded-2xl shadow-2xl flex flex-col max-h-[440px] sm:max-h-[480px] z-50 text-left overflow-hidden select-none">
      {/* Drawer Header */}
      <div className="p-4 border-b border-white/5 bg-[#12121A] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-orange-400" />
          <h4 className="font-display font-semibold text-sm text-white">Play Queue</h4>
          <span className="font-mono text-[10px] bg-zinc-800 text-zinc-400 px-1.5 py-0.5 rounded">
            {queue.length} Tracks
          </span>
          {canGoLive && (
            <button
              onClick={onToggleLive}
              className={`ml-2 px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-tighter transition-all flex items-center gap-1.5 border ${
                isLive 
                  ? 'bg-orange-500 text-white border-orange-400 shadow-[0_0_10px_rgba(249,115,22,0.5)] animate-pulse' 
                  : 'bg-black/20 text-zinc-500 border-white/5 hover:text-orange-400 hover:border-orange-500/20'
              }`}
            >
              <Radio className={`w-2.5 h-2.5 ${isLive ? 'text-white' : ''}`} />
              {isLive ? 'LIVE' : 'GO LIVE'}
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {queue.length > 0 && (
            <>
              <button
                onClick={onSaveQueueAsPlaylist}
                className="p-1.5 text-zinc-400 hover:text-orange-400 hover:bg-orange-500/10 rounded-lg transition-all cursor-pointer"
                title="Save Queue as Playlist"
                id="queue-save-as-playlist"
              >
                <Save className="w-4 h-4" />
              </button>
              <button
                onClick={onClearQueue}
                className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-lg hover:text-rose-300 transition-all cursor-pointer font-mono"
                id="queue-clear-all"
              >
                Clear
              </button>
            </>
          )}
          <button
            onClick={onClose}
            className="text-zinc-500 hover:text-white p-1 rounded hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Queue Body */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5 custom-scrollbar">
        {queue.length === 0 ? (
          <div className="py-20 text-center flex flex-col items-center justify-center space-y-2">
            <EyeOff className="w-8 h-8 text-zinc-600" />
            <p className="text-xs text-zinc-500 font-mono">Queue is empty</p>
            <p className="text-[10px] text-zinc-600 max-w-[200px]">Add songs from Explore or Community Feed!</p>
          </div>
        ) : (
          <Reorder.Group axis="y" values={queue} onReorder={onReorderQueue} className="space-y-1">
            {queue.map((track, idx) => (
              <QueueItem 
                key={track.id}
                track={track}
                idx={idx}
                isActive={idx === currentIndex}
                onTrackSelectByIndex={onTrackSelectByIndex}
                onRemoveFromQueue={onRemoveFromQueue}
                onViewMetadata={onViewMetadata}
              />
            ))}
          </Reorder.Group>
        )}
      </div>
    </div>
  );
}
