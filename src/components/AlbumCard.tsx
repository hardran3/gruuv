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
  CheckCircle2,
  Tag
} from 'lucide-react';
import AlbumArt from './AlbumArt';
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
  onViewMetadata?: (track: Track) => void;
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
  onViewMetadata,
  libraryPresence,
  communityPresence
}: AlbumCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const bestVersion = album.bestVersion;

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
    try {
      await onBroadcast(album.name, album.artist);
    } finally {
      setIsBroadcasting(false);
      setIsMenuOpen(false);
    }
  };

  const isFlacOnly = useMemo(() => {
    return album.availableFormats.every(f => f.toLowerCase() === 'flac') && album.availableFormats.length > 0;
  }, [album.availableFormats]);

  return (
    <div className="flex flex-col group h-full">
      <div 
        className={`relative aspect-square rounded-[2rem] overflow-hidden border-2 transition-all duration-300 shadow-xl cursor-pointer ${
          isActive 
            ? 'border-orange-500 ring-4 ring-orange-500/20 scale-[0.98]' 
            : isFlacOnly 
              ? 'border-cyan-500/35 group-hover:border-cyan-400/60 group-hover:shadow-cyan-500/10 shadow-[inset_0_0_12px_rgba(6,182,212,0.15)] bg-cyan-950/10'
              : 'border-white/5 group-hover:border-white/20 group-hover:shadow-orange-500/10'
        }`}
        onClick={() => onOpen(album.name, album.artist, album.year)}
      >
        <AlbumArt 
          src={album.image} 
          alt={album.name}
          className={`w-full h-full object-cover transition-transform duration-700 ${isActive ? 'scale-105' : 'group-hover:scale-105'}`}
        />
        
        {/* Overlay Actions */}
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center gap-3">
          <button 
            onClick={(e) => { e.stopPropagation(); onPlay(album.bestTracks); }}
            className="w-12 h-12 rounded-2xl bg-orange-500 text-white flex items-center justify-center shadow-lg hover:scale-110 hover:bg-orange-400 active:scale-95 transition-all border-none cursor-pointer"
            title="Play Album"
          >
            <Play className="w-6 h-6 fill-current ml-0.5" />
          </button>
        </div>

        {/* Status Indicators */}
        <div className="absolute top-3 left-3 flex flex-col gap-2">
          {libraryPresence && (libraryPresence.has(bestVersion?.sha256 || '') || (bestVersion?.dTag && libraryPresence.has(`36787:${bestVersion.pubkey}:${bestVersion.dTag}`)) || album.tracks.some(t => t.pubkey === userPubkey)) ? (
            <div className="p-1.5 rounded-xl bg-emerald-500 text-white shadow-lg backdrop-blur-md border border-white/20" title="In Library">
              <CheckCircle2 className="w-3.5 h-3.5 stroke-[3]" />
            </div>
          ) : (communityPresence && (communityPresence.has(bestVersion?.sha256 || '') || (bestVersion?.dTag && communityPresence.has(`36787:${bestVersion.pubkey}:${bestVersion.dTag}`)))) ? (
            <div className="p-1.5 rounded-xl bg-orange-500 text-white shadow-lg backdrop-blur-md border border-white/20" title="In Community">
              <CheckCircle2 className="w-3.5 h-3.5 stroke-[3]" />
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-4 px-2 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-display font-black text-sm text-white truncate group-hover:text-orange-400 transition-colors tracking-tight">
              {album.name}
            </h3>
            <div className="flex items-center gap-1.5 mt-0.5">
              <p className="text-[11px] text-zinc-400 font-bold truncate group-hover:text-zinc-300 transition-colors">
                {album.artist}
              </p>
              {album.year && <span className="text-[9px] text-zinc-600 font-mono font-bold shrink-0">• {album.year}</span>}
            </div>
          </div>

          {/* Context Menu Trigger */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(!isMenuOpen);
              }}
              className={`p-1 rounded-lg transition-colors cursor-pointer border-none bg-transparent ${
                isMenuOpen ? 'text-white bg-white/10' : 'text-zinc-600 hover:text-white hover:bg-white/10'
              }`}
              title="Album options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 top-8 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                <div className="space-y-0.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay(album.bestTracks);
                      setIsMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-xs text-orange-400 hover:bg-orange-500/10 flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent font-bold"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play Album
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onQueue(album.bestTracks);
                      setIsMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                  >
                    <Plus className="w-3.5 h-3.5 text-zinc-500" />
                    Add to Queue
                  </button>

                  {onCloneArtist && album.tracks.some(t => t.pubkey !== userPubkey) && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloneArtist(album.bestTracks, album.artist);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                    >
                      <Plus className="w-3.5 h-3.5 text-zinc-500" />
                      Import Artist
                    </button>
                  )}

                  {onClone && album.tracks.some(t => t.pubkey !== userPubkey) && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onClone(album.bestTracks, album.name, album.artist);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                    >
                      <Plus className="w-3.5 h-3.5 text-zinc-500" />
                      Import Album
                    </button>
                  )}

                  {onEdit && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(album.name, album.artist);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"
                    >
                      <Tag className="w-3.5 h-3.5 text-zinc-500" />
                      Album Info & Metadata
                    </button>
                  )}

                  {onBroadcast && album.tracks.some(t => t.pubkey === userPubkey) && (
                    <button
                      onClick={handleBroadcast}
                      disabled={isBroadcasting}
                      className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50 border-none bg-transparent"
                    >
                      {isBroadcasting ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}
                      Broadcast Update
                    </button>
                  )}

                  {onConvertFlac && isFlacOnly && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onConvertFlac(album);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-xs text-orange-400 hover:bg-orange-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"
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
                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 border-none bg-transparent"
                    >
                      <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                      {isPinned ? 'Unpin from Profile' : 'Pin to Profile'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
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
                    <span className="opacity-20">•</span>
                    <span>{parseInt(bestVersion.bitrate) >= 1000 ? (parseInt(bestVersion.bitrate)/1000).toFixed(1) + 'M' : bestVersion.bitrate.replace('kbps', '')}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default AlbumCard;
