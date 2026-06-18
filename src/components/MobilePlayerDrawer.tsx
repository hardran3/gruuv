/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, memo } from 'react';
import { motion } from 'motion/react';
import { 
  Play, 
  Pause, 
  SkipBack, 
  SkipForward, 
  Volume2, 
  VolumeX, 
  Repeat, 
  Shuffle, 
  Heart, 
  ListMusic, 
  PlusSquare,
  Zap,
  ChevronDown,
  Info,
  Music
} from 'lucide-react';
import AlbumArt from './AlbumArt';
import { Track, Playlist } from '../types';

interface MobilePlayerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  progress: number;
  duration: number;
  onSeek: (time: number) => void;
  volume: number;
  onVolumeChange: (val: number) => void;
  isMuted: boolean;
  onToggleMute: () => void;
  repeatMode: 'none' | 'one' | 'all';
  onToggleRepeat: () => void;
  shuffleMode: boolean;
  onToggleShuffle: () => void;
  onShowQueue: () => void;
  onLike: (trackId: string) => void;
  playlists: Playlist[];
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onZapClick: (track: Track) => void;
  onViewMetadata?: (track: Track) => void;
  queueLength: number;
  userPubkey?: string;
  isLiked: boolean;
  likesCount?: number;
  isLoading: boolean;
  isGuest: boolean;
}

const MobilePlayerDrawer = memo(function MobilePlayerDrawerComponent({
  isOpen,
  onClose,
  currentTrack,
  isPlaying,
  onTogglePlay,
  onNext,
  onPrevious,
  progress,
  duration,
  onSeek,
  volume,
  onVolumeChange,
  isMuted,
  onToggleMute,
  repeatMode,
  onToggleRepeat,
  shuffleMode,
  onToggleShuffle,
  onShowQueue,
  onLike,
  playlists,
  onAddTrackToPlaylist,
  onZapClick,
  onViewMetadata,
  queueLength,
  userPubkey,
  isLiked,
  likesCount = 0,
  isLoading,
  isGuest
}: MobilePlayerDrawerProps) {
  const [showPlaylistMenu, setShowPlaylistMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowPlaylistMenu(false);
      }
    };
    if (showPlaylistMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPlaylistMenu]);

  const userPlaylists = playlists.filter(
    p => p.creator === userPubkey || p.creator === 'Local User'
  );

  const formatTime = (time: number) => {
    if (isNaN(time) || !time) return '0:00';
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ translateY: '100%' }}
      animate={{ translateY: 0 }}
      exit={{ translateY: '100%' }}
      transition={{ type: 'spring', damping: 25, stiffness: 220 }}
      className="fixed inset-0 z-[100] bg-[#0F0F13] flex flex-col justify-between select-none overflow-hidden pb-[env(safe-area-inset-bottom)]"
    >
      {/* Blurred artwork ambient background */}
      <div className="absolute inset-0 z-0 opacity-30 filter blur-3xl pointer-events-none select-none scale-125 overflow-hidden">
        {currentTrack?.image ? (
          <img src={currentTrack.image} className="w-full h-full object-cover" alt="" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-orange-600/30 to-rose-600/30" />
        )}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F13] via-[#0F0F13]/90 to-transparent z-0 pointer-events-none" />

      {/* Relative container on top of backdrop */}
      <div className="relative z-10 flex flex-col h-full justify-between">
        
        {/* Header bar */}
        <header className="h-14 flex items-center justify-between px-6 shrink-0 pt-2">
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
          >
            <ChevronDown className="w-6 h-6" />
          </button>
          
          <span className="text-[10px] font-black tracking-widest text-zinc-400 uppercase font-mono">
            Now Playing
          </span>

          {currentTrack && onViewMetadata ? (
            <button
              onClick={() => onViewMetadata(currentTrack)}
              className="p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
            >
              <Info className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-9 h-9" />
          )}
        </header>

        {/* Large Album Art artwork */}
        <div className="flex-1 flex items-center justify-center px-8 py-2 min-h-0">
          <div className="w-full max-w-[280px] aspect-square rounded-[2rem] overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.8)] border border-white/10 relative shrink-0">
            {currentTrack ? (
              <AlbumArt src={currentTrack.image} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-[#16161E] flex items-center justify-center text-zinc-750">
                <Music className="w-16 h-16 text-zinc-700" />
              </div>
            )}
            {isLoading && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
                <div className="w-8 h-8 rounded-full border-2 border-orange-500 border-t-transparent animate-spin" />
              </div>
            )}
          </div>
        </div>

        {/* Track Title and Actions Container */}
        <div className="space-y-6 shrink-0 pb-4">
          <div className="px-8 flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1 text-left">
              <h2 className="text-xl font-black text-white truncate tracking-tight">
                {currentTrack ? currentTrack.title : 'No Track Selected'}
              </h2>
              <p className="text-sm font-bold text-zinc-400 truncate mt-1">
                {currentTrack ? currentTrack.artist : 'Choose a song to start listening'}
              </p>
            </div>
            
            <div className="flex items-center gap-1.5 shrink-0">
              {currentTrack && (
                <>
                  <button 
                    onClick={() => onLike(currentTrack.id)} 
                    className={`p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-1.5 ${
                      isLiked 
                        ? 'text-rose-500 border-rose-500/20 bg-rose-500/10' 
                        : 'text-zinc-400 border-white/5 bg-white/5 hover:text-white'
                    }`}
                  >
                    <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                    {(likesCount || 0) > 0 && <span className="text-xs font-bold font-mono">{likesCount}</span>}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Time seeker progress bar */}
          <div className="px-8 space-y-1.5">
            <div className="w-full h-1.5 bg-zinc-800 rounded-full relative overflow-hidden">
              <div 
                className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-orange-400 to-rose-500 rounded-full"
                style={{ width: `${(duration ? (progress / duration) : 0) * 100}%` }}
              />
              <input 
                type="range"
                min="0"
                max={duration || 100}
                value={progress}
                disabled={!currentTrack || isGuest}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="absolute inset-0 opacity-0 cursor-pointer w-full disabled:cursor-not-allowed"
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-zinc-500">
              <span>{formatTime(progress)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Playback Controls Row */}
          <div className="flex items-center justify-between px-8 py-1">
            <button 
              onClick={onToggleShuffle}
              className={`p-2.5 rounded-xl transition-all cursor-pointer ${
                shuffleMode ? 'text-orange-400 bg-orange-500/10' : 'text-zinc-500 hover:text-zinc-350'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>

            <button 
              onClick={onPrevious}
              disabled={!currentTrack || isGuest}
              className="p-2 text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>

            <button 
              onClick={onTogglePlay}
              disabled={(!currentTrack && queueLength === 0) || isGuest}
              className="w-16 h-16 flex items-center justify-center rounded-full bg-gradient-to-r from-orange-500 to-rose-500 text-white hover:scale-105 active:scale-95 transition-transform shadow-xl shadow-orange-500/25 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed border-none"
            >
              {isPlaying ? (
                <Pause className="w-7 h-7 fill-current" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-1" />
              )}
            </button>

            <button 
              onClick={onNext}
              disabled={(!currentTrack && queueLength === 0) || isGuest}
              className="p-2 text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>

            <button 
              onClick={onToggleRepeat}
              className={`p-2.5 rounded-xl transition-all cursor-pointer relative ${
                repeatMode !== 'none' ? 'text-orange-400 bg-orange-500/10' : 'text-zinc-500 hover:text-zinc-350'
              }`}
            >
              <Repeat className="w-5 h-5" />
              {repeatMode === 'one' && (
                <span className="absolute top-1.5 right-1.5 bg-orange-500 text-black text-[7px] font-black w-3.5 h-3.5 rounded-full flex items-center justify-center">1</span>
              )}
            </button>
          </div>
        </div>

        {/* Volume & Queue bottom panel section */}
        <div className="px-8 pb-8 pt-4 space-y-4 border-t border-white/5 bg-white/[0.01] backdrop-blur-md shrink-0">
          <div className="flex items-center gap-3">
            <button 
              onClick={onToggleMute}
              className="cursor-pointer text-zinc-400 hover:text-white p-1 rounded transition-colors border-none bg-transparent"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-500" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            
            <input 
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="w-full h-1 bg-zinc-800 rounded-full appearance-none cursor-pointer accent-orange-500"
            />
          </div>

          <div className="flex items-center justify-between gap-4" ref={menuRef}>
            <div className="relative">
              <button 
                onClick={() => setShowPlaylistMenu(!showPlaylistMenu)}
                disabled={!currentTrack}
                className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-xs font-semibold rounded-xl text-zinc-300 border border-white/5 disabled:opacity-30 cursor-pointer"
              >
                <PlusSquare className="w-4 h-4 text-zinc-450" />
                Add to Playlist
              </button>

              {showPlaylistMenu && currentTrack && (
                <div className="absolute bottom-12 left-0 w-56 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-2 z-50 text-left">
                  <p className="px-3 py-1.5 text-[9px] font-semibold text-zinc-500 uppercase tracking-widest font-mono border-b border-white/5 mb-1">
                    Curate into
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-0.5">
                    {userPlaylists.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-zinc-500 italic">No Playlists</p>
                    ) : (
                      userPlaylists.map(pl => (
                        <button
                          key={pl.id}
                          onClick={() => {
                            onAddTrackToPlaylist(currentTrack.id, pl.id);
                            setShowPlaylistMenu(false);
                          }}
                          className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-orange-500/10 hover:text-orange-400 truncate cursor-pointer transition-colors border-none bg-transparent"
                        >
                          {pl.title}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button 
              onClick={() => {
                onClose();
                onShowQueue();
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-xs font-semibold rounded-xl text-zinc-300 border border-white/5 cursor-pointer relative"
            >
              <ListMusic className="w-4 h-4 text-zinc-450" />
              View Queue
              {queueLength > 0 && (
                <span className="bg-orange-500 text-black text-[9px] font-black min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center">
                  {queueLength}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
});

export default MobilePlayerDrawer;
