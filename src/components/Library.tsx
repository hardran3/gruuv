/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useMemo, useRef, useEffect, memo, useCallback } from 'react';
import { 
  Music, 
  Users, 
  Layers, 
  Disc, 
  Search, 
  Play, 
  Filter,
  Trash2,
  MoreVertical,
  Pencil,
  Radio,
  Loader,
  Plus,
  ArrowLeft,
  Star,
  Clock
} from 'lucide-react';
import { Track, Playlist, NostrProfile, AudioSettings, MusicalProfile } from '../types';
import TrackList from './TrackList';
import ArtistCollage from './ArtistCollage';
import { nostrClient } from '../utils/nostr';
import * as nip19 from 'nostr-tools/nip19';
import { AlbumGroup, normalizeFormat, sortTracks } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface LibraryProps {
  isActive: boolean;
  tracks: Track[];
  albums: AlbumGroup[];
  playlists: Playlist[];
  profiles: Record<string, NostrProfile>;
  userProfile: NostrProfile | null;
  activeUserPubkey?: string;
  userPubkey?: string;
  isOtherUser?: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onLike: (trackId: string) => void;
  onZapClick: (track: Track) => void;
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onEditTrack: (track: Track) => void;
  onRemoveFromLibrary?: (track: Track) => void;
  onCloneTrack?: (track: Track) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (albumName: string, albumArtist: string, exactTracks?: Track[]) => void;
  onBroadcastTrack?: (track: Track) => Promise<void>;
  onBroadcastAlbum?: (albumName: string, albumArtist: string) => Promise<void>;
  onSelectPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onShowLogin?: () => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onOpenAlbum?: (album: string, artist: string, year: string | null) => void;
  onOpenArtist?: (artist: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  initialAlbum?: string | null;
  initialArtist?: string | null;
  initialYear?: string | null;
  audioSettings?: AudioSettings;
  communityPubkeys?: string[];
  onToggleFollow?: (pubkey: string) => void;
  onViewUserLibrary?: (pubkey: string) => void;
  libraryMode?: 'personal' | 'community';
  onLibraryModeChange?: (mode: 'personal' | 'community') => void;
  musicalProfile?: MusicalProfile | null;
  localMusicalProfile?: MusicalProfile | null;
  onPinTrack?: (track: Track) => void;
  onPinAlbum?: (title: string, artist: string) => void;
  onPinArtist?: (artist: string) => void;
  onPinPlaylist?: (dTag: string) => void;
  onViewMetadata?: (track: Track) => void;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
}

type LibraryTab = 'profile' | 'artists' | 'albums' | 'tracks' | 'playlists';
type SortOption = 'recent' | 'artist' | 'album' | 'year' | 'title';

const LibraryView = memo(function LibraryView({
  isActive,
  tracks,
  albums,
  playlists,
  profiles,
  userProfile,
  activeUserPubkey,
  userPubkey,
  isOtherUser = false,
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayNext,
  onAddToQueue,
  onLike,
  onZapClick,
  onAddTrackToPlaylist,
  onEditTrack,
  onRemoveFromLibrary,
  onCloneTrack,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  onBroadcastTrack,
  onBroadcastAlbum,
  onSelectPlaylist,
  onPlayPlaylist,
  onShowLogin,
  onDeletePlaylist,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  initialAlbum = null,
  initialArtist = null,
  initialYear = null,
  audioSettings,
  communityPubkeys = [],
  onToggleFollow,
  onViewUserLibrary,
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
  communityPresence
}: LibraryProps) {
  const [activeTab, setActiveTab] = useState<LibraryTab>('profile');
  const [previousTab, setPreviousTab] = useState<LibraryTab | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<string | null>(initialArtist);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(initialAlbum);
  const [selectedYear, setSelectedYear] = useState<string | null>(initialYear);

  // Reset to profile tab when library becomes active (if not opening a specific item)
  useEffect(() => {
    if (isActive && initialAlbum === null && initialArtist === null && initialYear === null) {
      setActiveTab('profile');
    }
  }, [isActive, initialAlbum, initialArtist, initialYear]);

  useEffect(() => {
    setSelectedAlbum(initialAlbum);
    setSelectedArtist(initialArtist);
    setSelectedYear(initialYear);
    setSelectedVersion(null);
    setSearchQuery('');
    
    if (initialAlbum !== null || initialArtist !== null || initialYear !== null) {
      setActiveTab('tracks');
    }
  }, [initialAlbum, initialArtist, initialYear]);

  const [sortBy, setSortBy] = useState<SortOption>('recent');
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  
  const [activeArtistMenu, setActiveArtistMenu] = useState<string | null>(null);
  const [activePlaylistMenu, setActivePlaylistMenu] = useState<string | null>(null);
  const artistMenuRef = useRef<HTMLDivElement | null>(null);
  const playlistMenuRef = useRef<HTMLDivElement | null>(null);
  const [activeVersionMenu, setActiveVersionMenu] = useState<boolean>(false);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const versionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (artistMenuRef.current && !artistMenuRef.current.contains(e.target as Node)) {
        setActiveArtistMenu(null);
      }
      if (playlistMenuRef.current && !playlistMenuRef.current.contains(e.target as Node)) {
        setActivePlaylistMenu(null);
      }
      if (versionMenuRef.current && !versionMenuRef.current.contains(e.target as Node)) {
        setActiveVersionMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleRemoveFromLibrary = (track: Track) => {
    if (!onRemoveFromLibrary) return;
    if (confirm(`Remove "${track.title}" from your library? This will publish a deletion event to the network.`)) {
      onRemoveFromLibrary(track);
    }
  };

  const handleLoadMore = () => {
    if (!userProfile || libraryTracks.length === 0 || isLoadingMore) return;
    setIsLoadingMore(true);
    const oldestTimestamp = Math.min(...libraryTracks.map(t => t.createdAt));
    nostrClient.fetchOlderUserTracks(userProfile.pubkey, oldestTimestamp, 50);
    setTimeout(() => setIsLoadingMore(false), 2000);
  };

  const libraryTracks = useMemo(() => {
    if (!isActive || tracks.length === 0) return [];
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    
    let targetPubkeys: string[] = [];
    if (isOtherUser) {
      targetPubkeys = pubkey ? [pubkey] : [];
    } else {
      if (libraryMode === 'personal') {
        targetPubkeys = pubkey ? [pubkey] : [];
      } else {
        targetPubkeys = pubkey ? [pubkey, ...(communityPubkeys || [])] : [];
      }
    }

    const targetSet = new Set(targetPubkeys);
    return targetPubkeys.length > 0
      ? tracks.filter(t => !t.deleted && (targetSet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => targetSet.has(pk)))))
      : [];
  }, [tracks, activeUserPubkey, userProfile?.pubkey, libraryMode, communityPubkeys, isActive]);

  const libraryStats = useMemo(() => {
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (!pubkey) return { artists: 0, albums: 0, tracks: 0 };

    const targetSet = new Set([pubkey]);
    
    const userTracks = tracks.filter(t => 
      !t.deleted && (targetSet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => targetSet.has(pk))))
    );

    const userAlbums = albums.filter(a => 
      a.pubkeys.some(pk => targetSet.has(pk)) || a.tracks.some(t => targetSet.has(t.pubkey))
    );

    const uniqueArtists = new Set(userAlbums.map(a => (a.artist || '').toLowerCase().trim())).size;

    return {
      artists: uniqueArtists,
      albums: userAlbums.length,
      tracks: userTracks.length
    };
  }, [tracks, albums, activeUserPubkey, userProfile?.pubkey]);

  const recentUserAlbums = useMemo(() => {
    if (!isActive || albums.length === 0) return [];
    const pubkey = activeUserPubkey || userProfile?.pubkey;
    if (!pubkey) return [];

    // Filter to albums where the user has tracks
    const userAlbums = albums.filter(a => 
      a.pubkeyLastUpdated[pubkey] !== undefined
    );

    // Sort by pre-calculated pubkey-specific freshness and take top 5
    return userAlbums
      .sort((a, b) => (b.pubkeyLastUpdated[pubkey] || 0) - (a.pubkeyLastUpdated[pubkey] || 0))
      .slice(0, 5);
  }, [albums, activeUserPubkey, userProfile?.pubkey, isActive]);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    if (observerRef.current) {
      observerRef.current.disconnect();
    }
    if (node) {
      observerRef.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && userProfile && !isLoadingMore && libraryTracks.length > 0) {
          handleLoadMore();
        }
      }, { rootMargin: '400px' });
      observerRef.current.observe(node);
    }
  }, [userProfile, libraryTracks, isLoadingMore]);

  const searchFilteredTracks = useMemo(() => {
    let result = [...libraryTracks];
    if (searchQuery) {
      const query = searchQuery.toLowerCase().trim();
      result = result.filter(t => 
        (t.title || '').toLowerCase().includes(query) ||
        (t.artist || '').toLowerCase().includes(query) ||
        (t.albumArtist || '').toLowerCase().includes(query) ||
        (t.album || '').toLowerCase().includes(query) ||
        (t.genre && t.genre.toLowerCase().includes(query))
      );
    }
    return result;
  }, [libraryTracks, searchQuery]);

  const searchFilteredAlbums = useMemo(() => {
    const pubkey = activeUserPubkey || userPubkey;
    
    let targetPubkeys: string[] = [];
    if (isOtherUser) {
      targetPubkeys = pubkey ? [pubkey] : [];
    } else {
      if (libraryMode === 'personal') {
        targetPubkeys = pubkey ? [pubkey] : [];
      } else {
        targetPubkeys = pubkey ? [pubkey, ...(communityPubkeys || [])] : [];
      }
    }

    const targetSet = new Set(targetPubkeys);
    const libraryAlbums = albums.filter(a => 
      a.pubkeys.some(pk => targetSet.has(pk)) || a.tracks.some(t => targetSet.has(t.pubkey))
    );

    if (!searchQuery) return libraryAlbums;
    const query = searchQuery.toLowerCase().trim();
    return libraryAlbums.filter(a => 
      (a.name || '').toLowerCase().includes(query) ||
      (a.artist || '').toLowerCase().includes(query)
    );
  }, [albums, activeUserPubkey, userPubkey, searchQuery, libraryMode, communityPubkeys]);

  const currentAlbumGroup = useMemo(() => {
    if (!selectedAlbum) return null;
    const albumNameLower = selectedAlbum.toLowerCase().trim();
    const artistNameLower = selectedArtist?.toLowerCase().trim();

    return albums.find(a => {
      const nameMatch = (a.name || '').toLowerCase().trim() === albumNameLower;
      const artistMatch = !artistNameLower || (a.artist || '').toLowerCase().trim() === artistNameLower;
      
      if (selectedYear) {
        return nameMatch && artistMatch && (a.year || '').toLowerCase().trim() === selectedYear.toLowerCase().trim();
      }
      return nameMatch && artistMatch;
    }) || albums.find(a => (a.name || '').toLowerCase().trim() === albumNameLower);
  }, [albums, selectedAlbum, selectedArtist, selectedYear]);

  const filteredTracks = useMemo(() => {
    if (activeTab !== 'tracks' && !selectedAlbum && !selectedArtist) return [];
    
    // CASE 1: Specific Album View - Use pre-calculated grouping from worker
    if (selectedAlbum && currentAlbumGroup) {
      // If a specific version isn't selected, show the "best" tracks (pre-deduplicated by worker)
      if (!selectedVersion) return currentAlbumGroup.bestTracks;

      // If a specific version IS selected, show exactly that uploader's tracks
      const [selPubkey, selFormat] = selectedVersion.split(':');
      return currentAlbumGroup.tracks.filter(t => {
        const trackFormat = (normalizeFormat(t.format || '').toUpperCase() || 'UNKNOWN');
        return t.pubkey === selPubkey && trackFormat === selFormat;
      });
    }

    // CASE 2: Artist Profile View - Use pre-calculated groups from the worker
    if (selectedArtist && !selectedAlbum) {
      const query = selectedArtist.toLowerCase().trim();
      
      // 1. Gather all tracks from albums explicitly assigned to this artist by the worker
      // This is the absolute source of truth for compilations and Album Artists.
      const artistAlbums = searchFilteredAlbums.filter(a => (a.artist || '').toLowerCase().trim() === query);
      const albumTracks = artistAlbums.flatMap(a => a.bestTracks);

      // 2. Gather featured tracks (where they aren't the Album Artist)
      const featuredTracks = searchFilteredTracks.filter(t => {
        const tAlbumNorm = (t.album || '').toLowerCase().trim();
        const alreadyInAlbum = artistAlbums.some(a => (a.name || '').toLowerCase().trim() === tAlbumNorm);
        if (alreadyInAlbum) return false;
        return (t.artist || '').toLowerCase().trim() === query || 
               (t.albumArtist || '').toLowerCase().trim() === query;
      });

      const result = [...albumTracks, ...featuredTracks];
      
      // 3. Simple ID-based deduplication
      const seenIds = new Set<string>();
      const finalResult = result.filter(t => {
        if (seenIds.has(t.id)) return false;
        seenIds.add(t.id);
        return true;
      });

      // 4. Sort by Year -> Album -> Track Number
      finalResult.sort((a, b) => {
        const aYear = (a.year || '').toLowerCase().trim();
        const bYear = (b.year || '').toLowerCase().trim();
        if (aYear !== bYear) return bYear.localeCompare(aYear);

        const aAlbum = (a.album || '').toLowerCase().trim();
        const bAlbum = (b.album || '').toLowerCase().trim();
        if (aAlbum !== bAlbum) return aAlbum.localeCompare(bAlbum);

        return sortTracks(a, b);
      });
      
      return finalResult;
    }

    // CASE 3: General Library View / Search
    let result = [...searchFilteredTracks];

    if (sortBy === 'recent') {
      result.sort((a, b) => b.createdAt - a.createdAt);
    } else if (sortBy === 'artist') {
      result.sort((a, b) => (a.artist || '').localeCompare(b.artist || '') || (a.album || '').localeCompare(b.album || '') || (a.year || '').localeCompare(b.year || '') || sortTracks(a, b));
    } else if (sortBy === 'album') {
      result.sort((a, b) => (a.album || '').localeCompare(b.album || '') || (a.year || '').localeCompare(b.year || '') || sortTracks(a, b));
    } else if (sortBy === 'year') {
      result.sort((a, b) => (b.year || '').localeCompare(a.year || '') || (a.album || '').localeCompare(b.album || '') || sortTracks(a, b));
    } else if (sortBy === 'title') {
      result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    }

    return result;
  }, [searchFilteredTracks, searchFilteredAlbums, selectedArtist, selectedAlbum, selectedYear, sortBy, selectedVersion, currentAlbumGroup, activeTab, activeUserPubkey, userPubkey, isActive]);

  const albumVersions = useMemo(() => {
    return currentAlbumGroup?.versions || [];
  }, [currentAlbumGroup]);

  const effectiveBestVersion = useMemo(() => {
    if (!selectedAlbum || !currentAlbumGroup) return null;
    const defaultV = currentAlbumGroup.bestVersion;
    if (!selectedVersion) return defaultV;
    const [selPubkey, selFormat] = selectedVersion.split(':');
    return currentAlbumGroup.tracks.find(t => 
      t.pubkey === selPubkey && normalizeFormat(t.format || '').toUpperCase() === selFormat
    ) || defaultV;
  }, [currentAlbumGroup, selectedVersion, selectedAlbum]);

  const currentHeroAlbum = useMemo(() => {
    if (!selectedAlbum) return null;
    return filteredTracks[0];
  }, [filteredTracks, selectedAlbum]);

  const artists = useMemo(() => {
    if (activeTab !== 'artists' && activeTab !== 'profile') return [];
    const artistMap = new Map<string, { count: number; images: string[] }>();
    searchFilteredAlbums.forEach(album => {
      const name = album.artist;
      const existing = artistMap.get(name);
      if (existing) {
        existing.count += album.count;
        if (album.image && existing.images.length < 4 && !existing.images.includes(album.image)) {
          existing.images.push(album.image);
        }
      } else {
        artistMap.set(name, { 
          count: album.count, 
          images: album.image ? [album.image] : [] 
        });
      }
    });
    return Array.from(artistMap.entries())
      .map(([name, data]) => ({ name, count: data.count, images: data.images }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [searchFilteredAlbums, activeTab]);

  const globalArtists = useMemo(() => {
    if (activeTab !== 'profile') return [];
    const artistMap = new Map<string, { count: number; images: string[] }>();
    albums.forEach(album => {
      const name = album.artist;
      const existing = artistMap.get(name);
      if (existing) {
        existing.count += album.count;
        if (album.image && existing.images.length < 4 && !existing.images.includes(album.image)) {
          existing.images.push(album.image);
        }
      } else {
        artistMap.set(name, { 
          count: album.count, 
          images: album.image ? [album.image] : [] 
        });
      }
    });
    return Array.from(artistMap.entries())
      .map(([name, data]) => ({ name, count: data.count, images: data.images }));
  }, [albums, activeTab]);

  const filteredPlaylists = useMemo(() => {
    const pubkey = userProfile?.pubkey;
    if (!pubkey) return [];
    const userPlaylists = playlists.filter(p => p.creator === pubkey);
    if (!searchQuery) return userPlaylists;
    const query = searchQuery.toLowerCase();
    return userPlaylists.filter(p => 
      p.title.toLowerCase().includes(query) || 
      p.description.toLowerCase().includes(query)
    );
  }, [playlists, userProfile?.pubkey, searchQuery]);

  const tabs: { id: LibraryTab; label: string; icon: any }[] = [
    { id: 'profile', label: 'Profile', icon: Star },
    { id: 'artists', label: 'Artists', icon: Users },
    { id: 'albums', label: 'Albums', icon: Disc },
    { id: 'tracks', label: 'Tracks', icon: Music },
    { id: 'playlists', label: 'Playlists', icon: Layers },
  ];

  const handleTabChange = (tab: LibraryTab) => {
    setActiveTab(tab);
    setPreviousTab(null);
  };

  const handleOpenAlbum = (albumName: string, albumArtist: string, albumYear?: string) => {
    setSearchQuery('');
    setSelectedAlbum(albumName);
    setSelectedArtist(albumArtist);
    setSelectedYear(albumYear || null);
    setSelectedVersion(null);
    setPreviousTab(activeTab);
    setActiveTab('tracks');
    onOpenAlbum?.(albumName, albumArtist, albumYear || null);
  };

  const handleOpenArtist = (artistName: string) => {
    setSearchQuery('');
    setSelectedAlbum(null);
    setSelectedYear(null);
    setSelectedArtist(artistName);
    setSelectedVersion(null);
    setPreviousTab(activeTab);
    setActiveTab('tracks');
    onOpenArtist?.(artistName);
  };

  return (
    <div className="space-y-6 text-left">
      {!userProfile && !isOtherUser ? (
        <div className="flex flex-col items-center justify-center py-20 bg-[#16161E] rounded-3xl border border-white/5 space-y-6 animate-fade-in shadow-xl">
          <div className="w-20 h-20 bg-orange-500/10 rounded-full flex items-center justify-center text-orange-500">
            <Music className="w-10 h-10" />
          </div>
          <div className="text-center space-y-2 max-w-sm">
            <h2 className="font-display font-black text-2xl text-white">Your Library is Empty</h2>
            <p className="text-sm text-zinc-500 font-medium">Connect your identity to see your uploaded tracks, curate playlists, and manage your music profile.</p>
          </div>
          <button 
            onClick={() => onShowLogin?.()} 
            className="px-8 py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black text-sm uppercase rounded-xl hover:scale-105 transition-all shadow-lg shadow-orange-500/20 border-none cursor-pointer"
          >
            Sign In to Start
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/5 pb-6">
            <div className="flex items-center gap-4 flex-1">
              <img 
                src={userProfile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${userProfile?.pubkey?.slice(0, 8) || 'default'}`}
                className="w-16 h-16 md:w-20 md:h-20 rounded-2xl border-2 border-white/5 object-cover shadow-2xl"
                alt={userProfile?.name || 'User'}
                referrerPolicy="no-referrer"
              />
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-display font-black text-white text-3xl tracking-tight truncate">
                    {isOtherUser ? `${userProfile?.name || 'User'}'s Library` : 'My Music Library'}
                  </h2>
                  {isOtherUser && userProfile?.pubkey && userPubkey && userProfile.pubkey !== userPubkey && (
                    <button
                      onClick={() => onToggleFollow?.(userProfile.pubkey)}
                      className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all select-none cursor-pointer border-none ${
                        communityPubkeys?.includes(userProfile.pubkey)
                          ? 'bg-[#222230] text-orange-500 border border-orange-500/30 hover:bg-orange-500/10'
                          : 'bg-orange-500 text-white hover:scale-105 hover:bg-orange-600'
                      }`}
                    >
                      {communityPubkeys?.includes(userProfile.pubkey) ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>
                <p className="text-xs text-zinc-500 font-medium">
                  {!isOtherUser && 'Curate and manage your music collection.'}
                </p>
              </div>
            </div>

            <div className="relative w-full md:w-72">
              <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your library..."
                className="w-full bg-[#16161E] text-xs text-zinc-200 pl-10 pr-4 py-2.5 rounded-xl border border-white/5 focus:ring-2 focus:ring-orange-500/50 outline-none transition-all font-semibold"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-1 bg-[#16161E] p-1 rounded-2xl w-fit border border-white/5">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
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

            {/* Library Mode Selector (Personal vs Community) */}
            {!isOtherUser && userProfile?.pubkey && (
              <div className="flex items-center gap-1 bg-[#16161E] p-1 rounded-2xl w-fit border border-white/5">
                <button
                  onClick={() => onLibraryModeChange?.('personal')}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all select-none cursor-pointer border-none ${
                    libraryMode === 'personal'
                      ? 'bg-[#222230] text-orange-500'
                      : 'text-zinc-500 hover:text-white bg-transparent'
                  }`}
                >
                  Personal
                </button>
                <button
                  onClick={() => onLibraryModeChange?.('community')}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all select-none cursor-pointer border-none flex items-center gap-1.5 ${
                    libraryMode === 'community'
                      ? 'bg-[#222230] text-orange-500'
                      : 'text-zinc-500 hover:text-white bg-transparent'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-orange-400" />
                  Community
                </button>
              </div>
            )}
          </div>

          {/* Community Members List Bar */}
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
                      <div 
                        key={pubkey}
                        className="flex flex-col items-center space-y-2 bg-[#16161E] border border-white/5 p-3 rounded-xl min-w-[100px] hover:border-white/10 transition-colors group relative"
                      >
                        {/* Unfollow small cross button */}
                        <button
                          onClick={() => onToggleFollow?.(pubkey)}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-500 hover:bg-rose-600 text-white rounded-full flex items-center justify-center border-none shadow-md cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                          title={`Unfollow ${name}`}
                        >
                          &times;
                        </button>
                        
                        <div className="w-10 h-10 rounded-full border border-white/10 p-0.5 shrink-0 overflow-hidden bg-[#12121A]">
                          <img 
                            src={avatar} 
                            className="w-full h-full rounded-full object-cover" 
                            alt={name}
                          />
                        </div>
                        <div className="text-center min-w-0 w-full">
                          <p className="text-[10px] font-bold text-zinc-300 truncate w-full">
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
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-4">
                      <button 
                        onClick={() => { 
                          setSelectedArtist(null); 
                          setSelectedAlbum(null); 
                          setSelectedYear(null); 
                          setSelectedVersion(null); 
                          if (previousTab) {
                            setActiveTab(previousTab);
                            setPreviousTab(null);
                          }
                        }}
                        className="p-2 hover:bg-white/5 rounded-full transition-colors group cursor-pointer"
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

                    {!selectedAlbum && (
                      <div className="flex items-center gap-4">
                        {selectedArtist && activeUserPubkey && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="relative" ref={activeArtistMenu === 'header' ? artistMenuRef : null}>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveArtistMenu(activeArtistMenu === 'header' ? null : 'header');
                                }}
                                className="p-1.5 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>

                              {activeArtistMenu === 'header' && (
                                <div className="absolute left-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                                  {onCloneArtist && selectedArtist && (isOtherUser || filteredTracks.some(t => t.pubkey !== userPubkey)) && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onCloneArtist(filteredTracks, selectedArtist);
                                        setActiveArtistMenu(null);
                                      }}
                                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                      Import Artist
                                    </button>
                                  )}

                                  {onPinArtist && selectedArtist && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onPinArtist(selectedArtist);
                                        setActiveArtistMenu(null);
                                      }}
                                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                                    >
                                      <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedArtists.includes(selectedArtist) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                                      {musicalProfile?.pinnedArtists.includes(selectedArtist) ? 'Unpin Artist' : 'Pin Artist to Profile'}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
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
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all cursor-pointer ${
                            sortBy === opt ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/20' : 'text-zinc-500 hover:text-zinc-300'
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
                    showAlbumHeaders={!!selectedArtist || !!selectedAlbum}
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
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {playlists.filter(p => musicalProfile.pinnedPlaylists.includes(p.dTag || p.id)).map(playlist => {
                        const creator = profiles[playlist.creator];
                        const firstTrackWithImage = playlist.trackIds
                          .map(id => {
                            if (id.startsWith('36787:')) {
                              const parts = id.split(':');
                              return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
                            }
                            const found = tracks.find(t => t.sha256 === id && !t.deleted);
                            if (found) return found;
                            return tracks.find(t => t.id === id && !t.deleted);
                          })
                          .find(t => t?.image);
                        const playlistImage = playlist.image || firstTrackWithImage?.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300';

                        return (
                          <div
                            key={`pinned-playlist-${playlist.id}`}
                            className="group relative rounded-2xl border border-orange-500/20 bg-[#16161E] hover:bg-[#20202A] p-5 flex flex-col justify-between hover:border-orange-500/40 transition-all cursor-pointer shadow-lg select-none"
                            onClick={() => onSelectPlaylist(playlist)}
                          >
                            <div className="flex gap-4">
                              <img 
                                src={playlistImage} 
                                alt={playlist.title}
                                className="w-16 h-16 rounded-xl object-cover border border-white/5 shadow-lg group-hover:scale-[1.02] transition-transform"
                                referrerPolicy="no-referrer"
                              />
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <h4 className="font-display font-bold text-white text-base group-hover:text-orange-400 transition-colors truncate">
                                  {playlist.title}
                                </h4>
                                <div className="flex items-center gap-1.5">
                                  <img 
                                    src={creator?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${playlist.creator.slice(0, 8)}`}
                                    className="w-4 h-4 rounded-full border border-white/10"
                                    alt={creator?.name || 'User'}
                                    referrerPolicy="no-referrer"
                                  />
                                  <p className="text-[10px] font-bold text-zinc-400 truncate">
                                    {creator?.name || 'Anon'}
                                  </p>
                                </div>
                              </div>
                              {onPinPlaylist && !isOtherUser && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); onPinPlaylist(playlist.dTag || playlist.id); }}
                                  className="p-1.5 bg-[#12121A] rounded-full text-orange-500 hover:text-rose-500 hover:bg-rose-500/10 shadow-lg shrink-0 h-fit transition-colors"
                                  title="Unpin Playlist"
                                >
                                  <Star className="w-3.5 h-3.5 fill-current" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pinned Artists */}
                {musicalProfile?.pinnedArtists && musicalProfile.pinnedArtists.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                      <Star className="w-4 h-4 text-orange-500 fill-current" />
                      Pinned Artists
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      {globalArtists.filter(a => musicalProfile.pinnedArtists.includes(a.name)).map((artist, idx) => (
                        <div
                          key={`pinned-${artist.name}-${idx}`}
                          onClick={() => {
                            handleOpenArtist(artist.name);
                          }}
                          className="group p-4 bg-[#16161E] rounded-2xl border border-orange-500/30 hover:border-orange-500/60 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg relative"
                        >
                          <ArtistCollage
                            images={artist.images}
                            artistName={artist.name}
                            className="w-24 h-24 rounded-full group-hover:scale-105 transition-transform overflow-hidden shadow-xl"
                          />
                          <div className="space-y-0.5 relative w-full">
                            <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate w-full px-2">
                              {artist.name}
                            </h4>
                            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{artist.count} Tracks</p>
                          </div>
                          
                          {/* Unpin button */}
                          {onPinArtist && (
                            <button
                              onClick={(e) => { e.stopPropagation(); onPinArtist(artist.name); }}
                              className="absolute top-2 right-2 p-1.5 bg-[#12121A] rounded-full text-orange-500 hover:text-rose-500 hover:bg-rose-500/10 shadow-lg"
                              title="Unpin Artist"
                            >
                              <Star className="w-3.5 h-3.5 fill-current" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Pinned Albums */}
                {musicalProfile?.pinnedAlbums && musicalProfile.pinnedAlbums.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                      <Star className="w-4 h-4 text-orange-500 fill-current" />
                      Pinned Albums
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      {albums.filter(a => musicalProfile.pinnedAlbums.some(pa => pa.title === a.name && pa.artist === a.artist)).map((album, idx) => (
                        <AlbumCard
                          key={`pinned-${album.name}-${album.artist}-${idx}`}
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
                {musicalProfile?.pinnedTracks && musicalProfile.pinnedTracks.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
                      <Star className="w-4 h-4 text-orange-500 fill-current" />
                      Pinned Tracks
                    </h3>
                    <div className="bg-[#12121A] rounded-2xl border border-white/5 p-1 relative">
                      <TrackList
                        tracks={musicalProfile.pinnedTracks.map(id => tracks.find(t => (t.dTag ? `36787:${t.pubkey}:${t.dTag}` : t.id) === id || t.id === id)).filter((t): t is Track => !!t)}
                        preserveOrder={true}
                        currentTrack={currentTrack}
                        isPlaying={isPlaying}
                        onTrackSelect={onTrackSelect}
                        onPlayNext={onPlayNext}
                        onAddToQueue={onAddToQueue}
                        onLike={onLike}
                        onZapClick={onZapClick}
                        onOpenAlbum={handleOpenAlbum}
                        onOpenArtist={handleOpenArtist}
                        playlists={playlists}
                        userPubkey={activeUserPubkey || userPubkey}
                        isOtherUser={isOtherUser}
                        onAddTrackToPlaylist={onAddTrackToPlaylist}
                        onEditTrack={onEditTrack}
                        onViewMetadata={onViewMetadata}
                        onRemoveFromLibrary={onRemoveFromLibrary}
                        onCloneTrack={onCloneTrack}
                        onCloneAlbum={onCloneAlbum}
                        onCloneArtist={onCloneArtist}
                        onEditAlbum={onEditAlbum}
                        onBroadcastTrack={onBroadcastTrack}
                        onBroadcastAlbum={onBroadcastAlbum}
                        onPinTrack={onPinTrack}
                        musicalProfile={localMusicalProfile || musicalProfile}
                        libraryPresence={libraryPresence}
                        communityPresence={communityPresence}
                        />
                    </div>
                  </div>
                )}
                
                {(!musicalProfile || ((!musicalProfile.pinnedArtists || musicalProfile.pinnedArtists.length === 0) && (!musicalProfile.pinnedAlbums || musicalProfile.pinnedAlbums.length === 0) && (!musicalProfile.pinnedTracks || musicalProfile.pinnedTracks.length === 0))) && (
                  <div className="py-20 text-center flex flex-col items-center justify-center space-y-4">
                    <div className="w-16 h-16 rounded-full bg-[#16161E] border border-white/5 flex items-center justify-center text-zinc-600 shadow-lg">
                      <Star className="w-8 h-8" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-zinc-400">Your Musical Profile is Empty</p>
                      <p className="text-xs text-zinc-600 max-w-sm mx-auto">
                        Pin your favorite artists, albums, and tracks to showcase your unique taste. Use the 3-dot menu on any item to pin it here.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'artists' && (
              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4 animate-fade-in">
                {artists.map((artist, idx) => (
                  <div
                    key={`${artist.name}-${idx}`}
                    onClick={() => {
                      handleOpenArtist(artist.name);
                    }}
                    className="group p-4 bg-[#16161E] rounded-2xl border border-white/5 hover:border-orange-500/30 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg"
                  >
                    <ArtistCollage
                      images={artist.images}
                      artistName={artist.name}
                      className="w-24 h-24 rounded-full group-hover:scale-105 transition-transform overflow-hidden shadow-xl"
                    />
                    <div className="space-y-0.5 relative w-full">
                      <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate w-full px-2">
                        {artist.name}
                      </h4>
                      <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{artist.count} Tracks</p>

                      {activeUserPubkey && (
                        <div className="absolute right-0 top-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const artistTracks = tracks.filter(t => t.artist === artist.name);
                              const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                              onPlayAlbum?.(deduped);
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
                              const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                              onAddToQueue(deduped);
                            }}
                            className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
                            title="Add to Queue"
                          >
                            <Plus className="w-4 h-4" />
                          </button>

                          <div className="relative" ref={activeArtistMenu === artist.name ? artistMenuRef : null}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveArtistMenu(activeArtistMenu === artist.name ? null : artist.name);
                              }}
                              className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                            {activeArtistMenu === artist.name && (
                              <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                                {onCloneArtist && (isOtherUser || tracks.some(t => t.artist === artist.name && t.pubkey !== userPubkey)) && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const artistTracks = tracks.filter(t => t.artist === artist.name);
                                      const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                                      onCloneArtist(deduped, artist.name);
                                      setActiveArtistMenu(null);
                                    }}
                                    className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5 text-zinc-500" />
                                    Import Artist
                                  </button>
                                )}
                                {onPinArtist && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onPinArtist(artist.name);
                                      setActiveArtistMenu(null);
                                    }}
                                    className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                                  >
                                    <Star className={`w-3.5 h-3.5 ${localMusicalProfile?.pinnedArtists.includes(artist.name) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                                    {localMusicalProfile?.pinnedArtists.includes(artist.name) ? 'Unpin from Profile' : 'Pin to Profile'}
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
            )}

            {activeTab === 'playlists' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 animate-fade-in">
                {filteredPlaylists.map(playlist => {
                  const creator = profiles[playlist.creator];
                  const firstTrackWithImage = playlist.trackIds
                    .map(id => {
                      if (id.startsWith('36787:')) {
                        const parts = id.split(':');
                        return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
                      }
                      const found = tracks.find(t => t.sha256 === id && !t.deleted);
                      if (found) return found;
                      return tracks.find(t => t.id === id && !t.deleted);
                    })
                    .find(t => t?.image);
                  const playlistImage = playlist.image || firstTrackWithImage?.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300';

                  return (
                    <div
                      key={playlist.id}
                      className="group relative rounded-2xl border border-white/5 bg-[#16161E] hover:bg-[#20202A] p-5 flex flex-col justify-between hover:border-orange-500/20 transition-all cursor-pointer shadow-lg select-none"
                      onClick={() => onSelectPlaylist(playlist)}
                    >
                      <div className="flex gap-4">
                        <img 
                          src={playlistImage} 
                          alt={playlist.title}
                          className="w-20 h-20 rounded-xl object-cover border border-white/5 shadow-lg group-hover:scale-[1.02] transition-transform"
                          referrerPolicy="no-referrer"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-display font-bold text-white text-lg group-hover:text-orange-400 transition-colors truncate">
                              {playlist.title}
                            </h4>
                            {!isOtherUser && (
                              <div className="relative" onClick={(e) => e.stopPropagation()}>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActivePlaylistMenu(activePlaylistMenu === playlist.id ? null : playlist.id);
                                  }}
                                  className="p-1 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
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
                                      className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                      <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                                      {musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'Unpin from Profile' : 'Pin to Profile'}
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (confirm(`Are you sure you want to delete "${playlist.title}"?`)) {
                                          onDeletePlaylist?.(playlist.id);
                                        }
                                        setActivePlaylistMenu(null);
                                      }}
                                      className="w-full px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      Delete Playlist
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
                              alt={creator?.name || 'Anon Gruuv\'r'}
                              referrerPolicy="no-referrer"
                            />
                            <p className="text-[10px] font-bold text-zinc-400 truncate">
                              <span className="text-zinc-650 font-medium">by</span> {creator?.name || 'Anon Gruuv\'r'} <span className="text-zinc-500 font-normal font-mono text-[8px]">({(() => {
                                try {
                                  const npub = creator?.npub || (playlist.creator.startsWith('npub1') ? playlist.creator : nip19.npubEncode(playlist.creator));
                                  return `${npub.slice(0, 8)}...${npub.slice(-8)}`;
                                } catch (e) {
                                  return playlist.creator.slice(0, 8) + '...';
                                }
                              })()})</span>
                            </p>
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex items-center justify-between text-[10px] font-mono font-bold text-zinc-500 border-t border-white/5 pt-4 mt-5">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 bg-zinc-800 rounded text-zinc-400">
                            {playlist.trackIds.length} Songs
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const playlistTracks = playlist.trackIds
                                .map(id => {
                                  if (id.startsWith('36787:')) {
                                    const parts = id.split(':');
                                    return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
                                  }
                                  const found = tracks.find(t => t.sha256 === id && !t.deleted);
                                  if (found) return found;
                                  return tracks.find(t => t.id === id && !t.deleted);
                                })
                                .filter((t): t is Track => !!t);
                              onAddToQueue(playlistTracks);
                            }}
                            className="p-1.5 text-zinc-400 hover:text-orange-400 hover:bg-orange-500/10 rounded-lg transition-colors cursor-pointer"
                            title="Add Playlist to Queue"
                          >
                            <Music className="w-3.5 h-3.5" />
                          </button>
                          {onDeletePlaylist && activeUserPubkey === playlist.creator && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (confirm(`Delete "${playlist.title}"?`)) {
                                  onDeletePlaylist(playlist.id);
                                }
                              }}
                              className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                              title="Delete Playlist"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayPlaylist(playlist);
                          }}
                          className="flex items-center gap-1.5 py-1.5 px-4 bg-orange-500 text-white rounded-lg hover:bg-orange-400 transition-all font-bold cursor-pointer shadow-md shadow-orange-500/10 border-none"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          PLAY
                        </button>
                      </div>
                    </div>
                  );
                })}
                {filteredPlaylists.length === 0 && (
                  <div className="col-span-full py-20 text-center space-y-3">
                    <div className="w-16 h-16 bg-[#16161E] rounded-full flex items-center justify-center mx-auto border border-white/5">
                      <Filter className="w-6 h-6 text-zinc-700" />
                    </div>
                    <p className="text-zinc-500 text-sm font-medium">No playlists match your search.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
});

export default LibraryView;
