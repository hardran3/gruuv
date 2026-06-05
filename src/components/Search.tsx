/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, memo, useRef, useCallback } from 'react';
import { 
  Search as SearchIcon, 
  Disc, 
  Users, 
  Radio, 
  Play, 
  Layers,
  ArrowLeft,
  MoreVertical,
  Music,
  Plus,
  Sparkle,
  Star,
  Tag,
  Loader,
  Pause
} from 'lucide-react';
import { Track, Playlist, NostrProfile, AudioSettings } from '../types';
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
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [drillDownView, setDrillDownView] = useState<{ type: 'album' | 'artist'; value: string; year?: string | null } | null>(null);
  const [activeVersionMenu, setActiveVersionMenu] = useState<boolean>(false);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const versionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handler = setTimeout(() => setDeferredSearchQuery(searchQuery), 350);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setActiveMenu(null);
      if (versionMenuRef.current && !versionMenuRef.current.contains(e.target as Node)) setActiveVersionMenu(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
      const albumTracks = artistAlbums.flatMap(a => a.bestTracks);
      const featuredTracks = tracks.filter(t => {
        if (t.deleted) return false;
        const tAlbumNorm = (t.album || '').toLowerCase().trim();
        if (artistAlbums.some(a => (a.name || '').toLowerCase().trim() === tAlbumNorm)) return false;
        return (t.artist || '').toLowerCase().trim() === query || (t.albumArtist || '').toLowerCase().trim() === query;
      });
      const result = [...albumTracks, ...featuredTracks];
      const seenIds = new Set<string>();
      return result.filter(t => {
        if (seenIds.has(t.id)) return false;
        seenIds.add(t.id);
        return true;
      }).sort((a, b) => (b.year || '').localeCompare(a.year || '') || (a.album || '').localeCompare(b.album || '') || sortTracks(a, b));
    }
    if (currentAlbumGroup) {
      const activeVersionId = selectedVersion;
      let resultTracks = currentAlbumGroup.tracks;
      if (activeVersionId) {
        const [selPubkey, selFormat] = activeVersionId.split(':');
        resultTracks = resultTracks.filter(t => t.pubkey === selPubkey && normalizeFormat(t.format || '').toUpperCase() === selFormat);
      }
      return groupTracksByVersion(resultTracks, audioSettings, userPubkey).map(tg => tg.bestVersion).sort(sortTracks);
    }
    return [];
  }, [tracks, albums, drillDownView, selectedVersion, currentAlbumGroup, audioSettings, userPubkey]);

  const albumVersions = useMemo(() => currentAlbumGroup?.versions || [], [currentAlbumGroup]);
  const effectiveBestVersion = useMemo(() => {
    if (drillDownView?.type !== 'album' || !currentAlbumGroup) return null;
    if (!selectedVersion) return currentAlbumGroup.bestVersion;
    const [selPubkey, selFormat] = selectedVersion.split(':');
    return currentAlbumGroup.tracks.find(t => t.pubkey === selPubkey && normalizeFormat(t.format || '').toUpperCase() === selFormat) || currentAlbumGroup.bestVersion;
  }, [currentAlbumGroup, selectedVersion, drillDownView]);

  const handleOpenAlbum = (name: string, artist: string, year: string | null) => {
    setSelectedVersion(null);
    setDrillDownView({ type: 'album', value: name, year });
    onOpenAlbum(name, artist, year);
  };

  const handleOpenArtist = (name: string) => {
    setSelectedVersion(null);
    setDrillDownView({ type: 'artist', value: name });
    onOpenArtist?.(name);
  };

  if (drillDownView) {
    const title = drillDownView.value;
    const subtitle = drillDownView.type === 'album' ? 'Album Collection' : 'Artist Collection';
    const artistOfAlbum = drillDownView.type === 'album' ? drillDownTracks[0]?.artist : title;
    const albumImage = drillDownView.type === 'album' ? (drillDownTracks[0]?.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300') : null;
    const albumYear = drillDownView.type === 'album' ? (drillDownTracks[0]?.year || drillDownView.year) : null;
    const bestVersion = drillDownView.type === 'album' ? drillDownTracks[0] : null;

    return (
      <div className="space-y-6 text-left animate-fade-in">
        <div className={`flex flex-col gap-6 border-b border-white/5 pb-8 ${activeMenu || activeVersionMenu ? 'relative z-50' : 'relative z-0'}`}>
          <div className="flex items-center gap-4">
            <button onClick={() => { setDrillDownView(null); setSelectedVersion(null); }} className="p-2 hover:bg-white/5 rounded-full transition-colors group cursor-pointer border-none bg-transparent" title="Back to search results"><ArrowLeft className="w-5 h-5 text-zinc-400 group-hover:text-white" /></button>
            <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em]">{subtitle}</span>
          </div>
          <div className="flex flex-col md:flex-row items-end gap-6">
            {drillDownView.type === 'album' ? (
              <img src={albumImage!} className="w-32 h-32 md:w-48 md:h-48 rounded-2xl object-cover shadow-2xl border border-white/5" alt={title} />
            ) : (
              <div className="w-32 h-32 md:w-48 md:h-48 rounded-full overflow-hidden border-2 border-white/5 shadow-2xl">
                <ArtistCollage images={drillDownTracks.filter(t => t.image).map(t => t.image!)} artistName={title} className="w-full h-full object-cover" />
              </div>
            )}
            <div className="flex-1 space-y-2 md:pb-2">
              <div className="flex items-center justify-between group/header">
                <h3 className="text-3xl md:text-5xl font-display font-black text-white tracking-tight">{title}</h3>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button onClick={(e) => { e.stopPropagation(); onPlayAlbum?.(drillDownTracks); }} className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-[10px] font-black transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"><Play className="w-3 h-3 fill-current" /> PLAY</button>
                  <button onClick={(e) => { e.stopPropagation(); onAddToQueue(drillDownTracks); }} className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-zinc-300 rounded-lg text-[10px] font-black transition-all border border-white/5 cursor-pointer"><Plus className="w-3 h-3" /> QUEUE</button>
                  <div className="relative ml-1" ref={activeMenu === 'header' ? menuRef : null}>
                    <button onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu === 'header' ? null : 'header'); }} className="p-1.5 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-all cursor-pointer border border-white/5 bg-transparent"><MoreVertical className="w-4 h-4" /></button>
                    {activeMenu === 'header' && (
                      <div className="absolute right-0 top-10 z-50 w-48 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden">
                        <div className="space-y-0.5 text-left">
                          {onCloneArtist && drillDownView.type === 'artist' && (
                            <button onClick={(e) => { e.stopPropagation(); onCloneArtist(drillDownTracks, title); setActiveMenu(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"><Plus className="w-3.5 h-3.5 text-zinc-500" />Import Artist</button>
                          )}
                          {onCloneAlbum && drillDownView.type === 'album' && (
                            <button onClick={(e) => { e.stopPropagation(); onCloneAlbum(drillDownTracks, title, artistOfAlbum || ''); setActiveMenu(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"><Plus className="w-3.5 h-3.5 text-zinc-500" />Import Album</button>
                          )}
                          {onPinArtist && drillDownView.type === 'artist' && (
                            <button onClick={(e) => { e.stopPropagation(); onPinArtist(title); setActiveMenu(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"><Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedArtists.includes(title) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />{musicalProfile?.pinnedArtists.includes(title) ? 'Unpin Artist' : 'Pin Artist to Profile'}</button>
                          )}
                          {onPinAlbum && drillDownView.type === 'album' && (
                            <button onClick={(e) => { e.stopPropagation(); onPinAlbum(title, artistOfAlbum || ''); setActiveMenu(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"><Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedAlbums.some(a => a.title === title && a.artist === (artistOfAlbum || '')) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />{musicalProfile?.pinnedAlbums.some(a => a.title === title && a.artist === (artistOfAlbum || '')) ? 'Unpin Album' : 'Pin Album to Profile'}</button>
                          )}
                          {onEditAlbum && (
                            <button onClick={(e) => { e.stopPropagation(); onEditAlbum(title, artistOfAlbum || '', drillDownTracks); setActiveMenu(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 border-none bg-transparent"><Tag className="w-3.5 h-3.5 text-zinc-500" />Album Info & Metadata</button>
                          )}
                          {onBroadcastAlbum && drillDownView.type === 'album' && userPubkey && drillDownTracks.some(t => t.pubkey === userPubkey) && (
                            <button onClick={async (e) => { e.stopPropagation(); setIsBroadcasting('header'); setActiveMenu(null); try { await onBroadcastAlbum(title, artistOfAlbum || ''); } finally { setIsBroadcasting(null); } }} disabled={isBroadcasting === 'header'} className="w-full px-3 py-2 text-xs text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 mt-1 disabled:opacity-50 border-none bg-transparent">
                              {isBroadcasting === 'header' ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}Broadcast Update
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
                <div className="flex items-center gap-2 text-orange-500"><Users className="w-4 h-4" /><span>{artistOfAlbum}</span></div>
                {albumYear && <div className="flex items-center gap-2 text-zinc-500"><Disc className="w-4 h-4" /><span>{albumYear}</span></div>}
                <div className="flex items-center gap-2 text-zinc-500"><Music className="w-4 h-4" /><span>{drillDownTracks.length} Tracks</span></div>
                {drillDownView.type === 'album' && bestVersion && (
                  <div className="flex items-center gap-2 relative" ref={versionMenuRef}>
                    <span className="opacity-30">•</span>
                    <button onClick={(e) => { e.stopPropagation(); if (albumVersions.length > 1) setActiveVersionMenu(!activeVersionMenu); }} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black border transition-all cursor-pointer ${ activeVersionMenu ? 'bg-orange-500 border-orange-500 text-white' : 'bg-orange-500/10 border-orange-500/20 text-orange-400 hover:bg-orange-500/20' }`}>
                      <span>{selectedVersion || normalizeFormat(effectiveBestVersion?.format || '')}</span>
                      {effectiveBestVersion?.bitrate && <><span className="opacity-30">•</span><span>{parseInt(effectiveBestVersion.bitrate) >= 1000 ? (parseInt(effectiveBestVersion.bitrate)/1000).toFixed(1) + 'M' : effectiveBestVersion.bitrate.replace('kbps', '')}</span></>}
                      {albumVersions.length > 1 && <span className="ml-0.5 opacity-50 text-[7px]">▼</span>}
                    </button>
                    {activeVersionMenu && albumVersions.length > 1 && (
                      <div className="absolute left-4 top-9 z-50 w-56 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                        <p className="px-3 py-1 text-[8px] font-black text-zinc-500 uppercase tracking-widest border-b border-white/5 mb-1">Available Versions</p>
                        {albumVersions.map(v => {
                          const isSelected = selectedVersion === v.id || (!selectedVersion && v.id === normalizeFormat(effectiveBestVersion?.format || '').toUpperCase());
                          return (
                            <button key={v.id} onClick={(e) => { e.stopPropagation(); setSelectedVersion(v.id); setActiveVersionMenu(false); }} className={`w-full px-3 py-2 text-[10px] flex flex-col gap-0.5 hover:bg-white/5 transition-all cursor-pointer border-none bg-transparent ${ isSelected ? 'bg-orange-500/10 text-orange-400' : 'text-zinc-400' }`}>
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
        <div className="bg-[#12121A] rounded-2xl border border-white/5 overflow-hidden shadow-2xl relative">
          <TrackList tracks={drillDownTracks} currentTrack={currentTrack} isPlaying={isPlaying} onTrackSelect={onTrackSelect!} onPlayNext={onPlayNext!} onAddToQueue={onAddToQueue} onLike={onLike!} onZapClick={onZapClick!} playlists={playlists} onAddTrackToPlaylist={onAddTrackToPlaylist!} onCloneTrack={onCloneTrack} onBroadcastTrack={onBroadcastTrack} onCloneAlbum={onCloneAlbum} onCloneArtist={onCloneArtist} onEditTrack={onViewMetadata} onEditAlbum={onEditAlbum} onViewMetadata={onViewMetadata} onPlayAlbum={onPlayAlbum} userPubkey={userPubkey} showArtist={drillDownView.type === 'album'} showAlbum={drillDownView.type === 'artist'} showAlbumHeaders={drillDownView.type === 'artist'} audioSettings={audioSettings} onPinTrack={onPinTrack} musicalProfile={musicalProfile} libraryPresence={libraryPresence} communityPresence={communityPresence} />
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
                      {playlist.image ? <img src={playlist.image} alt={playlist.title} className="w-full h-full object-cover" /> : <Layers className="w-10 h-10 text-zinc-600 group-hover:text-orange-500 transition-colors" />}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display font-bold text-white text-lg group-hover:text-orange-400 transition-colors truncate">{playlist.title}</h4>
                        <div className="relative" onClick={(e) => e.stopPropagation()} ref={activeMenu === playlist.id ? menuRef : null}>
                          <button onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu === playlist.id ? null : playlist.id); }} className="p-1 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-none bg-transparent"><MoreVertical className="w-4 h-4" /></button>
                          {activeMenu === playlist.id && (
                            <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                              {onPinPlaylist && (
                                <button onClick={(e) => { e.stopPropagation(); onPinPlaylist?.(playlist.dTag || playlist.id); setActiveMenu(null); }} className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent"><Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />{musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'Unpin from Profile' : 'Pin to Profile'}</button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-zinc-500 line-clamp-2 leading-relaxed">{playlist.description || 'No description provided.'}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {activeTab === 'tracks' && (
              <div className="bg-[#12121A] rounded-2xl border border-white/5 overflow-hidden shadow-2xl">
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
