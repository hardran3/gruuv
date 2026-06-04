/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, memo, useMemo } from 'react';
import { 
  Play, 
  Plus, 
  MoreVertical, 
  Disc, 
  Pencil, 
  Radio, 
  Loader,
  Users,
  Star,
  CheckCircle2
} from 'lucide-react';
import { Track } from '../types';
import { AlbumGroup, normalizeFormat } from '../utils/grouping';

interface AlbumCardProps {
  album: AlbumGroup;
  isActive?: boolean;
  onPlay: (tracks: Track[]) => void;
  onQueue: (tracks: Track | Track[]) => void;
  onOpen: (name: string, artist: string, year?: string) => void;
  onClone?: (tracks: Track[], name: string, artist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEdit?: (name: string, artist: string) => void;
  onBroadcast?: (name: string, artist: string) => Promise<void>;
  onConvertFlac?: (album: AlbumGroup) => void;
  userPubkey?: string;
  isOtherUser?: boolean;
  onPinAlbum?: (title: string, artist: string) => void;
  isPinned?: boolean;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
}

const AlbumCard = memo(function AlbumCard({
  album,
  isActive,
  onPlay,
  onQueue,
  onOpen,
  onClone,
  onCloneArtist,
  onEdit,
  onBroadcast,
  onConvertFlac,
  userPubkey,
  isOtherUser,
  onPinAlbum,
  isPinned,
  libraryPresence,
  communityPresence
}: AlbumCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);

  const handleBroadcast = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onBroadcast) return;
    setIsBroadcasting(true);
    setIsMenuOpen(false);
    try {
      await onBroadcast(album.name, album.artist);
    } finally {
      setIsBroadcasting(false);
    }
  };

  const bestVersion = album.bestVersion;

  const isFlacOnly = useMemo(() => {
    // Fast check: if no FLACs at all, skip
    const fmts = album.availableFormats.map(f => f.toUpperCase());
    if (!fmts.includes('FLAC')) return false;

    // Group by logical track (title) to see if ANY track is missing an MP3 companion
    const trackFormats = new Map<string, { hasFlac: boolean, hasMp3: boolean }>();
    album.tracks.forEach(t => {
      const titleKey = (t.title || '').toLowerCase().trim();
      const fmt = (t.format || '').toLowerCase();
      if (!trackFormats.has(titleKey)) trackFormats.set(titleKey, { hasFlac: false, hasMp3: false });
      const state = trackFormats.get(titleKey)!;
      if (fmt === 'flac') state.hasFlac = true;
      if (fmt === 'mp3') state.hasMp3 = true;
    });

    return Array.from(trackFormats.values()).some(state => state.hasFlac && !state.hasMp3);
  }, [album.tracks, album.availableFormats]);

  const libraryStatus = useMemo(() => {
    const isPersonal = album.tracks.some(t => 
      (libraryPresence && (libraryPresence.has(t.sha256 || '') || (t.dTag && libraryPresence.has(`36787:${t.pubkey}:${t.dTag}`)))) ||
      t.pubkey === userPubkey
    );
    if (isPersonal) return 'personal';

    const isCommunity = album.tracks.some(t => 
      communityPresence && (communityPresence.has(t.sha256 || '') || (t.dTag && communityPresence.has(`36787:${t.pubkey}:${t.dTag}`)))
    );
    if (isCommunity) return 'community';

    return 'none';
  }, [album.tracks, libraryPresence, communityPresence, userPubkey]);

  return (
    <div className="group relative p-3 bg-[#16161E] rounded-2xl border border-white/5 hover:border-orange-500/30 transition-all text-left space-y-3 select-none shadow-lg flex flex-col">
      <div className="flex-1 space-y-3 flex flex-col">
        {/* Cover Image Container */}
        <div 
          className="aspect-square rounded-xl bg-[#20202A] flex items-center justify-center border border-white/5 shadow-inner group-hover:scale-[1.02] transition-transform overflow-hidden relative cursor-pointer"
          onClick={() => onOpen(album.name, album.artist, album.year)}
        >
          {album.image ? (
            <img 
              src={album.image} 
              alt={album.name} 
              className="w-full h-full object-cover"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          ) : (
            <Disc className="w-12 h-12 text-zinc-600 group-hover:text-orange-500 transition-colors" />
          )}

          {/* Floating Action Buttons Overlay */}
          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity">
            <div className="absolute bottom-3 right-3 flex items-center gap-2">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onQueue(album.bestTracks || album.tracks);
                }}
                className="w-8 h-8 rounded-full bg-[#1A1A24]/80 backdrop-blur-md text-white flex items-center justify-center shadow-xl hover:bg-white/20 active:scale-95 transition-all border border-white/10"
                title="Add to Queue"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(album.bestTracks || album.tracks);
                }}
                className="w-11 h-11 rounded-full bg-orange-500 text-white flex items-center justify-center shadow-xl hover:scale-105 hover:bg-orange-400 active:scale-95 transition-all"
                title="Play Now"
              >
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </button>
            </div>
          </div>

          {/* Active/Trending Indicator */}
          {isActive && (
            <div className="absolute top-2 right-2 flex h-5 w-5 z-10">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-5 w-5 bg-orange-500 border-2 border-[#16161E] items-center justify-center">
                <Radio className="w-2.5 h-2.5 text-white" />
              </span>
            </div>
          )}
        </div>

        {/* Info Section */}
        <div className="px-1 min-w-0 flex flex-col gap-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h4 
                  className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate leading-tight cursor-pointer"
                  onClick={() => onOpen(album.name, album.artist, album.year)}
                >
                  {album.name}
                </h4>
                {libraryStatus === 'personal' ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" title="In Library" />
                ) : libraryStatus === 'community' ? (
                  <CheckCircle2 className="w-3 h-3 text-orange-500 shrink-0" title="In Community Library" />
                ) : null}
              </div>
              <div className="flex items-center gap-1.5 truncate">
                <p className="text-[10px] text-zinc-400 font-bold truncate">
                  {album.artist}
                </p>
                {album.year && <span className="text-[9px] text-zinc-600 font-mono font-bold shrink-0">• {album.year}</span>}
              </div>
            </div>

            {/* Context Menu Trigger */}
            {userPubkey && (
              <div className="relative shrink-0" ref={menuRef}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMenuOpen(!isMenuOpen);
                  }}
                  className={`p-1 rounded-lg transition-colors cursor-pointer ${
                    isMenuOpen ? 'text-white bg-white/10' : 'text-zinc-600 hover:text-white hover:bg-white/10'
                  }`}
                  title="Album options"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-2 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-bottom-1">
                    {onCloneArtist && (isOtherUser || album.tracks.some(t => t.artist === album.artist && t.pubkey !== userPubkey)) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloneArtist(album.tracks, album.artist);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Users className="w-3.5 h-3.5 text-zinc-500" />
                        Import Artist
                      </button>
                    )}
                    {onClone && (isOtherUser || album.tracks.some(t => t.pubkey !== userPubkey)) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onClone(album.tracks, album.name, album.artist);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-zinc-500" />
                        Import Album
                      </button>
                    )}
                    {onEdit && album.tracks.some(t => t.pubkey === userPubkey) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit(album.name, album.artist);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-zinc-500" />
                        Edit Album Info
                      </button>
                    )}
                    {onBroadcast && album.tracks.some(t => t.pubkey === userPubkey) && (
                      <button
                        onClick={handleBroadcast}
                        disabled={isBroadcasting}
                        className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50"
                      >
                        {isBroadcasting ? (
                          <Loader className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Radio className="w-3.5 h-3.5" />
                        )}
                        Broadcast to Network
                      </button>
                    )}
                    {onConvertFlac && isFlacOnly && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onConvertFlac(album);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-orange-400 hover:bg-orange-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        Convert to MP3
                      </button>
                    )}
                    {onPinAlbum && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onPinAlbum(album.name, album.artist);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                      >
                        <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                        {isPinned ? 'Unpin from Profile' : 'Pin to Profile'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          
          {/* Secondary Meta Row */}
          <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-white/5 mt-1">
            <p className="text-[9px] text-zinc-600 font-mono font-bold uppercase tracking-tight">
              {album.count} {album.count === 1 ? 'Song' : 'Songs'}
            </p>
            <div className="flex items-center gap-1.5">
              {bestVersion && (
                <div className="flex items-center gap-1 px-1.5 py-0.5 bg-white/5 rounded border border-white/5 text-[8px] font-black text-zinc-500 uppercase tracking-widest shrink-0">
                  <span>{normalizeFormat(bestVersion.format || '')}</span>
                  {bestVersion.bitrate && (
                    <>
                      <span className="opacity-30">•</span>
                      <span>{parseInt(bestVersion.bitrate) >= 1000 ? (parseInt(bestVersion.bitrate)/1000).toFixed(1) + 'M' : bestVersion.bitrate.replace('kbps', '')}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Footer Action Button */}
      {onConvertFlac && isFlacOnly && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onConvertFlac(album);
          }}
          className="w-full mt-2 py-2 bg-orange-500/10 hover:bg-orange-500 text-orange-500 hover:text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border border-orange-500/20 hover:border-transparent cursor-pointer flex items-center justify-center gap-2"
        >
          <Radio className="w-3 h-3" />
          Convert to MP3
        </button>
      )}
    </div>
  );
});

export default AlbumCard;
