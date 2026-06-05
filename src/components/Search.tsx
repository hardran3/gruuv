/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect, memo, useDeferredValue } from 'react';
import { 
  Search as SearchIcon, 
  Users, 
  Disc, 
  Layers,
  Loader,
  ArrowLeft,
  Play,
  Plus,
  MoreVertical,
  Music,
  Radio,
  Pencil,
  Sparkle,
  Star
} from 'lucide-react';
import { Track, Playlist, NostrProfile, AudioSettings } from '../types';
import TrackList from './TrackList';
import ArtistCollage from './ArtistCollage';
import { nostrClient } from '../utils/nostr';
import { AlbumGroup, normalizeFormat, sortTracks, groupTracksByVersion } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface SearchProps {
  isActive: boolean;
  tracks: Track[];
  albums: AlbumGroup[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onLike: (trackId: string) => void;
  onZapClick: (track: Track) => void;
  playlists: Playlist[];
  profiles: Record<string, NostrProfile>;
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onSelectPlaylist: (playlist: Playlist) => void;
  onCloneTrack?: (track: Track) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (albumName: string, albumArtist: string, exactTracks?: Track[]) => void;
  onBroadcastTrack?: (track: Track) => Promise<void>;
  onBroadcastAlbum?: (albumName: string, albumArtist: string) => Promise<void>;
  onOpenAlbum?: (album: string, artist: string, year: string | null) => void;
  onOpenArtist?: (artist: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  userPubkey?: string;
  audioSettings?: AudioSettings;
  onPinTrack?: (track: Track) => void;
  onPinAlbum?: (title: string, artist: string) => void;
  onPinArtist?: (artist: string) => void;
  onPinPlaylist?: (dTag: string) => void;
  musicalProfile?: import('../types').MusicalProfile | null;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
}

type SearchTab = 'artists' | 'albums' | 'playlists' | 'tracks';

const Search = memo(function Search({
  isActive,
  tracks,
  albums,
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayNext,
  onAddToQueue,
  onLike,
  onZapClick,
  onSelectPlaylist,
  playlists,
  profiles,
  onAddTrackToPlaylist,
  onCloneTrack,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  onBroadcastTrack,
  onBroadcastAlbum,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  userPubkey,
  audioSettings,
  onPinTrack,
  onPinAlbum,
  onPinArtist,
  onPinPlaylist,
  musicalProfile,
  libraryPresence,
  communityPresence
}: SearchProps) {
  const [activeTab, setActiveTab] = useState<SearchTab>('artists');
  const [drillDownView, setDrillDownView] = useState<{ type: 'album' | 'artist'; value: string; year?: string | null } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const isStale = searchQuery !== deferredSearchQuery;
  const [isSearchingNetwork, setIsSearchingNetwork] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [activeVersionMenu, setActiveVersionMenu] = useState<boolean>(false);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const versionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Reset drilldown and selection when query changes
    setDrillDownView(null);
    setSelectedVersion(null);
  }, [deferredSearchQuery]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
      if (versionMenuRef.current && !versionMenuRef.current.contains(e.target as Node)) {
        setActiveVersionMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchFilteredTracks = useMemo(() => {
    if (!isActive || !deferredSearchQuery || deferredSearchQuery.trim().length < 3) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    return tracks.filter(t => 
      !t.deleted && (
        t.title.toLowerCase().includes(query) ||
        t.artist.toLowerCase().includes(query) ||
        (t.albumArtist || '').toLowerCase().includes(query) ||
        (t.album || '').toLowerCase().includes(query) ||
        (t.genre && t.genre.toLowerCase().includes(query))
      )
    );
  }, [tracks, deferredSearchQuery, isActive]);

  const searchFilteredAlbums = useMemo(() => {
    if (!isActive || !deferredSearchQuery) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    
    return albums.filter(a => {
      // 1. Match Album Name
      if (a.name.toLowerCase().includes(query)) return true;
      
      // 2. Match primary Album Artist
      if (a.artist.toLowerCase().includes(query)) return true;

      // 3. Scan tracks for guest artists or track titles
      return a.tracks.some(t => 
        t.title.toLowerCase().includes(query) ||
        t.artist.toLowerCase().includes(query)
      );
    });
  }, [albums, deferredSearchQuery, isActive]);

  const currentAlbumGroup = useMemo(() => {
    if (!drillDownView || drillDownView.type !== 'album') return null;
    return albums.find(a => {
      const nameMatch = a.name.toLowerCase().trim() === drillDownView.value.toLowerCase().trim();
      if (drillDownView.year) {
        return nameMatch && (a.year || '').toLowerCase().trim() === drillDownView.year.toLowerCase().trim();
      }
      return nameMatch;
    });
  }, [albums, drillDownView]);

  const drillDownTracks = useMemo(() => {
    if (!drillDownView) return [];
    
    if (drillDownView.type === 'artist') {
      const result = tracks.filter(t => !t.deleted && t.artist.toLowerCase().trim() === drillDownView.value.toLowerCase().trim());
      result.sort(sortTracks);
      return result;
    }

    if (currentAlbumGroup) {
      const activeVersionId = selectedVersion; // Only filter if manually selected

      let resultTracks = currentAlbumGroup.tracks;
      if (activeVersionId) {
        const [selPubkey, selFormat] = activeVersionId.split(':');
        resultTracks = resultTracks.filter(t => {
          const trackFormat = normalizeFormat(t.format || '').toUpperCase();
          return t.pubkey === selPubkey && trackFormat === selFormat;
        });
      }
      
      const trackGroups = groupTracksByVersion(resultTracks, audioSettings, userPubkey);
      return trackGroups.map(tg => tg.bestVersion).sort(sortTracks);
    }

    return [];
  }, [tracks, drillDownView, selectedVersion, currentAlbumGroup, audioSettings, userPubkey]);

  // Group versions for the Hero Header if it's an album
  const albumVersions = useMemo(() => {
    return currentAlbumGroup?.versions || [];
  }, [currentAlbumGroup]);

  // Determine the effective best version for the header display
  const effectiveBestVersion = useMemo(() => {
    if (drillDownView?.type !== 'album' || !currentAlbumGroup) return null;
    const defaultV = currentAlbumGroup.bestVersion;
    if (!selectedVersion) return defaultV;
    
    const [selPubkey, selFormat] = selectedVersion.split(':');
    return currentAlbumGroup.tracks.find(t => 
      t.pubkey === selPubkey && normalizeFormat(t.format || '').toUpperCase() === selFormat
    ) || defaultV;
  }, [currentAlbumGroup, selectedVersion, drillDownView]);

  const artists = useMemo(() => {
    if (!isActive || !deferredSearchQuery) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    const artistMap = new Map<string, { count: number; images: string[] }>();

    searchFilteredAlbums.forEach(album => {
      // 1. Add the primary Album Artist if they match the query
      if (album.artist.toLowerCase().includes(query)) {
        const existing = artistMap.get(album.artist);
        if (existing) {
          existing.count += album.tracks.length;
          if (album.image && existing.images.length < 4 && !existing.images.includes(album.image)) {
            existing.images.push(album.image);
          }
        } else {
          artistMap.set(album.artist, { 
            count: album.tracks.length, 
            images: album.image ? [album.image] : [] 
          });
        }
      }

      // 2. Scan tracks for OTHER matching artists (e.g. guests/features)
      album.tracks.forEach(t => {
        const trackArtist = (t.artist || '').trim();
        if (trackArtist && trackArtist !== album.artist && trackArtist.toLowerCase().includes(query)) {
          const existing = artistMap.get(trackArtist);
          if (existing) {
            existing.count += 1;
            if (album.image && existing.images.length < 4 && !existing.images.includes(album.image)) {
              existing.images.push(album.image);
            }
          } else {
            artistMap.set(trackArtist, {
              count: 1,
              images: album.image ? [album.image] : []
            });
          }
        }
      });
    });

    return Array.from(artistMap.entries())
      .map(([name, data]) => ({ name, count: data.count, images: data.images }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [searchFilteredAlbums, isActive, deferredSearchQuery]);

  const filteredPlaylists = useMemo(() => {
    let result = playlists;
    if (deferredSearchQuery) {
      const query = deferredSearchQuery.toLowerCase();
      result = result.filter(p => 
        p.title.toLowerCase().includes(query) || 
        p.description.toLowerCase().includes(query)
      );
    }
    return result;
  }, [playlists, deferredSearchQuery]);

  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && searchQuery.trim().length >= 3) {
      setIsSearchingNetwork(true);
      nostrClient.searchTracks(searchQuery.trim());
      // Simple timeout for loading state since searchTracks is fire-and-forget REQ
      setTimeout(() => setIsSearchingNetwork(false), 2000);
    }
  };

  const handleOpenAlbum = (albumName: string, albumArtist: string, albumYear?: string | null) => {
    setSelectedVersion(null);
    setDrillDownView({ type: 'album', value: albumName, year: albumYear });
    onOpenAlbum?.(albumName, albumArtist, albumYear || null);
  };

  const handleOpenArtist = (artistName: string) => {
    setSelectedVersion(null);
    setDrillDownView({ type: 'artist', value: artistName });
    onOpenArtist?.(artistName);
  };

  const tabs: { id: SearchTab; label: string; icon: any }[] = [
    { id: 'artists', label: 'Artists', icon: Users },
    { id: 'albums', label: 'Albums', icon: Disc },
    { id: 'playlists', label: 'Playlists', icon: Layers },
    { id: 'tracks', label: 'Tracks', icon: Music },
  ];

  if (drillDownView) {
    const title = drillDownView.value;
    const subtitle = drillDownView.type === 'album' ? 'Album Collection' : 'Artist Collection';
    const artistOfAlbum = drillDownView.type === 'album' ? drillDownTracks[0]?.artist : title;
    const albumImage = drillDownView.type === 'album' ? (drillDownTracks[0]?.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300') : null;
    const albumYear = drillDownView.type === 'album' ? (drillDownTracks[0]?.year || drillDownView.year) : null;
    
    // Find best version for the album if it's an album view
    const bestVersion = drillDownView.type === 'album' ? drillDownTracks[0] : null;

    return (
      <div className="space-y-6 text-left animate-fade-in">
        <div className={`flex flex-col gap-6 border-b border-white/5 pb-8 ${activeMenu || activeVersionMenu ? 'relative z-50' : 'relative z-0'}`}>
          <div className="flex items-center gap-4">
            <button 
              onClick={() => { setDrillDownView(null); setSelectedVersion(null); }}
              className="p-2 hover:bg-white/5 rounded-full transition-colors group cursor-pointer"
              title="Back to search"
            >
              <ArrowLeft className="w-5 h-5 text-zinc-400 group-hover:text-white" />
            </button>
            <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em]">{subtitle}</span>
          </div>

          <div className="flex flex-col md:flex-row items-end gap-6">
            {drillDownView.type === 'album' ? (
              <img 
                src={albumImage!} 
                className="w-32 h-32 md:w-48 md:h-48 rounded-2xl object-cover shadow-2xl border border-white/5"
                alt={title}
              />
            ) : (
              <div className="w-32 h-32 md:w-48 md:h-48 rounded-full overflow-hidden border-2 border-white/5 shadow-2xl">
                <ArtistCollage 
                  images={drillDownTracks.filter(t => t.image).map(t => t.image!)} 
                  artistName={title} 
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            
            <div className="flex-1 space-y-2 md:pb-2">
              <div className="flex items-center justify-between group/header">
                <h3 className="text-3xl md:text-5xl font-display font-black text-white tracking-tight">{title}</h3>
                
                <div className="flex items-center gap-1.5 shrink-0">
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayAlbum?.(drillDownTracks);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-[10px] font-black transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    PLAY
                  </button>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddToQueue(drillDownTracks);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-zinc-300 rounded-lg text-[10px] font-black transition-all border border-white/5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    QUEUE
                  </button>

                  {/* Header Actions Menu */}
                  {userPubkey && (
                    <div className="relative ml-1" ref={activeMenu === 'header' ? menuRef : null}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenu(activeMenu === 'header' ? null : 'header');
                        }}
                        className="p-1.5 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-all cursor-pointer border border-white/5"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {activeMenu === 'header' && (
                        <div className="absolute right-0 top-10 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden">
                          {onCloneArtist && drillDownView.type === 'artist' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloneArtist(drillDownTracks, title);
                                setActiveMenu(null);
                              }}
                              className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 text-zinc-500" />
                              Import Artist
                            </button>
                          )}

                          {onCloneAlbum && drillDownView.type === 'album' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloneAlbum(drillDownTracks, title, artistOfAlbum || '');
                                setActiveMenu(null);
                              }}
                              className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 text-zinc-500" />
                              Import Album
                            </button>
                          )}

                          {onPinArtist && drillDownView.type === 'artist' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onPinArtist(title);
                                setActiveMenu(null);
                              }}
                              className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                            >
                              <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedArtists.includes(title) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                              {musicalProfile?.pinnedArtists.includes(title) ? 'Unpin Artist' : 'Pin Artist to Profile'}
                            </button>
                          )}

                          {onPinAlbum && drillDownView.type === 'album' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onPinAlbum(title, artistOfAlbum || '');
                                setActiveMenu(null);
                              }}
                              className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                            >
                              <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedAlbums.some(a => a.title === title && a.artist === (artistOfAlbum || '')) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                              {musicalProfile?.pinnedAlbums.some(a => a.title === title && a.artist === (artistOfAlbum || '')) ? 'Unpin Album' : 'Pin Album to Profile'}
                            </button>
                          )}

                          {onBroadcastAlbum && drillDownView.type === 'album' && userPubkey && drillDownTracks.some(t => t.pubkey === userPubkey) && (
                            <button
                              onClick={async (e) => {
                                e.stopPropagation();
                                setIsBroadcasting('header');
                                setActiveMenu(null);
                                try {
                                  await onBroadcastAlbum(title, artistOfAlbum || '');
                                } finally {
                                  setIsBroadcasting(null);
                                }
                              }}
                              disabled={isBroadcasting === 'header'}
                              className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50"
                            >
                              {isBroadcasting === 'header' ? (
                                <Loader className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Radio className="w-3.5 h-3.5" />
                              )}
                              Broadcast Update
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
                <div className="flex items-center gap-2 text-orange-500">
                  <Users className="w-4 h-4" />
                  <span>{artistOfAlbum}</span>
                </div>
                {albumYear && (
                  <div className="flex items-center gap-2 text-zinc-500">
                    <Disc className="w-4 h-4" />
                    <span>{albumYear}</span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-zinc-500">
                  <Music className="w-4 h-4" />
                  <span>{drillDownTracks.length} Tracks</span>
                </div>

                {drillDownView.type === 'album' && effectiveBestVersion && (
                  <div className="flex items-center gap-2 relative" ref={versionMenuRef}>
                    <span className="opacity-30">•</span>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        if (albumVersions.length > 1) setActiveVersionMenu(!activeVersionMenu);
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black border transition-all cursor-pointer ${
                        activeVersionMenu 
                          ? 'bg-orange-500 border-orange-500 text-white' 
                          : 'bg-orange-500/10 border-orange-500/20 text-orange-400 hover:bg-orange-500/20'
                      }`}
                    >
                      <span>{selectedVersion ? selectedVersion.split(':')[1] : normalizeFormat(effectiveBestVersion.format || '')}</span>
                      {effectiveBestVersion.bitrate && (
                        <>
                          <span className="opacity-30">•</span>
                          <span>{parseInt(effectiveBestVersion.bitrate) >= 1000 ? (parseInt(effectiveBestVersion.bitrate)/1000).toFixed(1) + 'M' : effectiveBestVersion.bitrate.replace('kbps', '')}</span>
                        </>
                      )}
                      {albumVersions.length > 1 && <span className="ml-0.5 opacity-50 text-[7px]">▼</span>}
                    </button>

                    {activeVersionMenu && albumVersions.length > 1 && (
                      <div className="absolute left-4 top-9 z-50 w-56 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                        <p className="px-3 py-1 text-[8px] font-black text-zinc-500 uppercase tracking-widest border-b border-white/5 mb-1">
                          Available Versions
                        </p>
                        {albumVersions.map(v => {
                          const isSelected = selectedVersion === v.id || (!selectedVersion && v.id === `${effectiveBestVersion?.pubkey}:${normalizeFormat(effectiveBestVersion?.format || '').toUpperCase()}`);
                          return (
                            <button
                              key={v.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedVersion(v.id);
                                setActiveVersionMenu(false);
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
            </div>
          </div>
        </div>

        <div className="bg-[#12121A] rounded-2xl border border-white/5 overflow-hidden shadow-2xl relative">
          <TrackList 
            tracks={drillDownTracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            preserveOrder={true}
            onTrackSelect={onTrackSelect}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
            onLike={onLike}
            onZapClick={onZapClick}
            playlists={playlists}
            onAddTrackToPlaylist={onAddTrackToPlaylist}
            onCloneTrack={onCloneTrack}
            onBroadcastTrack={onBroadcastTrack}
            onCloneAlbum={onCloneAlbum}
            onCloneArtist={onCloneArtist}
            onPlayAlbum={onPlayAlbum}
            userPubkey={userPubkey}
            showArtist={drillDownView.type === 'album'}
            showAlbum={drillDownView.type === 'artist'}
            showAlbumHeaders={drillDownView.type === 'artist'}
            audioSettings={audioSettings}
            libraryPresence={libraryPresence}
            communityPresence={communityPresence}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-left animate-fade-in">
      {/* Search Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/5 pb-6">
        <div className="space-y-1.5">
          <h2 className="font-display font-black text-white text-3xl tracking-tight">Search Network</h2>
          <p className="text-xs text-zinc-500 font-medium">Find tracks, artists, and playlists across the global Gruuv network.</p>
        </div>

        <div className="relative w-full md:w-96">
          {isSearchingNetwork ? (
            <Loader className="absolute left-3.5 top-2.5 w-4 h-4 text-orange-500 animate-spin" />
          ) : (
            <SearchIcon className="absolute left-3.5 top-2.5 w-4 h-4 text-zinc-500" />
          )}
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search the network... [Enter]"
            className="w-full bg-[#16161E] text-xs text-zinc-200 pl-10 pr-4 py-2.5 rounded-xl border border-white/5 focus:ring-2 focus:ring-orange-500/50 outline-none transition-all font-semibold shadow-inner"
            autoFocus
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 bg-[#16161E] p-1 rounded-2xl w-fit border border-white/5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer select-none ${
                isActive 
                  ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/20' 
                  : 'text-zinc-500 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Results */}
      <div className={`min-h-[400px] transition-opacity duration-300 ${isStale ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
        {activeTab === 'artists' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {artists.map((artist, idx) => (
              <div
                key={`${artist.name}-${idx}`}
                onClick={() => handleOpenArtist(artist.name)}
                className="group p-4 bg-[#16161E] rounded-2xl border border-white/5 hover:border-orange-500/30 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg"
              >
                <ArtistCollage
                  images={artist.images}
                  artistName={artist.name}
                  className="w-24 h-24 rounded-full group-hover:scale-105 transition-transform overflow-hidden shadow-xl"
                />
                            {onPinArtist && (
                              <button
                                onClick={(e) => { e.stopPropagation(); onPinArtist(artist.name); }}
                                className="absolute top-2 right-2 p-1.5 bg-[#12121A] rounded-full text-orange-500 hover:text-rose-500 hover:bg-rose-500/10 shadow-lg"
                                title={musicalProfile?.pinnedArtists.includes(artist.name) ? "Unpin Artist" : "Pin Artist"}
                              >
                                <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedArtists.includes(artist.name) ? 'fill-current' : 'text-zinc-500'}`} />
                              </button>
                            )}
                <div className="space-y-0.5 relative w-full">
                  <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate w-full px-2">
                    {artist.name}
                  </h4>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{artist.count} Tracks</p>
                  
                  {userPubkey && (
                    <div className="absolute right-0 top-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5" ref={activeMenu === artist.name ? menuRef : null}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const artistTracks = tracks.filter(t => t.artist === artist.name);
                          onPlayAlbum?.(artistTracks);
                        }}
                        className="p-1 rounded-lg text-orange-500 hover:bg-orange-500/10 transition-all cursor-pointer"
                        title="Play Now"
                      >
                        <Play className="w-4 h-4 fill-current" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const artistTracks = tracks.filter(t => t.artist === artist.name);
                          onAddToQueue(artistTracks);
                        }}
                        className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
                        title="Add to Queue"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <div className="relative">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveMenu(activeMenu === artist.name ? null : artist.name);
                          }}
                          className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        {activeMenu === artist.name && (
                          <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                            {/* Additional actions could go here in the future */}
                            <p className="px-3 py-1 text-[8px] font-black text-zinc-500 uppercase tracking-widest border-b border-white/5 mb-1">
                              Actions
                            </p>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                const artistTracks = tracks.filter(t => t.artist === artist.name);
                                onAddToQueue(artistTracks);
                                setActiveMenu(null);
                              }}
                              className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 text-zinc-500" />
                              Add to Queue
                            </button>
                            {onPinArtist && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPinArtist(artist.name);
                                  setActiveMenu(null);
                                }}
                                className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                              >
                                <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedArtists.includes(artist.name) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                                {musicalProfile?.pinnedArtists.includes(artist.name) ? 'Unpin Artist' : 'Pin Artist to Profile'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {artists.length === 0 && !isSearchingNetwork && (
              <div className="col-span-full py-24 text-center space-y-4 animate-fade-in">
                <div className="w-16 h-16 bg-[#16161E] rounded-full flex items-center justify-center mx-auto border border-white/5 text-zinc-700">
                  <SearchIcon className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-zinc-500 text-sm font-medium">
                    {searchQuery ? `No artists found matching "${searchQuery}"` : "Search for your favorite artists"}
                  </p>
                  <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">
                    {searchQuery ? "Try a different search term" : "Type a name in the box above"}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'albums' && (
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
            {searchFilteredAlbums.map((album, idx) => (
              <AlbumCard
                key={`${album.name}-${album.artist}-${idx}`}
                album={album}
                onPlay={onPlayAlbum || (() => {})}
                onQueue={onAddToQueue}
                onOpen={handleOpenAlbum}
                onClone={onCloneAlbum}
                onCloneArtist={onCloneArtist}
                onEditAlbum={onEditAlbum}
                onBroadcastTrack={onBroadcastTrack}
                onBroadcastAlbum={onBroadcastAlbum}
                userPubkey={userPubkey}
                audioSettings={audioSettings}
                onPinTrack={onPinTrack}
                onPinAlbum={onPinAlbum}
                musicalProfile={musicalProfile}
                libraryPresence={libraryPresence}
                communityPresence={communityPresence}
              />
            ))}
            {searchFilteredAlbums.length === 0 && !isSearchingNetwork && (
              <div className="col-span-full py-24 text-center space-y-4 animate-fade-in">
                <div className="w-16 h-16 bg-[#16161E] rounded-full flex items-center justify-center mx-auto border border-white/5 text-zinc-700">
                  <SearchIcon className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-zinc-500 text-sm font-medium">
                    {searchQuery ? `No albums found matching "${searchQuery}"` : "Find albums across the network"}
                  </p>
                  <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">
                    {searchQuery ? "Try a different search term" : "Enter an album title above"}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'playlists' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredPlaylists.map(playlist => {
              const creator = profiles[playlist.creator];
              return (
                <div
                  key={playlist.id}
                  className="group relative rounded-2xl border border-white/5 bg-[#16161E] hover:bg-[#20202A] p-5 flex flex-col justify-between hover:border-orange-500/20 transition-all cursor-pointer shadow-lg select-none"
                  onClick={() => onSelectPlaylist(playlist)}
                >
                  <div className="flex gap-4">
                    <div className="w-20 h-20 rounded-xl bg-[#20202A] flex items-center justify-center border border-white/5 overflow-hidden shadow-lg">
                      {playlist.image ? (
                        <img src={playlist.image} alt={playlist.title} className="w-full h-full object-cover" />
                      ) : (
                        <Layers className="w-10 h-10 text-zinc-600 group-hover:text-orange-500 transition-colors" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display font-bold text-white text-lg group-hover:text-orange-400 transition-colors truncate">
                          {playlist.title}
                        </h4>
                        {userPubkey && (
                          <div className="relative" onClick={(e) => e.stopPropagation()} ref={activeMenu === playlist.id ? menuRef : null}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenu(activeMenu === playlist.id ? null : playlist.id);
                              }}
                              className="p-1 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                            {activeMenu === playlist.id && (
                              <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onPinPlaylist?.(playlist.dTag || playlist.id);
                                    setActiveMenu(null);
                                  }}
                                  className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                                  {musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'Unpin from Profile' : 'Pin to Profile'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 line-clamp-2 leading-relaxed">
                        {playlist.description || 'No description provided.'}
                      </p>
                      
                      <div className="flex items-center gap-1.5 mt-2">
                        <img 
                          src={creator?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${playlist.creator.slice(0, 8)}`}
                          className="w-4 h-4 rounded-full border border-white/10"
                          alt={creator?.name || 'Anon'}
                        />
                        <p className="text-[10px] font-bold text-zinc-400 truncate">
                          by {creator?.name || 'Anon'}
                        </p>
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold text-zinc-500 border-t border-white/5 pt-4 mt-5">
                    <span>{playlist.trackIds.length} Songs</span>
                    <button className="flex items-center gap-1.5 py-1.5 px-4 bg-orange-500 text-white rounded-lg hover:bg-orange-400 transition-all font-bold border-none cursor-pointer">
                      <Play className="w-3 h-3 fill-current" />
                      PLAY
                    </button>
                  </div>
                </div>
              );
            })}
            {filteredPlaylists.length === 0 && !isSearchingNetwork && (
              <div className="col-span-full py-24 text-center space-y-4 animate-fade-in">
                <div className="w-16 h-16 bg-[#16161E] rounded-full flex items-center justify-center mx-auto border border-white/5 text-zinc-700">
                  <SearchIcon className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-zinc-500 text-sm font-medium">
                    {searchQuery ? `No playlists found matching "${searchQuery}"` : "Discover community playlists"}
                  </p>
                  <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">
                    {searchQuery ? "Try a different search term" : "Search for a playlist title or description"}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'tracks' && (
          <div className="bg-[#12121A] rounded-2xl border border-white/5 overflow-hidden shadow-2xl relative animate-fade-in">
            {searchFilteredTracks.length > 0 ? (
              <TrackList 
                tracks={searchFilteredTracks}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onTrackSelect={onTrackSelect}
                onPlayNext={onPlayNext}
                onAddToQueue={onAddToQueue}
                onLike={onLike}
                onZapClick={onZapClick}
                playlists={playlists}
                onAddTrackToPlaylist={onAddTrackToPlaylist}
                onCloneTrack={onCloneTrack}
                onBroadcastTrack={onBroadcastTrack}
                onCloneAlbum={onCloneAlbum}
                onCloneArtist={onCloneArtist}
                onPlayAlbum={onPlayAlbum}
                userPubkey={userPubkey}
                showArtist={true}
                showAlbum={true}
                audioSettings={audioSettings}
                onPinTrack={onPinTrack}
                musicalProfile={musicalProfile}
                libraryPresence={libraryPresence}
                communityPresence={communityPresence}
              />
            ) : (
              <div className="col-span-full py-24 text-center space-y-4">
                <div className="w-16 h-16 bg-[#16161E] rounded-full flex items-center justify-center mx-auto border border-white/5 text-zinc-700">
                  <Music className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-zinc-500 text-sm font-medium">
                    {searchQuery.trim().length >= 3 
                      ? `No tracks found matching "${searchQuery}"` 
                      : "Type at least 3 characters to search tracks"}
                  </p>
                  <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">
                    {searchQuery.trim().length >= 3 
                      ? "Try a different search term" 
                      : "Narrow your search to see results"}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

export default Search;
