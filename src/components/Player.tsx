/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, memo, useMemo } from 'react';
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
  ExternalLink,
  Maximize2,
  PlusSquare,
  Zap,
  MoreVertical,
  Loader,
  Tag,
  Radio,
  ChevronUp
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import AlbumArt from './AlbumArt';
import MobilePlayerDrawer from './MobilePlayerDrawer';
import { Track, Playlist } from '../types';

interface PlayerProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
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
  tracks: Track[];
  queueLength: number;
  userPubkey?: string;
  authorityMode?: 'local' | 'guest';
  isLive?: boolean;
}

const Player = memo(function PlayerComponent({
  currentTrack,
  isPlaying,
  onTogglePlay,
  onNext,
  onPrevious,
  audioRef,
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
  tracks,
  queueLength,
  userPubkey,
  authorityMode = 'local',
  isLive = false
}: PlayerProps) {
  const isGuest = authorityMode === 'guest';
  const [showPlaylistMenu, setShowPlaylistMenu] = useState(false);
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const [isLiked, setIsLiked] = useState(false);
  const [animateQueue, setAnimateQueue] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const lastProgressUpdateRef = useRef<number>(0);
  const prevQueueLength = useRef(queueLength);
  const metadataCacheRef = useRef<Record<string, { bitrate: string | null, format: string | null }>>({});

  useEffect(() => {
    if (currentTrack) {
      setIsLoading(true);
    } else {
      setIsLoading(false);
    }
  }, [currentTrack?.id]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const clickedOutsideDesktop = !menuRef.current || !menuRef.current.contains(e.target as Node);
      const clickedOutsideMobile = !mobileMenuRef.current || !mobileMenuRef.current.contains(e.target as Node);
      if (clickedOutsideDesktop && clickedOutsideMobile) {
        setShowOptionsMenu(false);
      }
    };
    if (showOptionsMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showOptionsMenu]);

  // Sync with audio element directly to avoid App-wide re-renders on every progress tick
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      const now = Date.now();
      // Throttle UI updates to ~4fps (250ms) for low CPU overhead
      if (now - lastProgressUpdateRef.current > 250) {
        setProgress(audio.currentTime);
        lastProgressUpdateRef.current = now;
      }
    };

    const handleDurationChange = () => {
      setDuration(audio.duration || 0);
    };

    const handleLoadStart = () => setIsLoading(true);
    const handleWaiting = () => setIsLoading(true);
    const handleCanPlay = () => setIsLoading(false);
    const handlePlaying = () => setIsLoading(false);
    const handleSeeking = () => setIsLoading(true);
    const handleSeeked = () => setIsLoading(false);
    const handleError = () => setIsLoading(false);
    const handlePause = () => setIsLoading(false);

    // Initialize loading state based on readyState
    if (audio.src) {
      setIsLoading(audio.readyState < 3); // readyState < HAVE_FUTURE_DATA
    }

    setProgress(audio.currentTime);
    setDuration(audio.duration || 0);

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('durationchange', handleDurationChange);
    audio.addEventListener('loadstart', handleLoadStart);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('seeking', handleSeeking);
    audio.addEventListener('seeked', handleSeeked);
    audio.addEventListener('error', handleError);
    audio.addEventListener('pause', handlePause);

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('durationchange', handleDurationChange);
      audio.removeEventListener('loadstart', handleLoadStart);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('seeking', handleSeeking);
      audio.removeEventListener('seeked', handleSeeked);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('pause', handlePause);
    };
  }, [audioRef, currentTrack?.id]);

  const userPlaylists = useMemo(() =>
    playlists.filter(p => p.creator === userPubkey || p.creator === 'Local User'),
    [playlists, userPubkey]);

  useEffect(() => {
    if (!currentTrack) {
      return;
    }

    // Prioritize track's pre-defined metadata to completely avoid network requests
    if (currentTrack.bitrate && currentTrack.format) {
      metadataCacheRef.current[currentTrack.id] = { bitrate: currentTrack.bitrate, format: currentTrack.format };
      return;
    }

    // Check cache first to skip redundant network fetches
    const cached = metadataCacheRef.current[currentTrack.id];
    if (cached) {
      return;
    }

    const fetchMetadataSize = async () => {
      try {
        const response = await fetch(currentTrack.url, {
          headers: { Range: 'bytes=0-11' }
        });

        if (response.status === 206) {
          const buffer = await response.arrayBuffer();
          const bytes = new Uint8Array(buffer);

          let tagSize = 0;
          let format: string | null = null;
          let bitrate: string | null = null;

          // 1. ID3v2 check (common for MP3)
          if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
            tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
            tagSize += 10;
            format = 'MP3';
          }
          // 2. FLAC check
          else if (bytes[0] === 0x66 && bytes[1] === 0x4C && bytes[2] === 0x61 && bytes[3] === 0x43) {
            format = 'FLAC';
          }
          // 3. OGG check
          else if (bytes[0] === 0x4F && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
            format = 'OGG';
          }
          // 4. WAV check
          else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
            format = 'WAV';
          }
          // 5. M4A/MP4 check (ftyp at offset 4)
          else if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
            format = 'M4A';
          }

          if (!currentTrack.bitrate) {
            const audioDataSize = currentTrack.size - tagSize;
            if (audioDataSize > 0 && currentTrack.duration > 0) {
              const kbps = Math.round((audioDataSize * 8) / (currentTrack.duration * 1000));
              bitrate = `${kbps}kbps`;
            }
          }

          // Cache results
          metadataCacheRef.current[currentTrack.id] = { bitrate, format };
        }
      } catch (err) {
        console.warn('Accurate bitrate/format detection failed:', err);
      }
    };

    fetchMetadataSize();
  }, [currentTrack?.id, currentTrack?.url, currentTrack?.size, currentTrack?.duration, currentTrack?.bitrate]);

  useEffect(() => {
    if (queueLength > prevQueueLength.current) {
      setAnimateQueue(true);
      const timer = setTimeout(() => setAnimateQueue(false), 500);
      return () => clearTimeout(timer);
    }
    prevQueueLength.current = queueLength;
  }, [queueLength]);

  useEffect(() => {
    if (currentTrack) {
      // Find the track in the latest tracks list to get its current likesCount
      const trackInLibrary = tracks.find(t => t.id === currentTrack.id);
      const isCurrentLiked = !!trackInLibrary?.userLiked;
      setIsLiked(isCurrentLiked);
    } else {
      setIsLiked(false);
    }
  }, [currentTrack?.id, tracks]);

  const currentLikesCount = useMemo(() => {
    if (!currentTrack) return 0;
    const trackInLibrary = tracks.find(t => t.id === currentTrack.id);
    return trackInLibrary?.likesCount || 0;
  }, [currentTrack?.id, tracks]);

  const formatTime = (time: number) => {
    if (isNaN(time) || !time) return '0:00';
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleBarClick = (e: React.MouseEvent) => {
    if (window.innerWidth < 1024) {
      setIsDrawerOpen(true);
    }
  };

  return (
    <>
      <div 
        onClick={handleBarClick}
        className="h-20 sm:h-24 bg-[#12121A]/95 backdrop-blur-xl border-t border-white/5 px-3 sm:px-6 flex items-center justify-between fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0 left-0 right-0 z-40 select-none shadow-[0_-8px_30px_rgba(0,0,0,0.5)] cursor-pointer lg:cursor-default"
      >
        {/* Track info block */}
        <div className="flex items-center gap-2 sm:gap-4 w-1/2 sm:w-1/4 max-w-[200px] sm:max-w-[340px] truncate" onClick={(e) => e.stopPropagation()}>
          {/* Mobile Expand Up Chevron */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsDrawerOpen(true);
            }}
            className="lg:hidden p-1.5 text-zinc-400 hover:text-white transition-colors cursor-pointer border-none bg-transparent shrink-0"
            title="Expand Player"
            id="player-control-expand-mobile"
          >
            <ChevronUp className="w-6 h-6" />
          </button>

          <div className="relative group w-10 h-10 sm:w-14 sm:h-14 rounded-lg bg-[#20202A] border border-white/5 flex-shrink-0 overflow-hidden shadow-lg">
            {currentTrack ? (
              <>
                <AlbumArt
                  src={currentTrack.image}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
                {isLoading && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
                    <Loader className="w-5 h-5 sm:w-6 sm:h-6 text-orange-500 animate-spin" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity hidden sm:flex items-center justify-center">
                  <span className="text-[9px] font-mono text-white tracking-widest uppercase">
                    {currentTrack.source === 'nostr' ? 'Network' : 'Local'}
                  </span>
                </div>
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-zinc-700">
                <Maximize2 className="w-5 h-5" />
              </div>
            )}
          </div>

          <div className="truncate text-left flex-1 min-w-0">
            {currentTrack ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs sm:text-sm font-semibold text-white tracking-wide truncate hover:text-orange-400 transition-colors" title={currentTrack.title}>
                    {currentTrack.title}
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5 min-w-0">
                    <p className="text-[10px] sm:text-xs text-zinc-400 truncate" title={currentTrack.artist}>
                      {currentTrack.artist}
                    </p>
                    {(isLive || isGuest) && (
                      <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-500 text-white text-[8px] font-black uppercase tracking-tighter shrink-0">
                        <Radio className="w-2 h-2" />
                        Live
                      </span>
                    )}
                  </div>
                </div>

                {/* Options Menu Trigger */}
                <div className="relative shrink-0 hidden lg:block" ref={menuRef}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowOptionsMenu(!showOptionsMenu);
                    }}
                    className={`p-1 rounded-lg transition-colors cursor-pointer ${showOptionsMenu ? 'text-white bg-white/10' : 'text-zinc-600 hover:text-white hover:bg-white/10'
                      }`}
                  >
                    <MoreVertical className="w-3.5 h-3.5" />
                  </button>

                  {showOptionsMenu && (
                    <div className="absolute bottom-10 left-0 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 z-50 text-left animate-in fade-in slide-in-from-bottom-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onViewMetadata) onViewMetadata(currentTrack);
                          setShowOptionsMenu(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                      >
                        <Tag className="w-3.5 h-3.5 text-zinc-500" />
                        Track Info & Metadata
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onZapClick(currentTrack);
                          setShowOptionsMenu(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-orange-400 hover:bg-orange-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 bg-transparent"
                      >
                        <Zap className="w-3.5 h-3.5 fill-current" />
                        Zap Artist
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <>
                <h3 className="text-xs sm:text-sm font-semibold text-zinc-500 tracking-wide truncate">
                  No Track Selected
                </h3>
                <p className="text-[10px] sm:text-xs text-zinc-600 truncate mt-0.5">
                  Choose a song to start listening
                </p>
              </>
            )}
          </div>
        </div>

        {/* Main audio controls + progress lines */}
        <div className="flex flex-col items-center flex-1 max-w-[650px] px-2 sm:px-8" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-3 sm:gap-5">
            {/* Shuffle button */}
            <button
              onClick={(e) => { e.stopPropagation(); onToggleShuffle(); }}
              className={`p-1.5 rounded-lg transition-colors hover:text-white hidden md:block cursor-pointer ${shuffleMode ? 'text-orange-400 bg-orange-500/10 font-bold' : 'text-zinc-500'
                }`}
              title="Shuffle"
              id="player-control-shuffle"
            >
              <Shuffle className="w-4 h-4" />
            </button>

            {/* Previous Button */}
            <button
              onClick={(e) => { e.stopPropagation(); onPrevious(); }}
              disabled={!currentTrack || isGuest}
              className="text-zinc-400 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              id="player-control-prev"
            >
              <SkipBack className="w-5 h-5 fill-current" />
            </button>

            {/* Play/Pause Main */}
            <button
              onClick={(e) => { e.stopPropagation(); onTogglePlay(); }}
              disabled={(!currentTrack && queueLength === 0) || isGuest}
              className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center rounded-full bg-white text-black hover:scale-105 transition-transform shadow-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              id="player-control-play-pause"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
              ) : (
                <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-1" />
              )}
            </button>

            {/* Next Button */}
            <button
              onClick={(e) => { e.stopPropagation(); onNext(); }}
              disabled={(!currentTrack && queueLength === 0) || isGuest}
              className="text-zinc-400 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              id="player-control-next"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>

            {/* Repeat button */}
            <button
              onClick={(e) => { e.stopPropagation(); onToggleRepeat(); }}
              className={`p-1.5 rounded-lg transition-colors hover:text-white hidden md:block cursor-pointer ${repeatMode !== 'none' ? 'text-orange-400 bg-orange-500/10 font-bold' : 'text-zinc-500'
                }`}
              title={`Repeat: ${repeatMode}`}
              id="player-control-repeat"
            >
              <Repeat className="w-4 h-4" />
              {repeatMode === 'one' && (
                <span className="absolute top-0 right-0 bg-orange-500 text-black text-[8px] font-black w-3 h-3 rounded-full flex items-center justify-center">1</span>
              )}
            </button>

            {/* Options button (visible on mobile/tablet to the left of queue button) */}
            <div className="relative lg:hidden ml-4 sm:ml-6" ref={mobileMenuRef}>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowOptionsMenu(!showOptionsMenu);
                }}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  showOptionsMenu ? 'text-white bg-white/10' : 'text-zinc-500 hover:text-white'
                }`}
                title="Options"
                id="player-control-options-mobile"
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              {showOptionsMenu && currentTrack && (
                <div className="absolute bottom-10 right-0 w-56 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-2 z-50 text-left animate-in fade-in slide-in-from-bottom-1">
                  {/* Quick actions for mobile viewports (< lg) */}
                  <div className="flex items-center justify-around p-1 bg-black/20 rounded-lg mb-2 gap-1">
                    {/* Like button (always hidden from bar below lg) */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onLike(currentTrack.id);
                        setIsLiked(true);
                      }}
                      className={`p-2 rounded-lg transition-colors cursor-pointer hover:bg-white/5 flex items-center gap-1 ${
                        isLiked ? 'text-rose-500' : 'text-zinc-400 hover:text-white'
                      }`}
                      title="Like"
                    >
                      <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                      {currentLikesCount > 0 && <span className="text-[10px] font-bold font-mono">{currentLikesCount}</span>}
                    </button>

                    {/* Shuffle button (hidden from bar below md) */}
                    <button
                      onClick={(e) => { e.stopPropagation(); onToggleShuffle(); }}
                      className={`p-2 rounded-lg transition-colors cursor-pointer hover:bg-white/5 md:hidden ${
                        shuffleMode ? 'text-orange-400' : 'text-zinc-400 hover:text-white'
                      }`}
                      title="Shuffle"
                    >
                      <Shuffle className="w-4 h-4" />
                    </button>

                    {/* Repeat button (hidden from bar below md) */}
                    <button
                      onClick={(e) => { e.stopPropagation(); onToggleRepeat(); }}
                      className={`p-2 rounded-lg transition-colors cursor-pointer hover:bg-white/5 md:hidden ${
                        repeatMode !== 'none' ? 'text-orange-400' : 'text-zinc-400 hover:text-white'
                      }`}
                      title={`Repeat: ${repeatMode}`}
                    >
                      <div className="relative">
                        <Repeat className="w-4 h-4" />
                        {repeatMode === 'one' && (
                          <span className="absolute -top-1 -right-1 bg-orange-500 text-black text-[7px] font-black w-2.5 h-2.5 rounded-full flex items-center justify-center">1</span>
                        )}
                      </div>
                    </button>
                  </div>

                  <div className="space-y-0.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onViewMetadata) onViewMetadata(currentTrack);
                        setShowOptionsMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs text-zinc-300 hover:bg-orange-500/10 hover:text-orange-400 flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                    >
                      <Tag className="w-3.5 h-3.5 text-zinc-500" />
                      Track Info & Metadata
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Add to Playlist button (visible on mobile/tablet) */}
            <div className="relative lg:hidden ml-4 sm:ml-6">
              <button
                onClick={(e) => { e.stopPropagation(); setShowPlaylistMenu(!showPlaylistMenu); }}
                disabled={!currentTrack}
                className="p-1.5 rounded-lg transition-colors text-zinc-500 hover:text-white cursor-pointer disabled:opacity-30"
                title="Add to Playlist"
                id="player-control-playlist-mobile"
              >
                <PlusSquare className="w-5 h-5" />
              </button>

              {showPlaylistMenu && currentTrack && (
                <div className="absolute bottom-10 right-0 w-52 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-2 z-50 text-left">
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
                          onClick={(e) => {
                            e.stopPropagation();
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

            {/* Queue button (visible on mobile/tablet to the right of playback controls) */}
            <button
              onClick={(e) => { e.stopPropagation(); onShowQueue(); }}
              className={`p-1.5 rounded-lg transition-colors hover:text-white lg:hidden cursor-pointer relative ${
                animateQueue ? 'scale-125 ring-2 ring-orange-500/50' : 'scale-100'
              }`}
              title="Open Play Queue"
              id="player-control-queue-mobile"
            >
              <ListMusic className="w-5 h-5 text-zinc-400 hover:text-white" />
              {queueLength > 0 && (
                <span className="absolute -top-1 -right-1 bg-orange-500 text-black text-[8px] font-black min-w-[14px] h-[14px] px-0.5 rounded-full flex items-center justify-center shadow-lg border border-[#12121A]">
                  {queueLength}
                </span>
              )}
            </button>
          </div>

          {/* Progress scrub-bar */}
          <div className="w-full flex items-center gap-3 mt-2">
            <span className="text-[10px] font-mono text-zinc-500 w-8 text-right">
              {formatTime(progress)}
            </span>
            <div className="flex-1 h-1 bg-zinc-800 rounded-full relative overflow-hidden group cursor-pointer">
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
            <span className="text-[10px] font-mono text-zinc-500 w-8">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Right-aligned meta-actions (Volume, Queue, Like, Zap) */}
        <div className="hidden lg:flex items-center gap-1 sm:gap-3 w-1/4 justify-end" onClick={(e) => e.stopPropagation()}>
          {/* Like button */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (currentTrack) {
                onLike(currentTrack.id);
                setIsLiked(true);
              }
            }}
            disabled={!currentTrack}
            className={`cursor-pointer transition-colors p-1.5 rounded hover:bg-[#20202A] disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-1 ${isLiked ? 'text-rose-500' : 'text-zinc-450 hover:text-white'
              }`}
            title="Like Song"
            id="player-control-like"
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
            {currentLikesCount > 0 && <span className="text-[10px] font-bold font-mono">{currentLikesCount}</span>}
          </button>

          {/* Add to playlist menu */}
          <div className="relative hidden sm:block">
            <button
              onClick={(e) => { e.stopPropagation(); setShowPlaylistMenu(!showPlaylistMenu); }}
              disabled={!currentTrack}
              className={`cursor-pointer transition-colors p-1.5 rounded hover:bg-[#20202A] disabled:opacity-30 disabled:cursor-not-allowed ${showPlaylistMenu ? 'text-orange-450 bg-[#20202A]' : 'text-zinc-400 hover:text-white'
                }`}
              title="Add to Playlist"
              id="player-control-playlist"
            >
              <PlusSquare className="w-4 h-4" />
            </button>

            {showPlaylistMenu && currentTrack && (
              <div className="absolute bottom-10 right-0 w-56 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-2 z-50 text-left">
                <p className="px-3 py-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest font-mono border-b border-white/5 mb-1">
                  Curate Track into
                </p>
                <div className="max-h-44 overflow-y-auto space-y-0.5">
                  {userPlaylists.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-zinc-550 italic">None. Create one in sidebar!</p>
                  ) : (
                    userPlaylists.map(pl => (
                      <button
                        key={pl.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddTrackToPlaylist(currentTrack.id, pl.id);
                          setShowPlaylistMenu(false);
                        }}
                        className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-orange-500/10 hover:text-orange-400 truncate cursor-pointer transition-colors"
                        id={`player-playlist-menu-item-${pl.id}`}
                      >
                        {pl.title}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {currentTrack && (
            <a
              href={currentTrack.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-zinc-450 hover:text-white p-1.5 rounded hover:bg-[#20202A] hidden md:inline"
              title="Open direct file link (Source server)"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          {/* Volume management group */}
          <div className="items-center gap-2 max-w-[120px] hidden lg:flex" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={(e) => { e.stopPropagation(); onToggleMute(); }}
              className="cursor-pointer text-zinc-400 hover:text-white p-1 rounded hover:bg-[#20202A] transition-colors"
              title={isMuted ? 'Unmute' : 'Mute'}
              id="player-control-mute"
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

          {/* Queue Toggle */}
          <button
            onClick={(e) => { e.stopPropagation(); onShowQueue(); }}
            className={`p-2.5 bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white rounded-xl cursor-pointer relative transition-all duration-300 ${animateQueue ? 'scale-125 ring-2 ring-orange-500/50' : 'scale-100'
              }`}
            title="Open Play Queue"
            id="player-control-queue"
          >
            <ListMusic className="w-6 h-6" />
            {queueLength > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-orange-500 text-black text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center shadow-lg border-2 border-[#12121A]">
                {queueLength}
              </span>
            )}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isDrawerOpen && (
          <MobilePlayerDrawer
            isOpen={isDrawerOpen}
            onClose={() => setIsDrawerOpen(false)}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            onTogglePlay={onTogglePlay}
            onNext={onNext}
            onPrevious={onPrevious}
            progress={progress}
            duration={duration}
            onSeek={onSeek}
            volume={volume}
            onVolumeChange={onVolumeChange}
            isMuted={isMuted}
            onToggleMute={onToggleMute}
            repeatMode={repeatMode}
            onToggleRepeat={onToggleRepeat}
            shuffleMode={shuffleMode}
            onToggleShuffle={onToggleShuffle}
            onShowQueue={onShowQueue}
            onLike={onLike}
            playlists={playlists}
            onAddTrackToPlaylist={onAddTrackToPlaylist}
            onZapClick={onZapClick}
            onViewMetadata={onViewMetadata}
            queueLength={queueLength}
            userPubkey={userPubkey}
            isLiked={isLiked}
            likesCount={currentLikesCount}
            isLoading={isLoading}
            isGuest={isGuest}
          />
        )}
      </AnimatePresence>
    </>
  );
});

export default Player;
