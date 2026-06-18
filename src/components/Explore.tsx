/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, memo, useRef, useCallback } from 'react';
import { 
  Radio,
  Layers,
  Disc,
  Play,
  Sparkle,
  ArrowLeft,
  Users,
  Star,
  Heart
} from 'lucide-react';
import AlbumArt from './AlbumArt';
import { Track, Playlist, NostrProfile } from '../types';
import TrackList from './TrackList';
import ArtistCollage from './ArtistCollage';
import { AlbumGroup } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface ExploreProps {
  tracks: Track[];
  albums: AlbumGroup[];
  playlists: Playlist[];
  profiles: Record<string, NostrProfile>;
  onSelectPlaylist: (playlist: Playlist) => void;
  onOpenAlbum: (album: string, artist: string, year: string | null) => void;
  onOpenArtist?: (artist: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  statusHistory?: any[];
  userStatuses?: Record<string, any>;
  currentTrack?: Track | null;
  isPlaying?: boolean;
  onTrackSelect?: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onLike?: (trackId: string) => void;
  onZapClick?: (track: Track) => void;
  onAddTrackToPlaylist?: (trackId: string, playlistId: string) => void;
  onCloneTrack?: (track: Track) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (name: string, artist: string, exactTracks?: Track[]) => void;
  onBroadcastTrack?: (track: Track) => Promise<void>;
  onBroadcastAlbum?: (albumName: string, artistName: string) => Promise<void>;
  userPubkey?: string;
  onPinAlbum: (title: string, artist: string) => void;
  onPinArtist: (artist: string) => void;
  onViewMetadata?: (track: Track) => void;
  musicalProfile?: import('../types').MusicalProfile | null;
  musicalProfiles?: Record<string, import('../types').MusicalProfile>;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
  onConvertFlac?: (album: AlbumGroup) => void;
}

const Explore = memo(function Explore({
  tracks,
  albums,
  playlists,
  profiles,
  onSelectPlaylist,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  onAddToQueue,
  statusHistory = [],
  userStatuses = {},
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayNext,
  onLike,
  onZapClick,
  onAddTrackToPlaylist,
  onCloneTrack,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  onBroadcastTrack,
  onBroadcastAlbum,
  userPubkey,
  onPinAlbum,
  onPinArtist,
  onViewMetadata,
  musicalProfile,
  musicalProfiles = {},
  libraryPresence,
  communityPresence,
  onConvertFlac
}: ExploreProps) {
  const [cols, setCols] = useState(5);
  const [visibleRecentCount, setVisibleRecentCount] = useState(15); 
  const [drillDownView, setDrillDownView] = useState<{ type: 'album' | 'artist'; value: string; year?: string | null } | null>(null);
  const randomSeedRef = useRef(Math.floor(Math.random() * 100));

  useEffect(() => {
    const updateCols = () => {
      const width = window.innerWidth;
      if (width < 640) setCols(2);
      else if (width < 900) setCols(3);
      else if (width < 1150) setCols(3); 
      else if (width < 1400) setCols(4);
      else if (width < 1700) setCols(5);
      else setCols(6);
    };
    updateCols();
    window.addEventListener('resize', updateCols);
    return () => window.removeEventListener('resize', updateCols);
  }, []);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    if (observerRef.current) observerRef.current.disconnect();
    if (node) {
      observerRef.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
          setVisibleRecentCount(prev => Math.min(prev + 12, 1000));
        }
      }, { threshold: 0.1 });
      observerRef.current.observe(node);
    }
  }, []);

  const nowPlayingAlbums = useMemo(() => {
    if (albums.length === 0 || !statusHistory.length) return [];
    const activeTrackLinks = new Set<string>();
    const albumToLatestStatus = new Map<string, number>();
    statusHistory.forEach(status => {
      if (status.links) status.links.forEach((link: string) => activeTrackLinks.add(link));
    });
    const activeAlbums = albums.filter(album => {
      let latestTime = 0;
      const hasActiveTrack = album.tracks.some(track => {
        const matches = activeTrackLinks.has(track.id) || 
                       (track.dTag && activeTrackLinks.has(`36787:${track.pubkey}:${track.dTag}`)) ||
                       (track.sha256 && activeTrackLinks.has(track.sha256));
        if (matches) {
          statusHistory.forEach(s => {
            const sLinks = s.links || [];
            if (sLinks.includes(track.id) || 
                (track.dTag && sLinks.includes(`36787:${track.pubkey}:${track.dTag}`)) ||
                (track.sha256 && sLinks.includes(track.sha256))) {
              if (s.createdAt > latestTime) latestTime = s.createdAt;
            }
          });
        }
        return matches;
      });
      if (hasActiveTrack) {
        albumToLatestStatus.set(album.id, latestTime);
        return true;
      }
      return false;
    });
    return activeAlbums
      .sort((a, b) => (albumToLatestStatus.get(b.id) || 0) - (albumToLatestStatus.get(a.id) || 0))
      .slice(0, cols);
  }, [albums, statusHistory, cols]);

  const mostLikedSongs = useMemo(() => {
    return [...tracks]
      .filter(t => !t.deleted && (t.likesCount || 0) > 0)
      .sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0))
      .slice(0, 10);
  }, [tracks]);

  const recentArtists = useMemo(() => {
    if (albums.length === 0) return [];
    const artistMap = new Map<string, { name: string; image: string; latest: number; count: number; images: string[] }>();
    albums.forEach(album => {
      if (!album.artist || album.artist.toLowerCase().trim() === 'various artists') return;
      const existing = artistMap.get(album.artist);
      if (!existing) {
        artistMap.set(album.artist, {
          name: album.artist,
          image: album.image || '',
          latest: album.lastUpdated,
          count: album.tracks.length,
          images: album.image ? [album.image] : []
        });
      } else {
        existing.count += album.tracks.length;
        if (album.lastUpdated > existing.latest) existing.latest = album.lastUpdated;
        if (album.image && !existing.images.includes(album.image) && existing.images.length < 4) existing.images.push(album.image);
      }
    });
    const artistRows = cols <= 3 ? 3 : 2;
    return Array.from(artistMap.values()).sort((a, b) => b.latest - a.latest).slice(0, cols * artistRows); 
  }, [albums, cols]);

  const recentAlbums = useMemo(() => {
    if (albums.length === 0) return [];
    return [...albums].sort((a, b) => b.lastUpdated - a.lastUpdated).slice(0, visibleRecentCount); 
  }, [albums, visibleRecentCount]);

  const flacAlbums = useMemo(() => {
    if (albums.length === 0) return [];
    return albums
      .filter(a => {
        const fmts = a.availableFormats.map(f => f.toUpperCase());
        return fmts.includes('FLAC');
      })
      .sort((a, b) => {
        const keyA = `${a.artist}:${a.name}`;
        const keyB = `${b.artist}:${b.name}`;
        const hashA = keyA.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        const hashB = keyB.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        const seed = randomSeedRef.current;
        return ((hashA + seed) % 100) - ((hashB + seed) % 100) || keyA.localeCompare(keyB);
      })
      .slice(0, cols);
  }, [albums, cols]);

  const latestPlaylists = useMemo(() => {
    if (playlists.length === 0) return [];
    return [...playlists].sort((a, b) => b.createdAt - a.createdAt).slice(0, cols); 
  }, [playlists, cols]);

  const pinnedArtists = useMemo(() => {
    if (!Object.keys(musicalProfiles).length) return [];

    const artistSet = new Set<string>();
    const userToArtists = new Map<string, string[]>();

    Object.entries(musicalProfiles).forEach(([pubkey, profile]) => {
      const userArtists = new Set<string>();
      
      // 1. Explicitly pinned artists
      profile.pinnedArtists.forEach(a => userArtists.add(a));

      // 2. Artists from pinned tracks
      profile.pinnedTracks.forEach(trackRef => {
        const t = tracks.find(track => 
          track.id === trackRef || 
          (track.pubkey === trackRef.split(':')[1] && track.dTag === trackRef.split(':')[2])
        );
        if (t && t.artist) userArtists.add(t.artist);
      });

      // Limit per user and add to global set
      const limited = Array.from(userArtists).slice(0, 3);
      userToArtists.set(pubkey, limited);
      limited.forEach(a => artistSet.add(a));
    });

    // Resolve artist metadata (images, counts)
    const artistMap = new Map<string, { name: string; images: string[]; count: number; latest: number }>();
    
    // Use the existing library data to get images/counts for these pinned artists
    albums.forEach(album => {
      if (artistSet.has(album.artist)) {
        const existing = artistMap.get(album.artist);
        if (!existing) {
          artistMap.set(album.artist, {
            name: album.artist,
            images: album.image ? [album.image] : [],
            count: album.tracks.length,
            latest: album.lastUpdated
          });
        } else {
          existing.count += album.tracks.length;
          if (album.lastUpdated > existing.latest) existing.latest = album.lastUpdated;
          if (album.image && !existing.images.includes(album.image) && existing.images.length < 4) {
            existing.images.push(album.image);
          }
        }
      }
    });

    return Array.from(artistMap.values())
      .sort((a, b) => {
        // Stable pseudo-random sort based on name hash to prevent jumping UI
        const hashA = a.name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        const hashB = b.name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        const seed = randomSeedRef.current;
        return ((hashA + seed) % 100) - ((hashB + seed) % 100) || a.name.localeCompare(b.name);
      })
      .slice(0, cols * 2);
  }, [musicalProfiles, tracks, albums, cols]);

  const pinnedAlbums = useMemo(() => {
    if (!Object.keys(musicalProfiles).length) return [];

    const albumKeys = new Set<string>(); // "artist:title"
    const userToAlbums = new Map<string, string[]>();

    Object.entries(musicalProfiles).forEach(([pubkey, profile]) => {
      const userAlbums = new Set<string>();

      // 1. Explicitly pinned albums
      profile.pinnedAlbums.forEach(a => userAlbums.add(`${a.artist}:${a.title}`));

      // 2. Albums from pinned tracks
      profile.pinnedTracks.forEach(trackRef => {
        const t = tracks.find(track => 
          track.id === trackRef || 
          (track.pubkey === trackRef.split(':')[1] && track.dTag === trackRef.split(':')[2])
        );
        if (t && t.album && t.artist) userAlbums.add(`${t.artist}:${t.album}`);
      });

      const limited = Array.from(userAlbums).slice(0, 3);
      userToAlbums.set(pubkey, limited);
      limited.forEach(k => albumKeys.add(k));
    });

    const resolvedAlbums: AlbumGroup[] = [];
    albumKeys.forEach(key => {
      const [artist, title] = key.split(':');
      const found = albums.find(a => 
        a.artist.toLowerCase() === artist.toLowerCase() && 
        a.name.toLowerCase() === title.toLowerCase()
      );
      if (found) resolvedAlbums.push(found);
    });

    return resolvedAlbums
      .sort((a, b) => {
        // Stable pseudo-random sort based on name/artist hash to prevent jumping UI
        const keyA = `${a.artist}:${a.name}`;
        const keyB = `${b.artist}:${b.name}`;
        const hashA = keyA.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        const hashB = keyB.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        const seed = randomSeedRef.current;
        return ((hashA + seed) % 100) - ((hashB + seed) % 100) || keyA.localeCompare(keyB);
      })
      .slice(0, cols * 2);
  }, [musicalProfiles, tracks, albums, cols]);

  const currentAlbumGroup = useMemo(() => {
    if (!drillDownView || drillDownView.type !== 'album') return null;
    return albums.find(a => {
      const nameMatch = a.name.toLowerCase().trim() === drillDownView.value.toLowerCase().trim();
      if (drillDownView.year) return nameMatch && (a.year || '').toLowerCase().trim() === drillDownView.year.toLowerCase().trim();
      return nameMatch;
    });
  }, [albums, drillDownView]);

  const drillDownTracks = useMemo(() => {
    if (!drillDownView) return [];
    if (drillDownView.type === 'artist') {
      const query = drillDownView.value.toLowerCase().trim();
      const artistAlbums = albums.filter(a => (a.artist || '').toLowerCase().trim() === query);
      const albumTracks = artistAlbums.flatMap(a => a.tracks);
      const featuredTracks = tracks.filter(t => {
        if (t.deleted) return false;
        const tAlbumNorm = (t.album || '').toLowerCase().trim();
        if (artistAlbums.some(a => (a.name || '').toLowerCase().trim() === tAlbumNorm)) return false;
        return (t.artist || '').toLowerCase().trim() === query || (t.albumArtist || '').toLowerCase().trim() === query;
      });
      return [...albumTracks, ...featuredTracks];
    }
    if (currentAlbumGroup) {
      return currentAlbumGroup.tracks;
    }
    return [];
  }, [tracks, albums, drillDownView, currentAlbumGroup]);

  const handleOpenAlbumLocal = (albumName: string, albumArtist: string, albumYear?: string | null) => {
    setDrillDownView({ type: 'album', value: albumName, year: albumYear });
    onOpenAlbum?.(albumName, albumArtist, albumYear || null);
  };

  const handleOpenArtistLocal = (artistName: string) => {
    setDrillDownView({ type: 'artist', value: artistName });
    onOpenArtist?.(artistName);
  };

  if (drillDownView) {
    const subtitle = drillDownView.type === 'album' ? 'Album Collection' : 'Artist Collection';

    return (
      <div className="space-y-6 text-left animate-fade-in">
        <div className="flex items-center gap-4">
          <button 
            onClick={() => { setDrillDownView(null); }}
            className="p-2 hover:bg-white/5 rounded-full transition-colors group cursor-pointer border-none bg-transparent"
            title="Back to discovery"
          >
            <ArrowLeft className="w-5 h-5 text-zinc-400 group-hover:text-white" />
          </button>
          <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em]">{subtitle}</span>
        </div>

        <div className="bg-[#12121A] rounded-2xl border border-white/5 shadow-2xl relative p-1">
          <TrackList 
            tracks={drillDownTracks} 
            currentTrack={currentTrack || null} 
            isPlaying={!!isPlaying} 
            preserveOrder={true} 
            onTrackSelect={onTrackSelect || (() => {})} 
            onPlayNext={onPlayNext || (() => {})} 
            onAddToQueue={onAddToQueue} 
            onLike={onLike || (() => {})} 
            onZapClick={onZapClick || (() => {})} 
            playlists={playlists} 
            onAddTrackToPlaylist={onAddTrackToPlaylist || (() => {})} 
            onCloneTrack={onCloneTrack} 
            onCloneAlbum={onCloneAlbum} 
            onCloneArtist={onCloneArtist} 
            onEditTrack={onViewMetadata} 
            onEditAlbum={onEditAlbum} 
            onViewMetadata={onViewMetadata} 
            onBroadcastTrack={onBroadcastTrack} 
            onBroadcastAlbum={onBroadcastAlbum} 
            onPlayAlbum={onPlayAlbum} 
            userPubkey={userPubkey} 
            showArtist={drillDownView.type === 'album'} 
            showAlbum={drillDownView.type === 'artist'} 
            showAlbumHeaders={drillDownView.type === 'artist'} 
            heroAlbum={currentAlbumGroup || undefined}
            onPinAlbum={onPinAlbum}
            onPinArtist={onPinArtist}
            musicalProfile={musicalProfile}
            libraryPresence={libraryPresence} 
            communityPresence={communityPresence} 
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-12 pb-12 text-left animate-fade-in">
      <div className="space-y-1.5 border-b border-white/5 pb-6">
        <h2 className="font-display font-black text-white text-3xl tracking-tight">Discover</h2>
        <p className="text-xs text-zinc-500 font-medium uppercase tracking-widest">Global Decentralized Music Network</p>
      </div>

      {nowPlayingAlbums.length > 0 && (
        <section className="space-y-5">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-orange-500/10 rounded-lg"><Radio className="w-5 h-5 text-orange-500" /></div>
            <div>
              <h3 className="font-display font-black text-xl text-white tracking-tight">Trending Now</h3>
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Active listening across the network</p>
            </div>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {nowPlayingAlbums.map((album) => (
              <AlbumCard key={`trending-${album.name}-${album.artist}`} album={album} isActive={Object.values(userStatuses).some(s => album.tracks.some(t => (s.links || []).includes(t.id) || (t.dTag && (s.links || []).includes(`36787:${t.pubkey}:${t.dTag}`)) || (t.sha256 && (s.links || []).includes(t.sha256))))} onPlay={onPlayAlbum || (() => {})} onQueue={onAddToQueue} onOpen={handleOpenAlbumLocal} onClone={onCloneAlbum} onCloneArtist={onCloneArtist} onEdit={onEditAlbum} onBroadcast={onBroadcastAlbum} onConvertFlac={onConvertFlac} userPubkey={userPubkey} onPinAlbum={onPinAlbum} isPinned={musicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)} onViewMetadata={onViewMetadata} libraryPresence={libraryPresence} communityPresence={communityPresence} />
            ))}
          </div>
        </section>
      )}

      {mostLikedSongs.length > 0 && (
        <section className="space-y-5">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-rose-500/10 rounded-lg"><Heart className="w-5 h-5 text-rose-500 fill-current" /></div>
            <div>
              <h3 className="font-display font-black text-xl text-white tracking-tight">Most Liked</h3>
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Songs with the most reaction likes on the network</p>
            </div>
          </div>
          <div className="bg-[#12121A] rounded-2xl border border-white/5 shadow-2xl relative p-1">
            <TrackList
              tracks={mostLikedSongs}
              currentTrack={currentTrack || null}
              isPlaying={!!isPlaying}
              preserveOrder={true}
              onTrackSelect={onTrackSelect || (() => {})}
              onPlayNext={onPlayNext || (() => {})}
              onAddToQueue={onAddToQueue}
              onLike={onLike || (() => {})}
              onZapClick={onZapClick || (() => {})}
              playlists={playlists}
              onAddTrackToPlaylist={onAddTrackToPlaylist || (() => {})}
              onCloneTrack={onCloneTrack}
              onCloneAlbum={onCloneAlbum}
              onCloneArtist={onCloneArtist}
              onEditTrack={onViewMetadata}
              onEditAlbum={onEditAlbum}
              onViewMetadata={onViewMetadata}
              onBroadcastTrack={onBroadcastTrack}
              onBroadcastAlbum={onBroadcastAlbum}
              onPlayAlbum={onPlayAlbum}
              userPubkey={userPubkey}
              showArtist={true}
              showAlbum={true}
              onPinAlbum={onPinAlbum}
              onPinArtist={onPinArtist}
              musicalProfile={musicalProfile}
              libraryPresence={libraryPresence}
              communityPresence={communityPresence}
            />
          </div>
        </section>
      )}

      {flacAlbums.length > 0 && (
        <section className="space-y-6">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-cyan-500/10 rounded-lg"><Sparkle className="w-5 h-5 text-cyan-400" /></div>
            <div>
              <h3 className="font-display font-black text-xl text-white tracking-tight">High-Fidelity Audio</h3>
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Lossless FLAC albums discovered on the network</p>
            </div>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {flacAlbums.map((album) => (
              <AlbumCard key={`flac-${album.id}`} album={album} onPlay={onPlayAlbum || (() => {})} onQueue={onAddToQueue} onOpen={handleOpenAlbumLocal} onClone={onCloneAlbum} onCloneArtist={onCloneArtist} onEdit={onEditAlbum} onBroadcast={onBroadcastAlbum} onConvertFlac={onConvertFlac} userPubkey={userPubkey} onPinAlbum={onPinAlbum} isPinned={musicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)} onViewMetadata={onViewMetadata} libraryPresence={libraryPresence} communityPresence={communityPresence} />
            ))}
          </div>
        </section>
      )}

      {pinnedArtists.length > 0 && (
        <section className="space-y-6">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-orange-500/10 rounded-lg"><Star className="w-5 h-5 text-orange-500" /></div>
            <div>
              <h3 className="font-display font-black text-xl text-white tracking-tight">Pinned Artists</h3>
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Hand-picked by the community</p>
            </div>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {pinnedArtists.map((artist) => (
              <div key={`pinned-artist-${artist.name}`} className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all text-center space-y-4 cursor-pointer select-none shadow-xl" onClick={() => handleOpenArtistLocal(artist.name)}>
                <div className="aspect-square rounded-full bg-[#20202A] flex items-center justify-center border-2 border-white/5 shadow-inner group-hover:scale-[1.03] transition-transform overflow-hidden relative">
                  <ArtistCollage images={artist.images} artistName={artist.name} />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Play className="w-10 h-10 text-white fill-current" /></div>
                </div>
                <div className="space-y-1 px-1">
                  <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate">{artist.name}</h4>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{artist.count} Tracks</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {pinnedAlbums.length > 0 && (
        <section className="space-y-6">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-orange-500/10 rounded-lg"><Sparkle className="w-5 h-5 text-orange-500" /></div>
            <div>
              <h3 className="font-display font-black text-xl text-white tracking-tight">Pinned Albums</h3>
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Essential listening from user profiles</p>
            </div>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {pinnedAlbums.map((album) => (
              <AlbumCard key={`pinned-album-${album.id}`} album={album} onPlay={onPlayAlbum || (() => {})} onQueue={onAddToQueue} onOpen={handleOpenAlbumLocal} onClone={onCloneAlbum} onCloneArtist={onCloneArtist} onEdit={onEditAlbum} onBroadcast={onBroadcastAlbum} onConvertFlac={onConvertFlac} userPubkey={userPubkey} onPinAlbum={onPinAlbum} isPinned={musicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)} onViewMetadata={onViewMetadata} libraryPresence={libraryPresence} communityPresence={communityPresence} />
            ))}
          </div>
        </section>
      )}

      {latestPlaylists.length > 0 && (
        <section className="space-y-6">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-orange-500/10 rounded-lg"><Layers className="w-5 h-5 text-orange-500" /></div>
              <h3 className="font-display font-black text-xl text-white tracking-tight">Recent Playlists</h3>
            </div>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {latestPlaylists.map((playlist) => (
              <div key={playlist.id} className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all text-left space-y-4 cursor-pointer select-none shadow-xl" onClick={() => onSelectPlaylist(playlist)}>
                <div className="aspect-square rounded-2xl bg-[#20202A] flex items-center justify-center border border-white/5 shadow-inner group-hover:scale-[1.03] transition-transform overflow-hidden relative">
                  {playlist.image ? <AlbumArt src={playlist.image} alt={playlist.title} className="w-full h-full object-cover" /> : <Layers className="w-12 h-12 text-zinc-600 group-hover:text-orange-500 transition-colors" />}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Play className="w-10 h-10 text-white fill-current" /></div>
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate">{playlist.title}</h4>
                  <div className="flex items-center gap-1.5"><p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider truncate">{profiles[playlist.creator]?.name || 'Unknown User'}</p></div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {recentArtists.length > 0 && (
        <section className="space-y-6">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-orange-500/10 rounded-lg"><Users className="w-5 h-5 text-orange-500" /></div>
            <h3 className="font-display font-black text-xl text-white tracking-tight">Recent Artists</h3>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {recentArtists.map((artist) => (
              <div key={artist.name} className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all text-center space-y-4 cursor-pointer select-none shadow-xl" onClick={() => handleOpenArtistLocal(artist.name)}>
                <div className="aspect-square rounded-full bg-[#20202A] flex items-center justify-center border-2 border-white/5 shadow-inner group-hover:scale-[1.03] transition-transform overflow-hidden relative">
                  <ArtistCollage images={artist.images} artistName={artist.name} />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Play className="w-10 h-10 text-white fill-current" /></div>
                </div>
                <div className="space-y-1 px-1">
                  <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate">{artist.name}</h4>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{artist.count} Tracks</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {recentAlbums.length > 0 && (
        <section className="space-y-6 relative">
          <div className="flex items-center gap-2 px-1">
            <div className="p-2 bg-orange-500/10 rounded-lg"><Disc className="w-5 h-5 text-orange-500" /></div>
            <h3 className="font-display font-black text-xl text-white tracking-tight">Recent Albums</h3>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {recentAlbums.map((album) => (
              <AlbumCard key={`recent-${album.id}`} album={album} onPlay={onPlayAlbum || (() => {})} onQueue={onAddToQueue} onOpen={handleOpenAlbumLocal} onClone={onCloneAlbum} onCloneArtist={onCloneArtist} onEdit={onEditAlbum} onBroadcast={onBroadcastAlbum} onConvertFlac={onConvertFlac} userPubkey={userPubkey} onPinAlbum={onPinAlbum} isPinned={musicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)} onViewMetadata={onViewMetadata} libraryPresence={libraryPresence} communityPresence={communityPresence} />
            ))}
          </div>
          <div ref={sentinelRef} className="h-10 w-full pointer-events-none" />
        </section>
      )}
    </div>
  );
});

export default Explore;
