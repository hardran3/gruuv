/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, memo, useRef, useCallback } from 'react';
import { 
  Users, 
  Disc, 
  Layers, 
  Star,
  Clock,
  Music,
  ArrowLeft,
  MoreVertical,
  Plus,
  Tag
} from 'lucide-react';
import { Track, Playlist, NostrProfile, MusicalProfile, AlbumGroup } from '../types';
import TrackList from './TrackList';
import ArtistCollage from './ArtistCollage';
import { sortTracks } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface LibraryProps {
  isActive: boolean;
  tracks: Track[];
  albums: AlbumGroup[];
  playlists: Playlist[];
  userProfile: NostrProfile | null;
  activeUserPubkey: string | null;
  onSelectPlaylist: (playlist: Playlist) => void;
  initialAlbum: string | null;
  initialArtist: string | null;
  initialYear: string | null;
  profiles: Record<string, NostrProfile>;
  onViewUserLibrary?: (pubkey: string) => void;
  communityPubkeys?: string[];
  onOpenAlbum?: (album: string, artist: string, year: string | null) => void;
  onOpenArtist?: (artist: string) => void;
  libraryMode?: 'personal' | 'community';
  onLibraryModeChange?: (mode: 'personal' | 'community') => void;
  musicalProfile?: MusicalProfile | null;
  localMusicalProfile?: MusicalProfile | null;
  onPinTrack?: (track: Track) => void;
  onPinAlbum: (title: string, artist: string) => void;
  onPinArtist: (artist: string) => void;
  onPinPlaylist?: (dTag: string) => void;
  onViewMetadata?: (track: Track) => void;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onPlayNext: (track: Track) => void;
  onLike: (trackId: string) => void;
  onZapClick: (track: Track) => void;
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onRemoveFromLibrary?: (track: Track) => void;
  onBroadcastTrack?: (track: Track) => Promise<void>;
  onEditTrack?: (track: Track) => void;
  onEditAlbum?: (name: string, artist: string, tracks?: Track[]) => void;
  onBroadcastAlbum?: (albumName: string, artistName: string) => Promise<void>;
  onCloneTrack?: (track: Track) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  userPubkey?: string;
  audioSettings?: any;
  libraryStats: { artists: number; albums: number; tracks: number };
}

type LibraryTab = 'profile' | 'artists' | 'albums' | 'playlists' | 'tracks';
type SortOption = 'recent' | 'artist' | 'album' | 'year' | 'title';

const LibraryView = memo(function LibraryView({
  isActive,
  tracks,
  albums,
  playlists,
  userProfile,
  activeUserPubkey,
  onSelectPlaylist,
  initialAlbum,
  initialArtist,
  initialYear,
  profiles,
  onViewUserLibrary,
  communityPubkeys = [],
  onOpenAlbum,
  onOpenArtist,
  libraryMode = 'personal',
  onLibraryModeChange,
  musicalProfile,
  localMusicalProfile,
  onPinTrack,
  onPinAlbum,
  onPinArtist,
  onPinPlaylist,
  onViewMetadata,
  libraryPresence,
  communityPresence,
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayAlbum,
  onAddToQueue,
  onPlayNext,
  onLike,
  onZapClick,
  onAddTrackToPlaylist,
  onRemoveFromLibrary,
  onBroadcastTrack,
  onEditTrack,
  onEditAlbum,
  onBroadcastAlbum,
  onCloneTrack,
  onCloneAlbum,
  onCloneArtist,
  userPubkey,
  audioSettings,
  libraryStats
}: LibraryProps) {
  const [activeTab, setActiveTab] = useState<LibraryTab>('profile');
  const [previousTab, setPreviousTab] = useState<LibraryTab | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(initialAlbum);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(initialArtist);
  const [selectedYear, setSelectedYear] = useState<string | null>(initialYear);
  const [searchQuery, setSearchQuery] = useState('');

  // Identity Hook
  const myPubkey = userProfile?.pubkey;
  const isOtherUser = activeUserPubkey !== null && activeUserPubkey !== myPubkey;

  // Reset to profile tab when library becomes active (if not opening a specific item)
  useEffect(() => {
    if (isActive && !selectedAlbum && !selectedArtist && !initialAlbum && !initialArtist) {
      // Only reset tab if we aren't already on a deep-link
      // setActiveTab('profile'); // Disabled to allow tab persistence
    }
  }, [isActive]);

  useEffect(() => {
    setSelectedAlbum(initialAlbum);
    setSelectedArtist(initialArtist);
    setSelectedYear(initialYear);
    setSearchQuery('');
    
    if (initialAlbum !== null || initialArtist !== null || initialYear !== null) {
      setActiveTab('tracks');
    }
  }, [initialAlbum, initialArtist, initialYear]);

  const [sortBy, setSortBy] = useState<SortOption>('recent');
  
  const [activeArtistMenu, setActiveArtistMenu] = useState<string | null>(null);
  const [activePlaylistMenu, setActivePlaylistMenu] = useState<string | null>(null);
  const artistMenuRef = useRef<HTMLDivElement | null>(null);
  const playlistMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (artistMenuRef.current && !artistMenuRef.current.contains(e.target as Node)) {
        setActiveArtistMenu(null);
      }
      if (playlistMenuRef.current && !playlistMenuRef.current.contains(e.target as Node)) {
        setActivePlaylistMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    if (observerRef.current) observerRef.current.disconnect();
    if (node) {
      observerRef.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && userProfile && libraryTracks.length > 0) {
          handleLoadMore();
        }
      }, { rootMargin: '400px' });
      observerRef.current.observe(node);
    }
  }, [userProfile]);

  const searchFilteredTracks = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return tracks;
    return tracks.filter(t => 
      (t.title || '').toLowerCase().includes(query) || 
      (t.artist || '').toLowerCase().includes(query) || 
      (t.album || '').toLowerCase().includes(query)
    );
  }, [tracks, searchQuery]);

  const searchFilteredAlbums = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return albums;
    return albums.filter(a => 
      (a.name || '').toLowerCase().includes(query) || 
      (a.artist || '').toLowerCase().includes(query)
    );
  }, [albums, searchQuery]);

  const currentAlbumGroup = useMemo(() => {
    if (!selectedAlbum) return null;
    return albums.find(a => {
      const nameMatch = a.name.toLowerCase().trim() === selectedAlbum.toLowerCase().trim();
      if (selectedYear) return nameMatch && (a.year || '').toLowerCase().trim() === selectedYear.toLowerCase().trim();
      return nameMatch;
    });
  }, [albums, selectedAlbum, selectedYear]);

  const filteredTracks = useMemo(() => {
    if (activeTab !== 'tracks' && !selectedAlbum && !selectedArtist) return [];
    
    // CASE 1: Specific Album View - Pass ALL tracks to allow TrackList to handle version selection
    if (selectedAlbum && currentAlbumGroup) {
      return currentAlbumGroup.tracks;
    }

    // CASE 2: Artist Profile View - Pass ALL tracks for ALL albums to allow TrackList to handle version selection
    if (selectedArtist && !selectedAlbum) {
      const query = selectedArtist.toLowerCase().trim();
      
      // 1. Gather all tracks from albums explicitly assigned to this artist by the worker
      const artistAlbums = searchFilteredAlbums.filter(a => (a.artist || '').toLowerCase().trim() === query);
      const albumTracks = artistAlbums.flatMap(a => a.tracks);

      // 2. Gather featured tracks (where they aren't the Album Artist)
      const featuredTracks = searchFilteredTracks.filter(t => {
        const tAlbumNorm = (t.album || '').toLowerCase().trim();
        const alreadyInAlbum = artistAlbums.some(a => (a.name || '').toLowerCase().trim() === tAlbumNorm);
        if (alreadyInAlbum) return false;
        return (t.artist || '').toLowerCase().trim() === query || 
               (t.albumArtist || '').toLowerCase().trim() === query;
      });

      const result = [...albumTracks, ...featuredTracks];
      
      // Sort result by year descending, then album title, then track number
      const finalResult = [...result].sort((a, b) => {
        const aYear = a.year || '0000';
        const bYear = b.year || '0000';
        if (aYear !== bYear) return bYear.localeCompare(aYear);

        const aAlbum = (a.album || '').toLowerCase().trim();
        const bAlbum = (b.album || '').toLowerCase().trim();
        if (aAlbum !== bAlbum) return aAlbum.localeCompare(bAlbum);

        return sortTracks(a, b);
      });
      
      return finalResult;
    }

    // CASE 3: Full "All Tracks" Library View
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (!pubkey && libraryMode === 'personal') return [];

    let result: Track[] = [];
    if (libraryMode === 'personal') {
      result = searchFilteredTracks.filter(t => !t.deleted && (t.pubkey === pubkey || (t.seenPubkeys && t.seenPubkeys.includes(pubkey!))));
    } else {
      const communitySet = new Set([pubkey!, ...communityPubkeys]);
      result = searchFilteredTracks.filter(t => !t.deleted && (communitySet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => communitySet.has(pk)))));
    }

    if (sortBy === 'recent') {
      result.sort((a, b) => b.createdAt - a.createdAt);
    } else if (sortBy === 'artist') {
      result.sort((a, b) => (a.artist || '').localeCompare(b.artist || '') || (a.album || '').localeCompare(b.album || '') || sortTracks(a, b));
    } else if (sortBy === 'album') {
      result.sort((a, b) => (a.album || '').localeCompare(b.album || '') || sortTracks(a, b));
    } else if (sortBy === 'year') {
      result.sort((a, b) => (b.year || '').localeCompare(a.year || '') || (a.artist || '').localeCompare(b.artist || '') || (a.album || '').localeCompare(b.album || '') || sortTracks(a, b));
    } else if (sortBy === 'title') {
      result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    }
    return result;
  }, [searchFilteredTracks, searchFilteredAlbums, selectedArtist, selectedAlbum, selectedYear, sortBy, currentAlbumGroup, activeTab, activeUserPubkey, userPubkey, isActive]);

  const artists = useMemo(() => {
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    const targetAlbums = libraryMode === 'personal' 
      ? searchFilteredAlbums.filter(a => pubkey && (a.tracks.some(t => t.pubkey === pubkey || (t.seenPubkeys && t.seenPubkeys.includes(pubkey)))))
      : searchFilteredAlbums.filter(a => {
          const communitySet = new Set([pubkey!, ...communityPubkeys]);
          return a.tracks.some(t => communitySet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => communitySet.has(pk))));
        });

    const artistMap = new Map<string, { name: string; images: string[]; count: number; latest: number }>();
    targetAlbums.forEach(album => {
      const name = album.artist || 'Unknown Artist';
      const existing = artistMap.get(name);
      if (!existing) {
        artistMap.set(name, { name, images: album.image ? [album.image] : [], count: album.count, latest: album.lastUpdated });
      } else {
        existing.count += album.count;
        if (album.image && existing.images.length < 4 && !existing.images.includes(album.image)) {
          existing.images.push(album.image);
        }
        if (album.lastUpdated > existing.latest) existing.latest = album.lastUpdated;
      }
    });

    return Array.from(artistMap.values()).sort((a, b) => b.latest - a.latest);
  }, [searchFilteredAlbums, activeUserPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  const libraryAlbums = useMemo(() => {
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (libraryMode === 'personal') {
      return searchFilteredAlbums.filter(a => pubkey && (a.tracks.some(t => t.pubkey === pubkey || (t.seenPubkeys && t.seenPubkeys.includes(pubkey)))));
    } else {
      const communitySet = new Set([pubkey!, ...communityPubkeys]);
      return searchFilteredAlbums.filter(a => a.tracks.some(t => communitySet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => communitySet.has(pk)))));
    }
  }, [searchFilteredAlbums, activeUserPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  const libraryTracks = useMemo(() => {
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (libraryMode === 'personal') {
      return searchFilteredTracks.filter(t => !t.deleted && (t.pubkey === pubkey || (t.seenPubkeys && t.seenPubkeys.includes(pubkey!))));
    } else {
      const communitySet = new Set([pubkey!, ...communityPubkeys]);
      return searchFilteredTracks.filter(t => !t.deleted && (communitySet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => communitySet.has(pk)))));
    }
  }, [searchFilteredTracks, activeUserPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  const recentUserAlbums = useMemo(() => {
    if (albums.length === 0) return [];
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (!pubkey) return [];

    // Filter to albums where the user has tracks
    return albums
      .filter(a => a.tracks.some(t => t.pubkey === pubkey || (t.seenPubkeys && t.seenPubkeys.includes(pubkey))))
      .sort((a, b) => b.lastUpdated - a.lastUpdated)
      .slice(0, 15);
  }, [albums, activeUserPubkey, userProfile?.pubkey]);

  const pinnedTracksList = useMemo(() => {
    if (!musicalProfile?.pinnedTracks) return [];
    return tracks.filter(t => {
      const id = t.dTag ? `36787:${t.pubkey}:${t.dTag}` : t.id;
      return musicalProfile.pinnedTracks.includes(id);
    });
  }, [tracks, musicalProfile?.pinnedTracks]);

  const pinnedAlbumsList = useMemo(() => {
    if (!musicalProfile?.pinnedAlbums) return [];
    return albums.filter(a => 
      musicalProfile.pinnedAlbums.some(pa => pa.title === a.name && pa.artist === a.artist)
    );
  }, [albums, musicalProfile?.pinnedAlbums]);

  const pinnedArtistsList = useMemo(() => {
    if (!musicalProfile?.pinnedArtists) return [];
    return artists.filter(a => musicalProfile.pinnedArtists.includes(a.name));
  }, [artists, musicalProfile?.pinnedArtists]);

  const libraryPlaylists = useMemo(() => {
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (!pubkey && libraryMode === 'personal') return [];

    if (libraryMode === 'personal') {
      return playlists.filter(p => !p.deleted && (p.creator === pubkey || p.creator === 'Local User'));
    } else {
      const communitySet = new Set([pubkey!, ...communityPubkeys]);
      return playlists.filter(p => !p.deleted && (communitySet.has(p.creator) || p.creator === 'Local User'));
    }
  }, [playlists, activeUserPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  const handleRemoveFromLibrary = (track: Track) => {
    if (!onRemoveFromLibrary) return;
    if (confirm(`Remove "${track.title}" from your library? This will publish a deletion event to the network.`)) {
      onRemoveFromLibrary(track);
    }
  };

  const handleLoadMore = () => {
    if (!userProfile || libraryTracks.length === 0) return;
    // Load more logic is handled by parent/worker
  };

  const handleOpenAlbum = (albumName: string, albumArtist: string, albumYear?: string) => {
    setSearchQuery('');
    setSelectedAlbum(albumName);
    setSelectedArtist(albumArtist);
    setSelectedYear(albumYear || null);
    setPreviousTab(activeTab);
    setActiveTab('tracks');
    onOpenAlbum?.(albumName, albumArtist, albumYear || null);
  };

  const handleOpenArtist = (artistName: string) => {
    setSearchQuery('');
    setSelectedAlbum(null);
    setSelectedYear(null);
    setSelectedArtist(artistName);
    setPreviousTab(activeTab);
    setActiveTab('tracks');
    onOpenArtist?.(artistName);
  };

  const tabs: { id: LibraryTab; label: string; icon: any }[] = [
    { id: 'profile', label: 'Profile', icon: Star },
    { id: 'artists', label: 'Artists', icon: Users },
    { id: 'albums', label: 'Albums', icon: Disc },
    { id: 'playlists', label: 'Playlists', icon: Layers },
    { id: 'tracks', label: 'Tracks', icon: Music },
  ];

  if (!isActive) return null;

  return (
    <div className="space-y-6 text-left animate-fade-in min-h-screen pb-32">
      {/* Search & Tabs Header */}
      <div className="flex flex-col gap-6 bg-[#0F0F13]/95 backdrop-blur-xl pt-2 pb-4 px-1 border-b border-white/5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-xl group">
            <Tag className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500 group-focus-within:text-orange-500 transition-colors" />
            <input
              type="text"
              placeholder="Search your library..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#16161E] border border-white/5 rounded-2xl py-3 pl-12 pr-4 text-white focus:ring-2 focus:ring-orange-500/50 outline-none transition-all shadow-xl font-medium"
            />
          </div>

          {!isOtherUser && onLibraryModeChange && (
            <div className="flex p-1 bg-[#16161E] rounded-xl border border-white/5 shadow-lg shrink-0">
              <button
                onClick={() => onLibraryModeChange('personal')}
                className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer border-none ${
                  libraryMode === 'personal' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
                }`}
              >
                Personal
              </button>
              <button
                onClick={() => onLibraryModeChange('community')}
                className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer border-none ${
                  libraryMode === 'community' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
                }`}
              >
                Community
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setSelectedAlbum(null);
                setSelectedArtist(null);
                setSelectedYear(null);
                setPreviousTab(null);
              }}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all shrink-0 border-none cursor-pointer ${
                activeTab === tab.id && !selectedAlbum && !selectedArtist
                  ? 'bg-white/10 text-white shadow-lg border border-white/10'
                  : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
              }`}
            >
              <tab.icon className={`w-4 h-4 ${activeTab === tab.id && !selectedAlbum && !selectedArtist ? 'text-orange-500' : ''}`} />
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!isOtherUser && libraryMode === 'community' && userProfile?.pubkey && (
        <div className="bg-[#12121A] border border-white/5 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-[10px] font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-orange-400" />
              Community Members ({communityPubkeys?.length || 0})
            </h4>
            <span className="text-[9px] font-mono text-zinc-600">
              Aggregating all tracks from followed users
            </span>
          </div>
          
          {(!communityPubkeys || communityPubkeys.length === 0) ? (
            <div className="text-center py-6 border border-dashed border-white/5 rounded-xl space-y-2">
              <p className="text-xs text-zinc-500">You aren't following anyone in your community yet.</p>
              <p className="text-[10px] text-zinc-600">Follow users from the community feed or when viewing their libraries.</p>
            </div>
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
              {communityPubkeys.map(pubkey => {
                const profile = profiles[pubkey];
                const name = profile?.name || 'Anon Groover';
                const avatar = profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${pubkey.slice(0, 8)}`;
                
                return (
                  <div key={pubkey} className="flex flex-col items-center gap-1.5 shrink-0 min-w-[70px]">
                    <div className="relative group">
                      <img 
                        src={avatar} 
                        alt={name} 
                        className="w-10 h-10 rounded-full object-cover border border-white/10 group-hover:border-orange-500/50 transition-colors"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-orange-500/10 rounded-full opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <p className="text-[10px] font-bold text-zinc-400 truncate max-w-[60px] text-center">
                      {name}
                    </p>
                    <button
                      onClick={() => {
                        if (onViewUserLibrary) {
                          onViewUserLibrary(pubkey);
                        }
                      }}
                      className="text-[9px] text-orange-400 font-bold hover:underline cursor-pointer border-none bg-transparent"
                    >
                      View Library
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="min-h-[400px]">
        {activeTab === 'tracks' && (
          <div className="space-y-4 animate-fade-in">
            {(selectedArtist || selectedAlbum) && (
              <div className="flex items-center gap-4 mb-2">
                <button 
                  onClick={() => { 
                    setSelectedArtist(null); 
                    setSelectedAlbum(null); 
                    setSelectedYear(null); 
                    if (previousTab) {
                      setActiveTab(previousTab);
                      setPreviousTab(null);
                    }
                  }}
                  className="p-2 hover:bg-white/5 rounded-full transition-colors group cursor-pointer border-none bg-transparent"
                  title="Back to library"
                >
                  <ArrowLeft className="w-5 h-5 text-zinc-400 group-hover:text-white" />
                </button>
                
                {!selectedAlbum && (
                  <h3 className="font-display font-bold text-white text-xl">
                    {selectedArtist ? `Tracks by ${selectedArtist}` : 'All Tracks'}
                  </h3>
                )}
              </div>
            )}

            {!selectedArtist && !selectedAlbum && (
              <div className="flex items-center justify-end">
                <div className="flex items-center gap-2 bg-[#16161E] p-1 rounded-xl border border-white/5">
                  <span className="text-[10px] font-bold text-zinc-500 px-2 uppercase tracking-widest">Sort:</span>
                  {(['recent', 'artist', 'album', 'year', 'title'] as SortOption[]).map(opt => (
                    <button
                      key={opt}
                      onClick={() => setSortBy(opt)}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all cursor-pointer border-none ${
                        sortBy === opt ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/20' : 'text-zinc-500 hover:text-zinc-300 bg-transparent'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="bg-[#12121A] rounded-2xl border border-white/5 p-1 relative">
              <TrackList
                tracks={filteredTracks}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                preserveOrder={true}
                onTrackSelect={onTrackSelect}
                onPlayNext={onPlayNext}
                onAddToQueue={onAddToQueue}
                onLike={onLike}
                onZapClick={onZapClick}
                onOpenAlbum={handleOpenAlbum}
                onOpenArtist={handleOpenArtist}
                playlists={playlists}
                onAddTrackToPlaylist={onAddTrackToPlaylist}
                onEditTrack={onEditTrack}
                onEditAlbum={onEditAlbum}
                onViewMetadata={onViewMetadata}
                onRemoveFromLibrary={handleRemoveFromLibrary}
                onBroadcastTrack={onBroadcastTrack}
                onCloneTrack={onCloneTrack}
                onCloneAlbum={onCloneAlbum}
                onCloneArtist={onCloneArtist}
                onBroadcastAlbum={onBroadcastAlbum}
                userPubkey={userPubkey}
                showAlbumHeaders={!!selectedArtist}
                heroAlbum={currentAlbumGroup || undefined}
                onPinAlbum={onPinAlbum}
                onPinArtist={onPinArtist}
                audioSettings={audioSettings}
                onPinTrack={onPinTrack}
                musicalProfile={localMusicalProfile}
                isOtherUser={isOtherUser}
                libraryPresence={libraryPresence}
                communityPresence={communityPresence}
              />
              <div ref={sentinelRef} className="h-4 w-full" />
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="space-y-8 animate-fade-in pb-12">
            {/* Profile Header */}
            <div className="flex flex-col items-center justify-center space-y-4 py-8 bg-[#16161E] rounded-2xl border border-white/5 shadow-xl relative overflow-hidden min-h-[220px]">
              {userProfile?.banner ? (
                <div className="absolute top-0 left-0 right-0 h-48">
                  <img src={userProfile.banner} alt="Banner" className="w-full h-full object-cover opacity-60" referrerPolicy="no-referrer" />
                  <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#16161E]/50 to-[#16161E]" />
                </div>
              ) : (
                <div className="absolute inset-0 bg-gradient-to-b from-orange-500/10 to-transparent opacity-50" />
              )}
              {userProfile?.picture ? (
                <img src={userProfile.picture} alt={userProfile.name} className="w-24 h-24 rounded-full border-4 border-[#222230] shadow-2xl object-cover relative z-10" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-24 h-24 rounded-full bg-orange-500/20 border-4 border-[#222230] flex items-center justify-center text-orange-500 shadow-2xl relative z-10">
                  <Star className="w-10 h-10" />
                </div>
              )}
              <div className="text-center relative z-10">
                <h2 className="text-2xl font-black text-white tracking-tight">{userProfile?.name || 'Musical Profile'}</h2>
                <p className="text-zinc-500 font-mono text-xs mt-1">
                  {libraryStats.artists} Artists • {libraryStats.albums} Albums • {libraryStats.tracks} Tracks
                </p>
              </div>
            </div>

            {/* Recently Added & Updated */}
            {recentUserAlbums.length > 0 && (
              <div className="space-y-4 animate-fade-in">
                <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                  <Clock className="w-4 h-4 text-orange-500" />
                  Recently Added & Updated
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {recentUserAlbums.map((album, idx) => (
                    <AlbumCard
                      key={`recent-${album.name}-${album.artist}-${idx}`}
                      album={album}
                      onPlay={onPlayAlbum || (() => {})}
                      onQueue={onAddToQueue}
                      onOpen={handleOpenAlbum}
                      onClone={onCloneAlbum}
                      onCloneArtist={onCloneArtist}
                      onEdit={onEditAlbum}
                      onBroadcast={onBroadcastAlbum}
                      userPubkey={activeUserPubkey || userPubkey}
                      isOtherUser={isOtherUser}
                      onPinAlbum={onPinAlbum}
                      isPinned={localMusicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)}
                      onViewMetadata={onViewMetadata}
                      libraryPresence={libraryPresence}
                      communityPresence={communityPresence}
                      />

                  ))}
                </div>
              </div>
            )}

            {/* Pinned Playlists */}
            {musicalProfile?.pinnedPlaylists && musicalProfile.pinnedPlaylists.length > 0 && (
              <div className="space-y-4 animate-fade-in">
                <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                  <Layers className="w-4 h-4 text-orange-500" />
                  Pinned Playlists
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {libraryPlaylists.filter(p => musicalProfile.pinnedPlaylists.includes(p.dTag || p.id)).map(playlist => (
                    <div
                      key={playlist.id}
                      onClick={() => onSelectPlaylist(playlist)}
                      className="group p-4 bg-[#16161E] rounded-2xl border border-white/5 hover:border-orange-500/30 transition-all flex items-center gap-4 cursor-pointer select-none shadow-lg"
                    >
                      <div className="w-16 h-16 rounded-xl bg-[#20202A] flex items-center justify-center border border-white/5 overflow-hidden">
                        {playlist.image ? (
                          <img src={playlist.image} alt={playlist.title} className="w-full h-full object-cover" />
                        ) : (
                          <Layers className="w-8 h-8 text-zinc-600 group-hover:text-orange-500 transition-colors" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-white truncate group-hover:text-orange-400 transition-colors">{playlist.title}</h4>
                        <p className="text-[10px] text-zinc-500 font-mono mt-1 uppercase tracking-wider">{playlist.trackIds.length} Tracks</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pinned Artists */}
            {pinnedArtistsList.length > 0 && (
              <div className="space-y-4 animate-fade-in">
                <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                  <Users className="w-4 h-4 text-orange-500" />
                  Pinned Artists
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                  {pinnedArtistsList.map((artist) => (
                    <div
                      key={`pinned-artist-${artist.name}`}
                      onClick={() => handleOpenArtist(artist.name)}
                      className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg relative"
                    >
                      <ArtistCollage images={artist.images} artistName={artist.name} className="w-full aspect-square rounded-full border-2 border-white/5 shadow-inner group-hover:scale-[1.03] transition-transform overflow-hidden" />
                      <div className="space-y-1 w-full">
                        <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate w-full px-2">{artist.name}</h4>
                        <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{artist.count} Tracks</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pinned Albums */}
            {pinnedAlbumsList.length > 0 && (
              <div className="space-y-4 animate-fade-in">
                <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                  <Disc className="w-4 h-4 text-orange-500" />
                  Pinned Albums
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {pinnedAlbumsList.map((album, idx) => (
                    <AlbumCard
                      key={`pinned-album-${album.name}-${album.artist}-${idx}`}
                      album={album}
                      onPlay={onPlayAlbum || (() => {})}
                      onQueue={onAddToQueue}
                      onOpen={handleOpenAlbum}
                      onClone={onCloneAlbum}
                      onCloneArtist={onCloneArtist}
                      onEdit={onEditAlbum}
                      onBroadcast={onBroadcastAlbum}
                      userPubkey={activeUserPubkey || userPubkey}
                      isOtherUser={isOtherUser}
                      onPinAlbum={onPinAlbum}
                      isPinned={true}
                      onViewMetadata={onViewMetadata}
                      libraryPresence={libraryPresence}
                      communityPresence={communityPresence}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Pinned Tracks */}
            {pinnedTracksList.length > 0 && (
              <div className="space-y-4 animate-fade-in">
                <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                  <Music className="w-4 h-4 text-orange-500" />
                  Pinned Tracks
                </h3>
                <div className="bg-[#12121A] rounded-2xl border border-white/5 p-1 relative">
                  <TrackList
                    tracks={pinnedTracksList}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    preserveOrder={true}
                    onTrackSelect={onTrackSelect}
                    onPlayNext={onPlayNext}
                    onAddToQueue={onAddToQueue}
                    onLike={onLike}
                    onZapClick={onZapClick}
                    onOpenAlbum={handleOpenAlbum}
                    onOpenArtist={handleOpenArtist}
                    playlists={playlists}
                    onAddTrackToPlaylist={onAddTrackToPlaylist}
                    onEditTrack={onEditTrack}
                    onEditAlbum={onEditAlbum}
                    onViewMetadata={onViewMetadata}
                    onRemoveFromLibrary={handleRemoveFromLibrary}
                    onBroadcastTrack={onBroadcastTrack}
                    onCloneTrack={onCloneTrack}
                    onCloneAlbum={onCloneAlbum}
                    onCloneArtist={onCloneArtist}
                    onBroadcastAlbum={onBroadcastAlbum}
                    userPubkey={userPubkey}
                    audioSettings={audioSettings}
                    onPinTrack={onPinTrack}
                    musicalProfile={localMusicalProfile}
                    isOtherUser={isOtherUser}
                    libraryPresence={libraryPresence}
                    communityPresence={communityPresence}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'artists' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6 animate-fade-in">
            {artists.length === 0 ? (
              <div className="col-span-full py-20 text-center opacity-30 flex flex-col items-center gap-4">
                <Users className="w-12 h-12" />
                <p className="text-zinc-500 font-bold uppercase tracking-widest">No artists found in this collection</p>
              </div>
            ) : (
              artists.map((artist) => (
                <div
                  key={artist.name}
                  onClick={() => handleOpenArtist(artist.name)}
                  className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg relative"
                >
                  <ArtistCollage
                    images={artist.images}
                    artistName={artist.name}
                    className="w-full aspect-square rounded-full border-2 border-white/5 shadow-inner group-hover:scale-[1.03] transition-transform overflow-hidden"
                  />
                  <div className="space-y-1 w-full">
                    <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate w-full px-2">
                      {artist.name}
                    </h4>
                    <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">
                      {artist.count} Tracks
                    </p>
                  </div>

                  <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="relative" ref={activeArtistMenu === artist.name ? artistMenuRef : null}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveArtistMenu(activeArtistMenu === artist.name ? null : artist.name);
                        }}
                        className="p-1.5 bg-[#12121A] rounded-lg text-zinc-400 hover:text-white border border-white/10 cursor-pointer"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                      
                      {activeArtistMenu === artist.name && (
                        <div className="absolute right-0 top-8 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const artistTracks = tracks.filter(t => (t.artist || '').toLowerCase().trim() === artist.name.toLowerCase().trim());
                              onCloneArtist?.(artistTracks, artist.name);
                              setActiveArtistMenu(null);
                            }}
                            className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                          >
                            <Plus className="w-3.5 h-3.5 text-zinc-500" />
                            Import Artist
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onPinArtist(artist.name);
                              setActiveArtistMenu(null);
                            }}
                            className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 border-none bg-transparent"
                          >
                            <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedArtists.includes(artist.name) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                            {musicalProfile?.pinnedArtists.includes(artist.name) ? 'Unpin Artist' : 'Pin Artist to Profile'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'albums' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6 animate-fade-in">
            {libraryAlbums.length === 0 ? (
              <div className="col-span-full py-20 text-center opacity-30 flex flex-col items-center gap-4">
                <Disc className="w-12 h-12" />
                <p className="text-zinc-500 font-bold uppercase tracking-widest">No albums found in this collection</p>
              </div>
            ) : (
              libraryAlbums.map((album, idx) => (
                <AlbumCard
                  key={`${album.name}-${album.artist}-${idx}`}
                  album={album}
                  onPlay={onPlayAlbum || (() => {})}
                  onQueue={onAddToQueue}
                  onOpen={handleOpenAlbum}
                  onClone={onCloneAlbum}
                  onCloneArtist={onCloneArtist}
                  onEdit={onEditAlbum}
                  onBroadcast={onBroadcastAlbum}
                  userPubkey={activeUserPubkey || userPubkey}
                  isOtherUser={isOtherUser}
                  onPinAlbum={onPinAlbum}
                  isPinned={localMusicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)}
                  onViewMetadata={onViewMetadata}
                  libraryPresence={libraryPresence}
                  communityPresence={communityPresence}
                />
              ))
            )}
          </div>
        )}

        {activeTab === 'playlists' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in">
            {libraryPlaylists.length === 0 ? (
              <div className="col-span-full py-20 text-center opacity-30 flex flex-col items-center gap-4">
                <Layers className="w-12 h-12" />
                <p className="text-zinc-500 font-bold uppercase tracking-widest">No playlists found</p>
              </div>
            ) : (
              libraryPlaylists.map(playlist => (
                <div
                  key={playlist.id}
                  onClick={() => onSelectPlaylist(playlist)}
                  className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all flex items-center gap-5 cursor-pointer select-none shadow-xl relative"
                >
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
                      <div className="relative" onClick={(e) => e.stopPropagation()} ref={activePlaylistMenu === playlist.id ? playlistMenuRef : null}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActivePlaylistMenu(activePlaylistMenu === playlist.id ? null : playlist.id);
                          }}
                          className="p-1 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-none bg-transparent"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        
                        {activePlaylistMenu === playlist.id && (
                          <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onPinPlaylist?.(playlist.dTag || playlist.id);
                                setActivePlaylistMenu(null);
                              }}
                              className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"
                            >
                              <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                              {musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'Unpin from Profile' : 'Pin to Profile'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-zinc-500 line-clamp-2 leading-relaxed">
                      {playlist.description || 'No description provided.'}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <p className="text-[10px] text-zinc-600 font-black uppercase tracking-wider truncate">
                        {profiles[playlist.creator]?.name || 'Unknown Creator'}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
});

export default LibraryView;
