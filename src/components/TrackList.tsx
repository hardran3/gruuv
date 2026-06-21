/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Play, Pause, Heart, Plus, Clock, MoreVertical, Trash2, Radio, Loader, Share2, Disc, User, Users, Music, Layers, Star, CheckCircle2, Tag } from 'lucide-react';
import { Track, Playlist, AudioSettings } from '../types';
import React, { useState, memo, useRef } from 'react';
import ShareModal from './ShareModal';
import AlbumArt from './AlbumArt';
import { groupTracksIntoAlbums, groupTracksByVersion, normalizeFormat, sortTracks } from '../utils/grouping';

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
  onBroadcastAlbum?: (albumName: string, artistName: string) => Promise<void>;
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
  audioSettings?: AudioSettings;
  onPinTrack?: (track: Track) => void;
  onPinAlbum?: (title: string, artist: string) => void;
  musicalProfile?: import('../types').MusicalProfile | null;
  preserveOrder?: boolean;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
  onViewMetadata?: (track: Track) => void;
  heroAlbum?: import('../utils/grouping').AlbumGroup;
}

const TrackList = memo(function TrackList({
  tracks,
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayNext,
  onAddToQueue,
  onLike,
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
  audioSettings,
  onPinTrack,
  onPinAlbum,
  musicalProfile,
  preserveOrder = false,
  libraryPresence,
  communityPresence,
  onViewMetadata,
  heroAlbum
}: TrackListProps) {
  // Trigger initial fetch if provided
  React.useEffect(() => {
    onNearEnd?.();
  }, []);

  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({}); // albumKey -> format
  const [activeVersionMenuId, setActiveVersionMenuId] = useState<string | null>(null);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [activeAlbumMenuId, setActiveAlbumMenuId] = useState<string | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState<string | null>(null);
  const [isBroadcastingAlbum, setIsBroadcastingAlbum] = useState<string | null>(null);
  const [sharingTrack, setSharingTrack] = useState<Track | null>(null);
  const isFullAlbum = !!heroAlbum || showAlbumHeaders;
  
  const versionMenuRef = useRef<HTMLDivElement | null>(null);

  const [displayLimit, setDisplayLimit] = useState(200);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = React.useCallback((node: HTMLDivElement | null) => {
    if (observerRef.current) observerRef.current.disconnect();
    if (node) {
      observerRef.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
          setDisplayLimit(prev => prev + 100);
        }
      }, { threshold: 0.1 });
      observerRef.current.observe(node);
    }
  }, []);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (versionMenuRef.current && !versionMenuRef.current.contains(e.target as Node)) {
        setActiveVersionMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Grouping logic
  const groupedTracks = React.useMemo(() => {
    let result: Array<{
      title: string | null;
      artist?: string;
      year?: string;
      image?: string;
      tracks: Track[];
      bestVersion?: Track;
      versions: any[];
      id: string;
      rawAlbum: any;
    }> = [];

    if (!showAlbumHeaders) {
      const trackGroups = groupTracksByVersion(tracks, audioSettings, userPubkey);
      let flatTracks = trackGroups.map(tg => tg.bestVersion);
      if (!preserveOrder) {
        flatTracks = flatTracks.sort(sortTracks);
      }
      result = [{ 
        title: null, 
        tracks: flatTracks, 
        bestVersion: undefined, 
        versions: [] as any[],
        id: 'flat-list',
        rawAlbum: null
      }];
    } else {
      const albums = groupTracksIntoAlbums(tracks, audioSettings, userPubkey);
      
      result = albums.map(album => {
        const albumKey = `${album.name}-${album.artist}`;
        const activeFormat = selectedVersions[albumKey]; 
        
        let albumTracksForGroup: Track[] = [];
        let displayBestVersion = album.bestVersion;

        if (activeFormat) {
          // Filter by the selected format, ensuring UNKNOWN handles empty strings correctly
          albumTracksForGroup = album.tracks.filter(t => {
            const trackFormat = normalizeFormat(t.format || '').toUpperCase() || 'UNKNOWN';
            return trackFormat === activeFormat;
          });
          if (albumTracksForGroup.length > 0) {
            displayBestVersion = albumTracksForGroup[0];
          }
        } else {
          albumTracksForGroup = album.tracks;
        }

        const trackGroups = groupTracksByVersion(albumTracksForGroup, audioSettings, userPubkey);
        
        return {
          title: album.name,
          artist: album.artist,
          year: album.year,
          image: album.image,
          tracks: trackGroups.map(tg => tg.bestVersion),
          bestVersion: displayBestVersion,
          versions: album.versions,
          id: album.id,
          rawAlbum: album
        };
      });
    }

    if (!showAlbumHeaders) {
      result[0].tracks = result[0].tracks.slice(0, displayLimit);
    } else {
      let count = 0;
      result = result.filter(album => {
        if (count >= displayLimit) return false;
        count += album.tracks.length;
        return true;
      });
    }
    
    return result;
  }, [tracks, showAlbumHeaders, audioSettings, userPubkey, selectedVersions, preserveOrder, displayLimit]);

  const flatTrackIds = React.useMemo(() => {
    return groupedTracks.flatMap(g => g.tracks).map(t => t.id);
  }, [groupedTracks]);

  const userPlaylists = playlists.filter(p => p.creator === userPubkey || p.creator === 'Local User');

  const handleBroadcast = async (track: Track) => {
    if (!onBroadcastTrack) return;
    setIsBroadcasting(track.id);
    try { await onBroadcastTrack(track); }
    finally { setIsBroadcasting(null); setActiveMenuId(null); }
  };

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  const heroAlbumData = React.useMemo(() => {
    if (!heroAlbum) return null;
    const albumKey = `${heroAlbum.name}-${heroAlbum.artist}`;
    const activeFormat = selectedVersions[albumKey];
    
    let resultTracks = heroAlbum.tracks;
    let bestVersion = heroAlbum.bestVersion;

    if (activeFormat) {
      resultTracks = heroAlbum.tracks.filter(t => {
        const trackFormat = normalizeFormat(t.format || '').toUpperCase() || 'UNKNOWN';
        return trackFormat === activeFormat;
      });
      if (resultTracks.length > 0) bestVersion = resultTracks[0];
    }
    
    const trackGroups = groupTracksByVersion(resultTracks, audioSettings, userPubkey);

    return {
      tracks: trackGroups.map(tg => tg.bestVersion),
      bestVersion,
      versions: heroAlbum.versions,
      key: albumKey
    };
  }, [heroAlbum, selectedVersions, audioSettings, userPubkey]);

  return (
    <div className="w-full text-zinc-300">
      {/* Hero Album Header: Used for full album drill-down view */}
      {heroAlbum && heroAlbumData && (
        <div className="space-y-6 text-left animate-fade-in mb-8">
          <div className={`flex flex-col gap-6 border-b border-white/5 pb-8 ${activeAlbumMenuId === 'hero' || activeVersionMenuId === 'hero' ? 'relative z-50' : 'relative z-0'}`}>
            <div className="flex flex-col md:flex-row items-start md:items-end gap-6">
              <AlbumArt src={heroAlbum.image} className="w-32 h-32 md:w-48 md:h-48 rounded-2xl object-cover shadow-2xl border border-white/5 shrink-0 self-start md:self-auto" alt={heroAlbum.name} />
              
              <div className="flex-1 space-y-2 md:pb-2 w-full">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 group/header">
                  <h3 className="text-3xl md:text-5xl font-display font-black text-white tracking-tight break-words">{heroAlbum.name}</h3>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button 
                      onClick={(e) => { e.stopPropagation(); onPlayAlbum?.(heroAlbumData.tracks); }}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-[10px] font-black transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"
                    >
                      <Play className="w-3 h-3 fill-current" /> PLAY
                    </button>
                    <button 
                      onClick={(e) => { e.stopPropagation(); onAddToQueue(heroAlbumData.tracks); }}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-zinc-300 rounded-lg text-[10px] font-black transition-all border border-white/5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> QUEUE
                    </button>
                    <div className="relative ml-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); setActiveAlbumMenuId(activeAlbumMenuId === 'hero' ? null : 'hero'); }}
                        className="p-1.5 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-all cursor-pointer border border-white/5 bg-transparent"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      {activeAlbumMenuId === 'hero' && (
                        <div className="absolute right-0 top-10 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                          <div className="space-y-0.5">
                            {onCloneAlbum && heroAlbum.tracks.some(t => t.pubkey !== userPubkey) && (
                              <button onClick={(e) => { e.stopPropagation(); onCloneAlbum(heroAlbum.tracks, heroAlbum.name, heroAlbum.artist); setActiveAlbumMenuId(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"><Plus className="w-3.5 h-3.5 text-zinc-500" />Import Album</button>
                            )}
                            {onPinAlbum && (
                              <button onClick={(e) => { e.stopPropagation(); onPinAlbum(heroAlbum.name, heroAlbum.artist); setActiveAlbumMenuId(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"><Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedAlbums.some(a => a.title === heroAlbum.name && a.artist === heroAlbum.artist) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />{musicalProfile?.pinnedAlbums.some(a => a.title === heroAlbum.name && a.artist === heroAlbum.artist) ? 'Unpin Album' : 'Pin Album to Profile'}</button>
                            )}
                            {onEditAlbum && (
                              <button onClick={(e) => { e.stopPropagation(); onEditAlbum(heroAlbum.name, heroAlbum.artist, heroAlbum.tracks); setActiveAlbumMenuId(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"><Tag className="w-3.5 h-3.5 text-zinc-500" />Album Info & Metadata</button>
                            )}
                            {onBroadcastAlbum && userPubkey && heroAlbum.tracks.some(t => t.pubkey === userPubkey) && (
                              <button onClick={async (e) => { e.stopPropagation(); setIsBroadcastingAlbum('hero'); setActiveAlbumMenuId(null); try { await onBroadcastAlbum(heroAlbum.name, heroAlbum.artist); } finally { setIsBroadcastingAlbum(null); } }} disabled={isBroadcastingAlbum === 'hero'} className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50 border-none bg-transparent">
                                {isBroadcastingAlbum === 'hero' ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}Broadcast Update
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
                  <div className="flex items-center gap-2 text-orange-500"><Users className="w-4 h-4" /><span>{heroAlbum.artist}</span></div>
                  {heroAlbum.year && <div className="flex items-center gap-2 text-zinc-500"><Disc className="w-4 h-4" /><span>{heroAlbum.year}</span></div>}
                  <div className="flex items-center gap-2 text-zinc-500"><Music className="w-4 h-4" /><span>{heroAlbumData.tracks.length} Tracks</span></div>
                  {heroAlbum.versions.length > 1 && (
                    <div className="flex items-center gap-2 relative" ref={activeVersionMenuId === 'hero' ? versionMenuRef : null}>
                      <span className="opacity-30">•</span>
                      <button onClick={(e) => { e.stopPropagation(); setActiveVersionMenuId(activeVersionMenuId === 'hero' ? null : 'hero'); }} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black border transition-all cursor-pointer ${ activeVersionMenuId === 'hero' ? 'bg-orange-500 border-orange-500 text-white' : 'bg-orange-500/10 border-orange-500/20 text-orange-400 hover:bg-orange-500/20' }`}>
                        <span>{selectedVersions[heroAlbumData.key] || normalizeFormat(heroAlbumData.bestVersion?.format || '')}</span>
                        {heroAlbumData.bestVersion?.bitrate && <><span className="opacity-30">•</span><span>{parseInt(heroAlbumData.bestVersion.bitrate) >= 1000 ? (parseInt(heroAlbumData.bestVersion.bitrate)/1000).toFixed(1) + 'M' : heroAlbumData.bestVersion.bitrate.replace('kbps', '')}</span></>}
                        <span className="ml-0.5 opacity-50 text-[7px]">▼</span>
                      </button>
                      {activeVersionMenuId === 'hero' && (
                        <div className="absolute left-4 top-9 z-50 w-56 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                          <p className="px-3 py-1 text-[8px] font-black text-zinc-500 uppercase tracking-widest border-b border-white/5 mb-1">Available Versions</p>
                          {heroAlbum.versions.map(v => {
                            const currentBestFormat = normalizeFormat(heroAlbum.bestVersion!.format || '').toUpperCase() || 'UNKNOWN';
                            const isSelected = selectedVersions[heroAlbumData.key] === v.id || (!selectedVersions[heroAlbumData.key] && v.id === currentBestFormat);
                            return (
                              <button key={v.id} onClick={(e) => { e.stopPropagation(); setSelectedVersions(prev => ({ ...prev, [heroAlbumData.key]: v.id })); setActiveVersionMenuId(null); }} className={`w-full px-3 py-2 text-[10px] flex flex-col gap-0.5 hover:bg-white/5 transition-all cursor-pointer border-none bg-transparent ${ isSelected ? 'bg-orange-500/10 text-orange-400' : 'text-zinc-400' }`}>
                                <div className="flex items-center justify-between font-bold"><span>{v.format}</span>{isSelected && <span className="text-[8px] text-orange-500">ACTIVE</span>}</div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* List Header */}
      {!isFullAlbum && (
        <div className="grid grid-cols-[1fr_80px] md:grid-cols-[1fr_90px] lg:grid-cols-[1.5fr_1fr_120px] gap-2 md:gap-4 px-2 md:px-4 py-2 border-b border-white/5 text-[10px] font-bold uppercase tracking-widest text-zinc-500 font-mono items-center">
          <div className="text-left">Track</div>
          <div className="text-left hidden lg:block">Album</div>
          <div className="text-right flex items-center justify-end gap-1">
            <Clock className="w-3.5 h-3.5" />
          </div>
        </div>
      )}

      {/* List Body */}
      <div className="relative">
        {(heroAlbum && heroAlbumData ? [{
          title: null,
          artist: heroAlbum.artist,
          tracks: heroAlbumData.tracks,
          id: 'hero-list',
          versions: [],
          rawAlbum: heroAlbum
        }] : groupedTracks).map((group, gIdx) => (
          <div key={`${group.title || 'flat'}-${group.artist}-${gIdx}`}>
            {/* Album Header */}
            {showAlbumHeaders && group.title && !heroAlbum ? (
              <div className={`flex flex-col sm:flex-row items-start sm:items-end gap-4 px-4 py-8 bg-gradient-to-t from-white/2 to-transparent border-b border-white/5 mt-6 first:mt-0 ${
                activeAlbumMenuId === `${group.title}-${group.artist}` || activeVersionMenuId === `${group.title}-${group.artist}` 
                  ? 'relative z-50' 
                  : 'relative z-0'
              }`}>
                <AlbumArt
                 src={group.image}
                 className="w-24 h-24 md:w-32 md:h-32 rounded-xl object-cover shadow-2xl shrink-0 self-start sm:self-auto"
                 alt={group.title}
                />
                <div className="flex-1 space-y-1 pb-1 w-full">
                  <p className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em]">Album Collection</p>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 group/header">
                    <h3 className="text-xl md:text-3xl font-display font-black text-white tracking-tight break-words">{group.title}</h3>
                    
                    {/* Album Actions Buttons */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="relative ml-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const albumKey = `${group.title}-${group.artist}`;
                            setActiveAlbumMenuId(activeAlbumMenuId === albumKey ? null : albumKey);
                          }}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer border-none bg-transparent ${
                            activeAlbumMenuId === `${group.title}-${group.artist}` ? 'text-white bg-white/10' : 'text-zinc-600 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {activeAlbumMenuId === `${group.title}-${group.artist}` && (
                          <div className="absolute right-0 top-8 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                            <div className="space-y-0.5">
                            {onCloneArtist && group.tracks.some(t => t.artist === group.artist && t.pubkey !== userPubkey) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const artistTracks = tracks.filter(t => t.artist === group.artist);
                                  const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                                  onCloneArtist(deduped, group.artist);
                                  setActiveAlbumMenuId(null);
                                }}
                                className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                              >
                                <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                Import Artist
                              </button>
                            )}
                            {onCloneAlbum && group.tracks.some(t => t.pubkey !== userPubkey) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCloneAlbum(group.rawAlbum?.tracks || group.tracks, group.title!, group.artist!);
                                  setActiveAlbumMenuId(null);
                                }}
                                className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                              >
                                <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                Import Album
                              </button>
                            )}
                            {onEditAlbum && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditAlbum(group.title!, group.artist!, group.rawAlbum?.tracks || group.tracks);
                                  setActiveAlbumMenuId(null);
                                }}
                                className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"
                              >
                                <Tag className="w-3.5 h-3.5 text-zinc-500" />
                                Album Info & Metadata
                              </button>
                            )}
                            {onBroadcastAlbum && userPubkey && group.tracks.some(t => t.pubkey === userPubkey) && (
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const albumKey = `${group.title}-${group.artist}`;
                                  setIsBroadcastingAlbum(albumKey);
                                  try { await onBroadcastAlbum(group.title!, group.artist!); }
                                  finally { setIsBroadcastingAlbum(null); setActiveAlbumMenuId(null); }
                                }}
                                disabled={isBroadcastingAlbum === `${group.title}-${group.artist}`}
                                className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50 border-none bg-transparent"
                              >
                                {isBroadcastingAlbum === `${group.title}-${group.artist}` ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}
                                Broadcast Update
                              </button>
                            )}
                            </div>
                          </div>
                        )}
                      </div>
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
                            <span>{selectedVersions[`${group.title}-${group.artist}`] || normalizeFormat(group.bestVersion.format || '')}</span>
                            {group.bestVersion.bitrate && (
                              <>
                                <span className="opacity-30">•</span>
                                <span>{parseInt(group.bestVersion.bitrate) >= 1000 ? (parseInt(group.bestVersion.bitrate)/1000).toFixed(1) + 'M' : group.bestVersion.bitrate.replace('kbps', '')}</span>
                              </>
                            )}
                            {group.versions.length > 1 && <span className="ml-1 opacity-50">▼</span>}
                          </button>

                          {activeVersionMenuId === `${group.title}-${group.artist}` && group.versions.length > 1 && (
                            <div className="absolute left-0 top-7 z-50 w-56 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                              <p className="px-3 py-1 text-[8px] font-black text-zinc-500 uppercase tracking-widest border-b border-white/5 mb-1">Available Versions</p>
                              {group.versions.map(v => {
                                const albumKey = `${group.title}-${group.artist}`;
                                const currentBestFormat = normalizeFormat(group.bestVersion!.format || '').toUpperCase() || 'UNKNOWN';
                                const isSelected = selectedVersions[albumKey] === v.id || (!selectedVersions[albumKey] && v.id === currentBestFormat);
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
            ) : null}

            {/* Tracks List */}
            <div className="divide-y divide-zinc-900/40">
              {(() => {
                const hasMultipleDiscs = isFullAlbum && group.tracks.some(t => t.discNumber && t.discNumber !== '1' && t.discNumber !== '1/1');
                return group.tracks.map((track, idx) => {
                  const isCurrent = currentTrack?.id === track.id;
                  const currentDisc = track.discNumber || '1';
                  const showDiscSeparator = hasMultipleDiscs && currentDisc !== (group.tracks[idx - 1]?.discNumber || '1');
                  const totalTracks = flatTrackIds.length;
                  
                  return (
                    <React.Fragment key={track.id}>
                      {showDiscSeparator && (
                        <div className="px-4 py-3 bg-zinc-900/20 border-y border-white/5 flex items-center gap-2">
                          <Disc className="w-3.5 h-3.5 text-orange-500" />
                          <span className="text-[10px] font-black text-zinc-500 uppercase tracking-[0.2em]">Disc {currentDisc}</span>
                        </div>
                      )}
                      <div
                        onClick={() => onAddToQueue(track)}
                        onDoubleClick={() => onTrackSelect(track)}
                        className={`${
                          isFullAlbum 
                            ? 'grid grid-cols-[40px_1fr_80px] md:grid-cols-[50px_1fr_90px] lg:grid-cols-[50px_1.5fr_1fr_120px]' 
                            : 'grid grid-cols-[1fr_80px] md:grid-cols-[1fr_90px] lg:grid-cols-[1.5fr_1fr_120px]'
                        } gap-2 md:gap-4 px-2 md:px-4 py-3.5 items-center group cursor-pointer transition-colors duration-150 select-none ${
                          isCurrent ? 'bg-orange-500/5 border-l-2 border-orange-500 text-white' : 'hover:bg-[#20202A] border-l-2 border-transparent hover:border-zinc-800'
                        } ${activeMenuId === track.id ? 'relative z-50' : 'relative z-0'}`}
                      >
                        {isFullAlbum && (
                          <div className="relative w-8 h-8 flex items-center justify-center">
                            <button
                              onClick={(e) => { e.stopPropagation(); onTrackSelect(track); }}
                              className="absolute inset-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 bg-orange-500 text-white cursor-pointer shadow-[0_2px_8px_rgba(249,115,22,0.3)] border-none"
                            >
                              {isCurrent && isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
                            </button>
                            <span className="text-zinc-500 font-mono text-[10px] text-center flex items-center font-bold group-hover:opacity-0 transition-opacity duration-150 select-none">
                              {hasMultipleDiscs && track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1' ? `${track.discNumber.split('/')[0]}-` : ''}
                              {(track.trackNumber || idx + 1).toString().padStart(2, '0')}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center gap-2 md:gap-3 text-left truncate">
                          {!heroAlbum && (
                            <div className="relative group/art w-9 h-9 md:w-10 md:h-10 shrink-0">
                              <AlbumArt src={track.image} className="w-9 h-9 md:w-10 md:h-10 rounded object-cover border border-white/5" />
                              {!isFullAlbum && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); onTrackSelect(track); }}
                                  className="absolute inset-0 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 group-hover/art:opacity-100 transition-opacity duration-150 bg-black/60 text-white cursor-pointer border-none"
                                >
                                  {isCurrent && isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                                </button>
                              )}
                            </div>
                          )}
                          <div className="truncate">
                            <div className="flex items-center gap-2">
                              <p className={`text-xs md:text-sm font-semibold truncate ${isCurrent ? 'text-orange-400' : 'text-zinc-100'}`}>{track.title}</p>
                              {(libraryPresence?.has(track.sha256 || '') || (track.dTag && libraryPresence?.has(`36787:${track.pubkey}:${track.dTag}`)) || track.pubkey === userPubkey) ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" title="In your library" />
                              ) : (communityPresence?.has(track.sha256 || '') || (track.dTag && communityPresence?.has(`36787:${track.pubkey}:${track.dTag}`))) && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-orange-500 shrink-0 opacity-50" title="In community library" />
                              )}
                              {track.format && (
                                <div className="hidden md:flex items-center gap-1 px-1 py-0.5 bg-white/5 rounded text-[7px] font-black text-zinc-500 uppercase tracking-tighter shrink-0 border border-white/5">
                                  <span>{normalizeFormat(track.format)}</span>
                                  {track.bitrate && <><span className="opacity-20">•</span><span>{parseInt(track.bitrate) >= 1000 ? (parseInt(track.bitrate)/1000).toFixed(1) + 'M' : track.bitrate.replace('kbps', '')}</span></>}
                                </div>
                              )}
                            </div>
                            <p className="text-[10px] md:text-xs text-zinc-400 truncate mt-0.5">{track.artist}</p>
                          </div>
                        </div>

                        <div className="text-zinc-400 text-xs truncate text-left hidden lg:block">{!heroAlbum && track.album}</div>

                        <div className="flex items-center justify-end gap-3">
                          <div className="flex items-center justify-end gap-3 h-8">
                            <button
                              onClick={(e) => { e.stopPropagation(); onLike(track.id); }}
                              className={`p-3 -m-2 rounded transition-all cursor-pointer border-none bg-transparent flex items-center gap-1 pointer-events-auto ${
                                track.userLiked
                                  ? 'text-rose-500'
                                  : 'text-zinc-500 hover:text-rose-500 hover:bg-zinc-800'
                              }`}
                            >
                              <Heart className={`w-4 h-4 pointer-events-none ${track.userLiked ? 'fill-current' : ''}`} />
                              {(track.likesCount || 0) > 0 && <span className="text-[10px] font-bold font-mono pointer-events-none">{track.likesCount}</span>}
                            </button>
                            <span className="text-xs text-zinc-500 font-mono select-none pl-1">
                              {formatDuration(track.duration)}
                            </span>
                          </div>

                          <div className="relative">
                            <button onClick={(e) => { e.stopPropagation(); setActiveMenuId(activeMenuId === track.id ? null : track.id); }} className="p-1 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 rounded cursor-pointer transition-colors border-none bg-transparent pointer-events-auto">
                              <MoreVertical className="w-4 h-4 pointer-events-none" />
                            </button>
                            {activeMenuId === track.id && (
                              <div className={`absolute right-0 w-48 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-1 z-50 text-left ${ (idx > (group.tracks.length - 5) && totalTracks > 10) ? 'bottom-6' : 'top-6' }`}>
                                <button onClick={(e) => { e.stopPropagation(); onTrackSelect(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-orange-400 hover:bg-orange-500/10 rounded-lg cursor-pointer flex items-center gap-2 transition-colors font-bold border-none bg-transparent"><Play className="w-3.5 h-3.5 fill-current" />Play Now</button>
                                <button onClick={(e) => { e.stopPropagation(); onPlayNext(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-none bg-transparent"><Play className="w-3.5 h-3.5 text-zinc-500" />Play Next</button>
                                <button onClick={(e) => { e.stopPropagation(); onAddToQueue(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-none bg-transparent"><Plus className="w-3.5 h-3.5 text-zinc-500" />Add to Queue</button>
                                
                                {onPinTrack && (
                                  <button onClick={(e) => { e.stopPropagation(); onPinTrack(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-t border-white/5 mt-1 pt-2 bg-transparent border-x-none border-b-none">
                                    <Star className={`w-3.5 h-3.5 ${ musicalProfile?.pinnedTracks.includes(track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                                    {musicalProfile?.pinnedTracks.includes(track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id) ? 'Unpin from Profile' : 'Pin to Profile'}
                                  </button>
                                )}

                                {onOpenAlbum && <button onClick={(e) => { e.stopPropagation(); onOpenAlbum(track.album || 'Unknown Album', track.artist, track.year); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-none bg-transparent"><Disc className="w-3.5 h-3.5 text-zinc-500" />Open Album</button>}
                                {onOpenArtist && <button onClick={(e) => { e.stopPropagation(); onOpenArtist(track.artist, track.pubkey); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-none bg-transparent"><User className="w-3.5 h-3.5 text-zinc-500" />Open Artist</button>}
                                
                                {onCloneTrack && userPubkey && track.pubkey !== userPubkey && (
                                  <button onClick={(e) => { e.stopPropagation(); onCloneTrack(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-none bg-transparent"><Plus className="w-3.5 h-3.5 text-zinc-500" />Add to My Library</button>
                                )}

                                {(onEditTrack || onViewMetadata) && (
                                  <button onClick={(e) => { e.stopPropagation(); if (onEditTrack) onEditTrack(track); else if (onViewMetadata) onViewMetadata(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-lg cursor-pointer flex items-center gap-2 transition-colors border-t border-white/5 pt-1.5 bg-transparent border-x-none border-b-none"><Tag className="w-3.5 h-3.5 text-zinc-500" />Track Info & Metadata</button>
                                )}

                                <button onClick={(e) => { e.stopPropagation(); setSharingTrack(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-orange-400 hover:bg-orange-500/10 rounded-lg cursor-pointer flex items-center gap-2 transition-colors font-bold mt-1 border-none bg-transparent"><Share2 className="w-3.5 h-3.5" />Share</button>

                                {userPlaylists.length > 0 && (
                                  <div className="border-t border-white/5 my-1 pt-1"><p className="px-3 py-1 text-[9px] uppercase font-mono tracking-widest text-zinc-500 font-semibold">Curate Track into</p>
                                    {userPlaylists.map(pl => <button key={pl.id} onClick={(e) => { e.stopPropagation(); onAddTrackToPlaylist(track.id, pl.id); setActiveMenuId(null); }} className="w-full text-left px-3 py-1 text-[11px] text-zinc-400 hover:bg-orange-500/10 hover:text-orange-400 rounded cursor-pointer transition-colors truncate border-none bg-transparent">+ {pl.title}</button>)}
                                  </div>
                                )}

                                {onDeleteTrack && track.id.startsWith('local-') && <button onClick={(e) => { e.stopPropagation(); onDeleteTrack(track.id); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer flex items-center gap-2 mt-1 border-t border-rose-500/10 pt-1.5 bg-transparent border-x-none border-b-none"><Trash2 className="w-3.5 h-3.5" />Delete track file</button>}
                                {onRemoveFromLibrary && userPubkey && track.pubkey === userPubkey && !track.id.startsWith('local-') && <button onClick={(e) => { e.stopPropagation(); onRemoveFromLibrary(track); setActiveMenuId(null); }} className="w-full px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer flex items-center gap-2 mt-1 border-t border-rose-500/10 pt-1.5 bg-transparent border-x-none border-b-none"><Trash2 className="w-3.5 h-3.5" />Remove from library</button>}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                });
              })()}
            </div>
          </div>
        ))}
        {/* Sentinel for infinite scroll */}
        <div ref={sentinelRef} className="h-10 w-full shrink-0" />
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
