/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Play, Pause, Zap, Heart, Pencil, Plus, Clock, MoreVertical, Copy, Trash2, Radio, Loader, Share2, Disc, User, Layers, Star, CheckCircle2, Tag } from 'lucide-react';
import { Track, Playlist, AudioSettings } from '../types';
import React, { useState, memo } from 'react';
import * as nip19 from 'nostr-tools/nip19';
import ShareModal from './ShareModal';
import { groupTracksIntoAlbums, groupTracksByVersion, AlbumGroup, TrackGroup, normalizeFormat, sortTracks } from '../utils/grouping';

interface TrackListProps {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onLike: (trackId: string) => void;
  onZapClick: (track: Track) => void;
  onDeleteTrack?: (trackId: string) => void;
  onEditTrack?: (track: Track) => void;
  onRemoveFromLibrary?: (track: Track) => void;
  onBroadcastTrack?: (track: Track) => Promise<void>;
  onEditAlbum?: (albumName: string, albumArtist: string, exactTracks?: Track[]) => void;
  onBroadcastAlbum?: (albumName: string, albumArtist: string) => Promise<void>;
  onOpenAlbum?: (albumName: string, albumArtist: string, albumYear?: string) => void;
  onOpenArtist?: (artistName: string, pubkey?: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  playlists: Playlist[];
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  userPubkey?: string;
  onCloneTrack?: (track: Track) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  showAlbumHeaders?: boolean;
  onNearEnd?: () => void;
  isLoadingMore?: boolean;
  audioSettings?: AudioSettings;
  onPinTrack?: (track: Track) => void;
  musicalProfile?: import('../types').MusicalProfile | null;
  isOtherUser?: boolean;
  preserveOrder?: boolean;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
  onViewMetadata?: (track: Track) => void;
}

const TrackList = memo(function TrackList({
  tracks,
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayNext,
  onAddToQueue,
  onLike,
  onZapClick,
  onDeleteTrack,
  onEditTrack,
  onRemoveFromLibrary,
  onBroadcastTrack,
  onEditAlbum,
  onBroadcastAlbum,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  playlists,
  onAddTrackToPlaylist,
  userPubkey,
  onCloneTrack,
  onCloneAlbum,
  onCloneArtist,
  showAlbumHeaders = false,
  onNearEnd,
  isLoadingMore = false,
  audioSettings,
  onPinTrack,
  musicalProfile,
  isOtherUser = false,
  preserveOrder = false,
  libraryPresence,
  communityPresence,
  onViewMetadata
}: TrackListProps) {
  // Trigger initial fetch if provided
  React.useEffect(() => {
    onNearEnd?.();
  }, []);

  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({}); // albumKey -> pubkey
  const [activeVersionMenuId, setActiveVersionMenuId] = useState<string | null>(null);

  // Grouping logic if headers are enabled or to deduplicate flat lists
  const groupedTracks = React.useMemo(() => {
    if (!showAlbumHeaders) {
      const trackGroups = groupTracksByVersion(tracks, audioSettings, userPubkey);
      let flatTracks = trackGroups.map(tg => tg.bestVersion);
      if (!preserveOrder) {
        flatTracks = flatTracks.sort(sortTracks);
      }
      return [{ 
        title: null, 
        tracks: flatTracks, 
        bestVersion: undefined, 
        versions: [] as any[],
        id: 'flat-list'
      }];
    }

    const albums = groupTracksIntoAlbums(tracks, audioSettings, userPubkey);
    
    return albums.map(album => {
      const albumKey = `${album.name}-${album.artist}`;
      
      const activeVersionId = selectedVersions[albumKey]; // Only filter if manually selected
      
      let albumTracksForGroup: Track[] = [];
      let displayBestVersion = album.bestVersion;

      if (activeVersionId) {
        const [selPubkey, selFormat] = activeVersionId.split(':');
        
        // STRICT FILTER: Only allow tracks that match BOTH pubkey and format.
        albumTracksForGroup = album.tracks.filter(t => {
          const trackFormat = normalizeFormat(t.format || '').toUpperCase();
          return t.pubkey === selPubkey && trackFormat === selFormat;
        });
        
        if (albumTracksForGroup.length > 0) {
          displayBestVersion = albumTracksForGroup[0];
        }
      } else {
        albumTracksForGroup = album.tracks;
      }

      // Group tracks within the album by version logic
      const trackGroups = groupTracksByVersion(albumTracksForGroup, audioSettings, userPubkey);
      
      return {
        title: album.name,
        artist: album.artist,
        year: album.year,
        image: album.image,
        tracks: trackGroups.map(tg => tg.bestVersion),
        bestVersion: displayBestVersion,
        versions: album.versions,
        id: album.id
      };
    });
  }, [tracks, showAlbumHeaders, audioSettings, userPubkey, selectedVersions]);

  // State declarations
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [activeAlbumMenuId, setActiveAlbumMenuId] = useState<string | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState<string | null>(null);
  const [isBroadcastingAlbum, setIsBroadcastingAlbum] = useState<string | null>(null);
  const [sharingTrack, setSharingTrack] = useState<Track | null>(null);

  const userPlaylists = playlists.filter(p => p.creator === userPubkey || p.creator === 'Local User');

  const toggleMenu = (e: React.MouseEvent, trackId: string) => {
    e.stopPropagation();
    setActiveMenuId(activeMenuId === trackId ? null : trackId);
  };

  const handleBroadcast = async (track: Track) => {
    if (!onBroadcastTrack) return;
    
    setIsBroadcasting(track.id);
    try {
      await onBroadcastTrack(track);
    } finally {
      setIsBroadcasting(null);
    }
  };

  const copyNaddr = (e: React.MouseEvent, track: Track) => {
    e.stopPropagation();
    try {
      const pubkey = track.pubkey;
      if (!pubkey || !/^[0-9a-fA-F]{64}$/.test(pubkey)) {
        throw new Error('Track does not have a valid hex publisher pubkey.');
      }
      
      const kind = track.eventKind || 36787;
      const dTagVal = track.dTag || track.id;
      
      const relays = ['wss://nos.lol', 'wss://relay.damus.io', 'wss://relay.nostr.band'];
      
      const naddrStr = nip19.naddrEncode({
        kind,
        pubkey,
        identifier: dTagVal,
        relays
      });

      navigator.clipboard.writeText(naddrStr);
      alert('Nostr address (naddr) copied to clipboard!');
    } catch (err) {
      console.warn('Failed to encode naddr, falling back to nevent/note:', err);
      try {
        if (/^[0-9a-fA-F]{64}$/.test(track.id)) {
          const neventStr = nip19.neventEncode({
            id: track.id,
            relays: ['wss://nos.lol', 'wss://relay.damus.io']
          });
          navigator.clipboard.writeText(neventStr);
          alert('Nostr event link (nevent) copied to clipboard!');
        } else {
          navigator.clipboard.writeText(track.id);
          alert('Track ID copied to clipboard!');
        }
      } catch (innerErr) {
        navigator.clipboard.writeText(track.id);
        alert('Track ID copied to clipboard!');
      }
    }
    setActiveMenuId(null);
  };

  if (tracks.length === 0) {
    return (
      <div className="py-20 flex flex-col items-center justify-center text-zinc-500 space-y-3 font-mono border border-dashed border-white/5 rounded-2xl bg-[#16161E]">
        <svg viewBox="0 0 24 24" fill="none" className="w-12 h-12 text-zinc-600 animate-pulse stroke-(width:1.5)" stroke="currentColor">
          <circle cx="12" cy="12" r="10"/>
          <path d="M9 11v6"/>
          <path d="M15 11v3"/>
          <path d="M12 7H12.01"/>
        </svg>
        <p className="text-zinc-400 font-semibold text-sm">No Tracks Available</p>
        <p className="text-xs text-zinc-600">Switch relays or upload your own MP3 tracks to start seeding.</p>
      </div>
    );
  }

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  return (
    <div className="w-full text-zinc-300">
      {/* List Header */}
      {!showAlbumHeaders && (
        <div className="grid grid-cols-[40px_1fr_80px] md:grid-cols-[50px_1fr_90px] lg:grid-cols-[50px_1fr_120px_90px] gap-2 md:gap-4 px-2 md:px-4 py-2 border-b border-white/5 text-[10px] font-bold uppercase tracking-widest text-zinc-500 font-mono items-center">
          <div className="text-center">#</div>
          <div className="text-left">Track</div>
          <div className="text-left hidden lg:block">Album</div>
          <div className="text-right flex items-center justify-end gap-1">
            <Clock className="w-3.5 h-3.5" />
          </div>
        </div>
      )}

      {/* List Body */}
      <div className="relative">
        {groupedTracks.map((group, gIdx) => (
          <div 
            key={`${group.title || 'flat'}-${group.artist}-${gIdx}`}
          >
            {/* Album Header */}
            {showAlbumHeaders && group.title && (
              <div className={`flex items-end gap-4 px-4 py-8 bg-gradient-to-t from-white/2 to-transparent border-b border-white/5 mt-6 first:mt-0 ${
                activeAlbumMenuId === `${group.title}-${group.artist}` || activeVersionMenuId === `${group.title}-${group.artist}` 
                  ? 'relative z-50' 
                  : 'relative z-0'
              }`}>
                <img 
                  src={group.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300'} 
                  className="w-24 h-24 md:w-32 md:h-32 rounded-xl object-cover shadow-2xl"
                  alt={group.title}
                  crossOrigin="anonymous"
                />
                <div className="flex-1 space-y-1 pb-1">
                  <p className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em]">Album Collection</p>
                  <div className="flex items-center justify-between group/header">
                    <h3 className="text-xl md:text-3xl font-display font-black text-white tracking-tight">{group.title}</h3>
                    
                    {/* Album Actions Buttons */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {userPubkey && (
                        <div className="relative ml-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const albumKey = `${group.title}-${group.artist}`;
                              setActiveAlbumMenuId(activeAlbumMenuId === albumKey ? null : albumKey);
                            }}
                            className="p-1.5 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {activeAlbumMenuId === `${group.title}-${group.artist}` && (
                            <div className="absolute right-0 top-8 z-50 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left">
                              {onCloneArtist && group.tracks.some(t => t.artist === group.artist && t.pubkey !== userPubkey) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const artistTracks = tracks.filter(t => t.artist === group.artist);
                                    onCloneArtist(artistTracks, group.artist);
                                    setActiveAlbumMenuId(null);
                                  }}
                                  className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                  Import Artist
                                </button>
                              )}

                              {onCloneAlbum && group.tracks.some(t => t.pubkey !== userPubkey) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onCloneAlbum(group.tracks, group.title, group.artist);
                                    setActiveAlbumMenuId(null);
                                  }}
                                  className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                  Import Album
                                </button>
                              )}

                              {onEditAlbum && group.tracks.some(t => t.pubkey === userPubkey) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onEditAlbum(group.title, group.artist, group.tracks);
                                    setActiveAlbumMenuId(null);
                                  }}
                                  className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-zinc-500" />
                                  Edit Album Info
                                </button>
                              )}
                              {onBroadcastAlbum && group.tracks.some(t => t.pubkey === userPubkey) && (
                                <button
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    const albumKey = `${group.title}-${group.artist}`;
                                    setIsBroadcastingAlbum(albumKey);
                                    setActiveAlbumMenuId(null);
                                    try {
                                      await onBroadcastAlbum(group.title, group.artist);
                                    } finally {
                                      setIsBroadcastingAlbum(null);
                                    }
                                  }}
                                  disabled={isBroadcastingAlbum === `${group.title}-${group.artist}`}
                                  className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50"
                                >
                                  {isBroadcastingAlbum === `${group.title}-${group.artist}` ? (
                                    <Loader className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Radio className="w-3.5 h-3.5" />
                                  )}
                                  Broadcast to Network
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="text-xs md:text-sm text-zinc-400 font-bold">{group.artist}</p>
                  
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3">
                    <div className="flex items-center gap-3 text-[10px] font-mono font-bold text-zinc-500">
                      <span>{group.tracks.length} {group.tracks.length === 1 ? 'Song' : 'Songs'}</span>
                      {group.year && <span>• {group.year}</span>}
                      {group.bestVersion && (
                        <div className="relative">
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              const key = `${group.title}-${group.artist}`;
                              setActiveVersionMenuId(activeVersionMenuId === key ? null : key);
                            }}
                            className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[8px] font-black uppercase tracking-widest transition-all cursor-pointer ${
                              activeVersionMenuId === `${group.title}-${group.artist}`
                                ? 'bg-orange-500 border-orange-500 text-white'
                                : 'bg-white/5 border-white/5 text-zinc-400 hover:bg-white/10'
                            }`}
                          >
                            <span>{normalizeFormat(group.bestVersion.format || '')}</span>
                            {group.bestVersion.bitrate && (
                              <>
                                <span className="opacity-30">•</span>
                                <span>{parseInt(group.bestVersion.bitrate) >= 1000 ? (parseInt(group.bestVersion.bitrate)/1000).toFixed(1) + 'M' : group.bestVersion.bitrate.replace('kbps', '')}</span>
                              </>
                            )}
                            {group.versions.length > 1 && (
                              <span className="ml-1 opacity-50">▼</span>
                            )}
                          </button>

                          {activeVersionMenuId === `${group.title}-${group.artist}` && group.versions.length > 1 && (
                            <div className="absolute left-0 top-7 z-50 w-56 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                              <p className="px-3 py-1 text-[8px] font-black text-zinc-500 uppercase tracking-widest border-b border-white/5 mb-1">
                                Available Versions
                              </p>
                              {group.versions.map(v => {
                                const albumKey = `${group.title}-${group.artist}`;
                                const isSelected = selectedVersions[albumKey] === v.id || 
                                                   (!selectedVersions[albumKey] && v.id === `${group.bestVersion?.pubkey}:${normalizeFormat(group.bestVersion?.format || '').toUpperCase()}`);
                                return (
                                  <button
                                    key={v.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedVersions(prev => ({ ...prev, [albumKey]: v.id }));
                                      setActiveVersionMenuId(null);
                                    }}
                                    className={`w-full px-3 py-2 text-[10px] flex flex-col gap-0.5 hover:bg-white/5 transition-all cursor-pointer border-none bg-transparent ${
                                      isSelected ? 'bg-orange-500/10 text-orange-400' : 'text-zinc-400'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between font-bold">
                                      <span>{v.format}</span>
                                      {isSelected && <span className="text-[8px] text-orange-500">ACTIVE</span>}
                                    </div>
                                    <div className="text-[9px] opacity-60 truncate">
                                      by {v.pubkey.slice(0, 12)}...
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        onClick={() => onAddToQueue(group.tracks)}
                        disabled={group.tracks.length === 0}
                        className="py-1.5 px-3 bg-white/10 hover:bg-white/20 text-white font-black rounded-lg flex items-center justify-center gap-1.5 cursor-pointer transition-all text-[10px] uppercase tracking-wider disabled:opacity-40 border border-white/10"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Queue All
                      </button>
                      <button
                        onClick={() => onPlayAlbum?.(group.tracks)}
                        disabled={group.tracks.length === 0}
                        className="py-1.5 px-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black rounded-lg flex items-center justify-center gap-1.5 cursor-pointer transition-all text-[10px] uppercase tracking-wider shadow-[0_4px_12px_rgba(249,115,22,0.3)] disabled:opacity-40 border-none"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Play Album
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="divide-y divide-zinc-900/40">
              {(() => {
                const hasMultipleDiscs = group.tracks.some(t => t.discNumber && t.discNumber !== '1' && t.discNumber !== '1/1');
                
                return group.tracks.map((track, idx) => {
                  const isCurrent = currentTrack?.id === track.id;
                  const isCurrentlyPlaying = isCurrent && isPlaying;
                  
                  // Show disc separator if discNumber changes and we have multiple discs
                  const currentDisc = track.discNumber || '1';
                  const prevTrack = group.tracks[idx - 1];
                  const prevDisc = prevTrack ? (prevTrack.discNumber || '1') : null;
                  const showDiscSeparator = hasMultipleDiscs && currentDisc !== prevDisc;

                  return (
                    <React.Fragment key={track.id}>
                      {showDiscSeparator && (
                        <div className="px-4 py-2 bg-white/2 border-y border-white/5 text-[9px] font-black text-zinc-500 uppercase tracking-[0.2em]">
                          Disc {currentDisc}
                        </div>
                      )}
                      <div
                        onClick={() => onAddToQueue(track)}
                        onDoubleClick={() => onTrackSelect(track)}
                        className={`grid grid-cols-[40px_1fr_80px] md:grid-cols-[50px_1fr_90px] lg:grid-cols-[50px_1fr_120px_90px] gap-2 md:gap-4 px-2 md:px-4 py-3.5 items-center group cursor-pointer transition-colors duration-150 select-none ${
                          isCurrent 
                            ? 'bg-orange-500/5 border-l-2 border-orange-500 text-white' 
                            : 'hover:bg-[#20202A] border-l-2 border-transparent hover:border-zinc-800'
                        } ${activeMenuId === track.id ? 'relative z-50' : 'relative z-0'}`}
                        id={`track-item-row-${track.id}`}
                        style={{ 
                          WebkitAppRegion: 'no-drag'
                        } as any}
                      >
                      {/* Play / Index Button */}
                      <div className="relative w-8 h-8 flex items-center justify-center">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onTrackSelect(track);
                          }}
                          className="absolute inset-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 bg-orange-500 text-white cursor-pointer shadow-[0_2px_8px_rgba(249,115,22,0.3)] border-none"
                        >
                          {isCurrentlyPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </button>
                        <span className="text-zinc-500 font-mono text-[10px] text-center flex items-center font-bold group-hover:opacity-0 transition-opacity duration-150 select-none">
                          {hasMultipleDiscs && track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1' ? `${track.discNumber.split('/')[0]}-` : ''}
                          {(track.trackNumber || (showAlbumHeaders ? idx + 1 : idx + 1)).toString().padStart(2, '0')}
                        </span>
                      </div>

                    {/* Title & Artist */}
                    <div className="flex items-center gap-2 md:gap-3 text-left truncate">
                      {!showAlbumHeaders && (
                        <div className="relative flex-shrink-0 my-1">
                          <img
                            src={track.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60'}
                            alt={track.title}
                            className="w-9 h-9 md:w-10 md:h-10 rounded object-cover border border-white/5"
                            referrerPolicy="no-referrer"
                          />
                          {track.seenPubkeys && new Set(track.seenPubkeys.filter(Boolean)).size > 1 && (
                            <div className="absolute -top-1.5 -right-1 bg-orange-500 text-white text-[8px] font-black px-1 rounded-full border-2 border-[#16161E] shadow-lg min-w-[16px] h-[16px] flex items-center justify-center z-10">
                              {new Set(track.seenPubkeys.filter(Boolean)).size}
                            </div>
                          )}
                        </div>
                      )}
                    <div className="truncate">
                      <div className="flex items-center gap-2">
                        <p className={`text-xs md:text-sm font-semibold truncate ${isCurrent ? 'text-orange-400' : 'text-zinc-100'}`}>
                          {track.title}
                        </p>
                        {libraryPresence && (libraryPresence.has(track.sha256 || '') || (track.dTag && libraryPresence.has(`36787:${track.pubkey}:${track.dTag}`)) || track.pubkey === userPubkey) ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" title="In Library" />
                        ) : (communityPresence && (communityPresence.has(track.sha256 || '') || (track.dTag && communityPresence.has(`36787:${track.pubkey}:${track.dTag}`)))) ? (
                          <CheckCircle2 className="w-3 h-3 text-orange-500 shrink-0" title="In Community Library" />
                        ) : null}
                        <div className="flex items-center gap-1 px-1 py-0.5 bg-white/5 rounded text-[7px] font-black text-zinc-500 uppercase tracking-tighter shrink-0 border border-white/5">

                          <span>{normalizeFormat(track.format || '')}</span>
                          {track.bitrate && (
                            <>
                              <span className="opacity-20">•</span>
                              <span>{parseInt(track.bitrate) >= 1000 ? (parseInt(track.bitrate)/1000).toFixed(1) + 'M' : track.bitrate.replace('kbps', '')}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <p className="text-[10px] md:text-xs text-zinc-400 truncate mt-0.5">
                        {track.artist}
                        {track.year && !showAlbumHeaders && <span className="ml-2 px-1.5 py-0.5 bg-white/5 text-zinc-500 rounded text-[9px] font-mono">{track.year}</span>}
                      </p>
                    </div>
                    </div>

                    {/* Album */}
                    <div className="text-zinc-400 text-xs truncate text-left hidden lg:block">
                      {!showAlbumHeaders && track.album}
                    </div>

                    {/* Duration and Menu Actions */}
                    <div className="flex items-center justify-end gap-3">
                      <div className="relative flex items-center justify-end min-w-[64px] h-8">
                        {/* Micro social specs */}
                        <div className="absolute right-0 flex items-center gap-2.5 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onLike(track.id);
                            }}
                            className="p-1 rounded text-zinc-500 hover:text-rose-500 hover:bg-zinc-800 transition-colors cursor-pointer border-none bg-transparent"
                            title="Like publication"
                          >
                            <Heart className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Static duration label */}
                        <span className="text-xs text-zinc-500 font-mono group-hover:opacity-0 transition-opacity duration-150 select-none">
                          {formatDuration(track.duration)}
                        </span>
                      </div>

                      {/* Dropdown Details Actions */}
                      <div className="relative">
                        <button
                          onClick={(e) => toggleMenu(e, track.id)}
                          className="p-1 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 rounded cursor-pointer transition-colors border-none bg-transparent"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {activeMenuId === track.id && (
                          <div className={`absolute right-0 w-48 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-1 z-50 text-left ${
                            (gIdx === groupedTracks.length - 1) && (idx >= group.tracks.length - 2)
                              ? 'bottom-6'
                              : 'top-6'
                          }`}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onTrackSelect(track);
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-xs text-orange-400 hover:bg-orange-500/10 rounded-lg cursor-pointer flex items-center gap-2 transition-colors font-bold"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              Play Now
                            </button>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onPlayNext(track);
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors"
                            >
                              <Play className="w-3.5 h-3.5 text-zinc-500" />
                              Play Next
                            </button>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddToQueue(track);
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5 text-zinc-500" />
                              Add to Queue
                            </button>

                            {onPinTrack && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPinTrack(track);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-t border-white/5 mt-1 pt-2"
                              >
                                <Star className={`w-3.5 h-3.5 ${
                                  musicalProfile?.pinnedTracks.includes(track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id) 
                                    ? 'fill-current text-orange-500' 
                                    : 'text-zinc-500'
                                }`} />
                                {musicalProfile?.pinnedTracks.includes(track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id) 
                                  ? 'Unpin from Profile' 
                                  : 'Pin to Profile'}
                              </button>
                            )}

                            {onOpenAlbum && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenAlbum(track.album || 'Unknown Album', track.artist, track.year);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors"
                              >
                                <Disc className="w-3.5 h-3.5 text-zinc-500" />
                                Open Album
                              </button>
                            )}

                            {onOpenArtist && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenArtist(track.artist, track.pubkey);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors"
                              >
                                <User className="w-3.5 h-3.5 text-zinc-500" />
                                Open Artist
                              </button>
                            )}

                            {onCloneTrack && userPubkey && track.pubkey !== userPubkey && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCloneTrack(track);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                Add to My Library
                              </button>
                            )}

                            {onViewMetadata && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onViewMetadata(track);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors"
                              >
                                <Tag className="w-3.5 h-3.5 text-zinc-500" />
                                View Metadata
                              </button>
                            )}

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSharingTrack(track);
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-xs text-orange-400 hover:bg-orange-500/10 rounded-lg cursor-pointer flex items-center gap-2 transition-colors font-bold"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              Share
                            </button>

                            {userPlaylists.length > 0 && (
                              <div className="border-t border-white/5 my-1 pt-1">
                                <p className="px-3 py-1 text-[9px] uppercase font-mono tracking-widest text-zinc-500 font-semibold">
                                  Curation List
                                </p>
                                {userPlaylists.map(pl => (
                                  <button
                                    key={pl.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onAddTrackToPlaylist(track.id, pl.id);
                                      setActiveMenuId(null);
                                    }}
                                    className="w-full text-left px-3 py-1 text-[11px] text-zinc-400 hover:bg-orange-500/10 hover:text-orange-400 rounded cursor-pointer transition-colors truncate"
                                  >
                                    + {pl.title}
                                  </button>
                                ))}
                              </div>
                            )}

                            {onEditTrack && userPubkey && track.pubkey === userPubkey && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditTrack(track);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-orange-400 hover:bg-orange-500/10 rounded-lg cursor-pointer flex items-center gap-2 border-t border-white/5 pt-1.5"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit track info
                              </button>
                            )}
                            {onDeleteTrack && track.id.startsWith('local-') && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteTrack(track.id);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer flex items-center gap-2 mt-1 border-t border-rose-500/10 pt-1.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete track file
                              </button>
                            )}
                            {onRemoveFromLibrary && userPubkey && track.pubkey === userPubkey && !track.id.startsWith('local-') && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveFromLibrary(track);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer flex items-center gap-2 mt-1 border-t border-rose-500/10 pt-1.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove from library
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </React.Fragment>
                );
              })
            })()}
          </div>
          </div>
          ))}
          </div>
      
      {sharingTrack && (
        <ShareModal
          track={sharingTrack}
          onClose={() => setSharingTrack(null)}
          onBroadcast={handleBroadcast}
          isBroadcasting={isBroadcasting === sharingTrack.id}
          userPubkey={userPubkey}
        />
      )}
    </div>
  );
});

export default TrackList;
