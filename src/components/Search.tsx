/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, memo, useRef } from 'react';
import { 
  Search as SearchIcon, 
  Disc, 
  Users, 
  Radio, 
  Play, 
  Layers,
  ArrowLeft,
  Music,
  Plus,
  Sparkle,
  Star,
  Tag,
  Loader,
  Pause
} from 'lucide-react';
import { Track, Playlist, NostrProfile, AudioSettings } from '../types';
import AlbumArt from './AlbumArt';
import TrackList from './TrackList';
import ArtistCollage from './ArtistCollage';
import { normalizeFormat, sortTracks, groupTracksByVersion } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface SearchProps {
  isActive: boolean;
  tracks: Track[];
  albums: import('../utils/grouping').AlbumGroup[];
  playlists: Playlist[];
  profiles: Record<string, NostrProfile>;
  onSelectPlaylist: (playlist: Playlist) => void;
  onOpenAlbum: (album: string, artist: string, year: string | null) => void;
  onOpenArtist?: (artist: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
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
  audioSettings?: AudioSettings;
  onPinTrack?: (track: Track) => void;
  onPinAlbum?: (title: string, artist: string) => void;
  onPinArtist?: (artist: string) => void;
  onPinPlaylist?: (dTag: string) => void;
  onViewMetadata?: (track: Track) => void;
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
  onViewMetadata,
  musicalProfile,
  libraryPresence,
  communityPresence
}: SearchProps) {
  const [activeTab, setActiveTab] = useState<SearchTab>('artists');
  const [searchQuery, setSearchQuery] = useState('');
  const [deferredSearchQuery, setDeferredSearchQuery] = useState('');
  const [drillDownView, setDrillDownView] = useState<{ type: 'album' | 'artist'; value: string; year?: string | null } | null>(null);

  useEffect(() => {
    const handler = setTimeout(() => setDeferredSearchQuery(searchQuery), 350);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  const searchFilteredTracks = useMemo(() => {
    if (!isActive || !deferredSearchQuery || deferredSearchQuery.length < 3) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    return tracks.filter(t => !t.deleted && (
      (t.title || '').toLowerCase().includes(query) ||
      (t.artist || '').toLowerCase().includes(query) ||
      (t.album || '').toLowerCase().includes(query) ||
      (t.genre && t.genre.toLowerCase().includes(query))
    ));
  }, [tracks, deferredSearchQuery, isActive]);

  const searchFilteredAlbums = useMemo(() => {
    if (!isActive || !deferredSearchQuery || deferredSearchQuery.length < 2) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    return albums.filter(a => 
      (a.name || '').toLowerCase().includes(query) || 
      (a.artist || '').toLowerCase().includes(query) ||
      a.tracks.some(t => (t.title || '').toLowerCase().includes(query))
    ).sort((a, b) => (b.year || '').localeCompare(a.year || '') || a.name.localeCompare(b.name));
  }, [albums, deferredSearchQuery, isActive]);

  const searchFilteredArtists = useMemo(() => {
    if (!isActive || !deferredSearchQuery || deferredSearchQuery.length < 2) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    const artistMap = new Map<string, { name: string; count: number; images: string[]; latest: number }>();
    albums.forEach(album => {
      if ((album.artist || '').toLowerCase().includes(query)) {
        const existing = artistMap.get(album.artist);
        if (!existing) {
          artistMap.set(album.artist, { name: album.artist, count: album.tracks.length, images: album.image ? [album.image] : [], latest: album.lastUpdated });
        } else {
          existing.count += album.tracks.length;
          if (album.image && !existing.images.includes(album.image) && existing.images.length < 4) existing.images.push(album.image);
          if (album.lastUpdated > existing.latest) existing.latest = album.lastUpdated;
        }
      }
    });
    return Array.from(artistMap.values()).sort((a, b) => b.latest - a.latest);
  }, [albums, deferredSearchQuery, isActive]);

  const searchFilteredPlaylists = useMemo(() => {
    if (!isActive || !deferredSearchQuery || deferredSearchQuery.length < 2) return [];
    const query = deferredSearchQuery.toLowerCase().trim();
    return playlists.filter(p => (p.title || '').toLowerCase().includes(query) || (p.description || '').toLowerCase().includes(query));
  }, [playlists, deferredSearchQuery, isActive]);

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

  const handleOpenAlbum = (name: string, artist: string, year: string | null) => {
    setDrillDownView({ type: 'album', value: name, year });
    onOpenAlbum(name, artist, year);
  };

  const handleOpenArtist = (name: string) => {
    setDrillDownView({ type: 'artist', value: name });
    onOpenArtist?.(name);
  };

  if (drillDownView) {
    const subtitle = drillDownView.type === 'album' ? 'Album Collection' : 'Artist Collection';

    return (
      <div className="space-y-6 text-left animate-fade-in">
        <div className="flex items-center gap-4">
          <button onClick={() => { setDrillDownView(null); }} className="p-2 hover:bg-white/5 rounded-full transition-colors group cursor-pointer border-none bg-transparent" title="Back to search results"><ArrowLeft className="w-5 h-5 text-zinc-400 group-hover:text-white" /></button>
          <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em]">{subtitle}</span>
        </div>
        <div className="bg-[#12121A] rounded-2xl border border-white/5 shadow-2xl relative p-1">
          <TrackList 
            tracks={drillDownTracks} 
            currentTrack={currentTrack} 
            isPlaying={isPlaying} 
            onTrackSelect={onTrackSelect!} 
            onPlayNext={onPlayNext!} 
            onAddToQueue={onAddToQueue} 
            onLike={onLike!} 
            onZapClick={onZapClick!} 
            playlists={playlists} 
            onAddTrackToPlaylist={onAddTrackToPlaylist!} 
            onCloneTrack={onCloneTrack} 
            onBroadcastTrack={onBroadcastTrack} 
            onCloneAlbum={onCloneAlbum} 
            onCloneArtist={onCloneArtist} 
            onEditTrack={onViewMetadata} 
            onEditAlbum={onEditAlbum} 
            onViewMetadata={onViewMetadata} 
            onPlayAlbum={onPlayAlbum} 
            userPubkey={userPubkey} 
            showArtist={drillDownView.type === 'album'} 
            showAlbum={drillDownView.type === 'artist'} 
            showAlbumHeaders={drillDownView.type === 'artist'} 
            heroAlbum={currentAlbumGroup || undefined}
            onPinAlbum={onPinAlbum}
            onPinArtist={onPinArtist}
            audioSettings={audioSettings} 
            onPinTrack={onPinTrack} 
            musicalProfile={musicalProfile} 
            libraryPresence={libraryPresence} 
            communityPresence={communityPresence} 
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12 text-left animate-fade-in">
      <div className="space-y-4 px-1 border-b border-white/5 pb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex-1 max-w-2xl relative group">
            <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500 group-focus-within:text-orange-500 transition-colors" />
            <input type="text" placeholder="Search the decentralized network..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full bg-[#16161E] border border-white/5 rounded-2xl py-4 pl-12 pr-4 text-white focus:ring-2 focus:ring-orange-500/50 outline-none transition-all shadow-xl font-medium" />
          </div>
          <div className="flex p-1 bg-[#16161E] rounded-xl border border-white/5 shadow-lg">
            {(['artists', 'albums', 'playlists', 'tracks'] as SearchTab[]).map(tab => (
              <button key={tab} onClick={() => setActiveTab(tab)} className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all cursor-pointer border-none ${activeTab === tab ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'}`}>{tab}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="min-h-[400px]">
        {deferredSearchQuery.length >= 2 ? (
          <div className="space-y-12">
            {activeTab === 'artists' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                {searchFilteredArtists.map((artist) => (
                  <div key={artist.name} className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all text-center space-y-4 cursor-pointer select-none shadow-xl" onClick={() => handleOpenArtist(artist.name)}>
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
            )}
            {activeTab === 'albums' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                {searchFilteredAlbums.map((album, idx) => (
                  <AlbumCard key={`${album.name}-${album.artist}-${idx}`} album={album} onPlay={onPlayAlbum || (() => {})} onQueue={onAddToQueue} onOpen={handleOpenAlbum} onClone={onCloneAlbum} onCloneArtist={onCloneArtist} onEdit={onEditAlbum} onBroadcast={onBroadcastAlbum} userPubkey={userPubkey} audioSettings={audioSettings} onPinAlbum={onPinAlbum} onViewMetadata={onViewMetadata} musicalProfile={musicalProfile} libraryPresence={libraryPresence} communityPresence={communityPresence} />
                ))}
              </div>
            )}
            {activeTab === 'playlists' && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {searchFilteredPlaylists.map(playlist => (
                  <div key={playlist.id} className="group p-4 bg-[#16161E] rounded-3xl border border-white/5 hover:border-orange-500/30 transition-all flex items-center gap-5 cursor-pointer select-none shadow-xl" onClick={() => onSelectPlaylist(playlist)}>
                    <div className="w-20 h-20 rounded-xl bg-[#20202A] flex items-center justify-center border border-white/5 overflow-hidden shadow-lg">
                      {playlist.image ? <AlbumArt src={playlist.image} alt={playlist.title} className="w-full h-full object-cover" /> : <Layers className="w-10 h-10 text-zinc-600 group-hover:text-orange-500 transition-colors" />}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display font-bold text-white text-lg group-hover:text-orange-400 transition-colors truncate">{playlist.title}</h4>
                      </div>
                      <p className="text-xs text-zinc-500 line-clamp-2 leading-relaxed">{playlist.description || 'No description provided.'}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {activeTab === 'tracks' && (
              <div className="bg-[#12121A] rounded-2xl border border-white/5 shadow-2xl p-1 relative">
                <TrackList tracks={searchFilteredTracks} currentTrack={currentTrack} isPlaying={isPlaying} onTrackSelect={onTrackSelect!} onPlayNext={onPlayNext!} onAddToQueue={onAddToQueue} onLike={onLike!} onZapClick={onZapClick!} playlists={playlists} onAddTrackToPlaylist={onAddTrackToPlaylist!} onCloneTrack={onCloneTrack} onBroadcastTrack={onBroadcastTrack} onCloneAlbum={onCloneAlbum} onCloneArtist={onCloneArtist} onEditTrack={onViewMetadata} onEditAlbum={onEditAlbum} onViewMetadata={onViewMetadata} onPlayAlbum={onPlayAlbum} userPubkey={userPubkey} showArtist={true} showAlbum={true} audioSettings={audioSettings} onPinTrack={onPinTrack} musicalProfile={musicalProfile} libraryPresence={libraryPresence} communityPresence={communityPresence} />
              </div>
            )}
          </div>
        ) : (
          <div className="py-20 text-center flex flex-col items-center justify-center space-y-4 opacity-30">
            <div className="w-16 h-16 rounded-3xl bg-zinc-900 flex items-center justify-center mx-auto border border-white/5 text-zinc-700"><SearchIcon className="w-6 h-6" /></div>
            <div className="space-y-1"><p className="text-zinc-500 text-sm font-medium">{searchQuery ? (deferredSearchQuery.length < 3 ? "Keep typing to search tracks..." : `No matches found matching "${searchQuery}"`) : "Find artists, albums, and songs across the network"}</p></div>
          </div>
        )}
      </div>
    </div>
  );
});

export default Search;
