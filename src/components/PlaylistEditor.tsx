/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef } from 'react';
import { 
  X, 
  Loader, 
  CheckCircle, 
  Layers, 
  Image as ImageIcon, 
  Upload, 
  Search, 
  Plus, 
  Trash2, 
  ChevronUp, 
  ChevronDown, 
  Pencil,
  Clock,
  Disc,
  Globe,
  Users
} from 'lucide-react';
import { Playlist, Track, AudioSettings } from '../types';
import { nostrClient } from '../utils/nostr';
import { groupTracksByVersion } from '../utils/grouping';

interface PlaylistEditorProps {
  playlist: Playlist;
  allTracks: Track[];
  userProfile: { pubkey: string; name: string; privkey?: string };
  communityPubkeys?: string[];
  audioSettings?: AudioSettings;
  onSave: (updatedPlaylist: Playlist) => void;
  onClose: () => void;
}

export default function PlaylistEditor({ 
  playlist, 
  allTracks, 
  userProfile, 
  communityPubkeys = [], 
  audioSettings,
  onSave, 
  onClose 
}: PlaylistEditorProps) {
  // Metadata State
  const [title, setTitle] = useState(playlist.title);
  const [description, setDescription] = useState(playlist.description || '');
  const [imageUrl, setImageUrl] = useState(playlist.image || '');
  const [alt, setAlt] = useState(playlist.alt || '');
  const [showMetadata, setShowMetadata] = useState(false);

  // Track State - list of track IDs
  const [editableTrackIds, setEditableTrackIds] = useState<string[]>(playlist.trackIds);
  
  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'library' | 'global'>('library');
  
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'err'>('idle');
  const [errMsg, setErrMsg] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Resolve Track Objects for the current list
  const currentTracks = useMemo(() => {
    return editableTrackIds.map(id => {
      if (id.startsWith('36787:')) {
        const parts = id.split(':');
        const dTag = parts[2];
        const pubkey = parts[1];
        return allTracks.find(t => t.dTag === dTag && t.pubkey === pubkey && !t.deleted);
      }
      const found = allTracks.find(t => (t.sha256 === id || t.id === id) && !t.deleted);
      if (found) return found;
      return allTracks.find(t => t.id === id && !t.deleted);
    }).filter((t): t is Track => !!t);
  }, [editableTrackIds, allTracks]);

  // Filter library for Search (DEDUPLICATED)
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const query = searchQuery.toLowerCase().trim();
    // Exclude tracks already in the playlist to avoid simple duplicates
    const currentIdSet = new Set(editableTrackIds);
    
    // Define the 'Community Library' set (User + Followed Members)
    const librarySet = new Set([userProfile.pubkey, ...communityPubkeys]);
    
    // 1. Filter by query and scope
    const filtered = allTracks.filter(t => {
      if (t.deleted) return false;

      // Filter by scope
      if (searchScope === 'library' && !librarySet.has(t.pubkey)) return false;

      return (
        t.title.toLowerCase().includes(query) || 
        t.artist.toLowerCase().includes(query) || 
        (t.album && t.album.toLowerCase().includes(query))
      );
    });

    // 2. Group by version to ensure only one entry per song in results
    const trackGroups = groupTracksByVersion(filtered, audioSettings, userProfile.pubkey);
    
    // 3. Map to best version and filter out existing tracks
    return trackGroups
      .map(tg => tg.bestVersion)
      .filter(t => {
        const identifier = (t.pubkey && t.dTag) ? `36787:${t.pubkey}:${t.dTag}` : (t.sha256 || t.id);
        return !currentIdSet.has(identifier);
      })
      .slice(0, 100); 
  }, [searchQuery, allTracks, editableTrackIds, searchScope, userProfile.pubkey, communityPubkeys, audioSettings]);

  // Helpers
  const handleAddTrack = (track: Track) => {
    const identifier = (track.pubkey && track.dTag) ? `36787:${track.pubkey}:${track.dTag}` : (track.sha256 || track.id);
    setEditableTrackIds(prev => [...prev, identifier]);
  };

  const handleRemoveTrack = (index: number) => {
    setEditableTrackIds(prev => prev.filter((_, i) => i !== index));
  };

  const handleMoveTrack = (index: number, direction: 'up' | 'down') => {
    const newIds = [...editableTrackIds];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newIds.length) return;
    
    [newIds[index], newIds[targetIndex]] = [newIds[targetIndex], newIds[index]];
    setEditableTrackIds(newIds);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setErrMsg('');
    try {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const sha256Hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

      const report = await nostrClient.uploadToBlossom(file, sha256Hex);
      setImageUrl(report.url);
      if (!alt) setAlt(`Playlist artwork for ${title}`);
    } catch (err: any) {
      console.error('Blossom upload failed:', err);
      setErrMsg(err?.message || 'Failed to upload image to Blossom.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSave = async () => {
    setStatus('saving');
    setErrMsg('');

    try {
      const updatedPlaylist: Playlist = {
        ...playlist,
        title,
        description,
        image: imageUrl || undefined,
        alt: alt || undefined,
        trackIds: editableTrackIds
      };

      const savedPlaylist = await nostrClient.publishPlaylist(updatedPlaylist, allTracks);
      setStatus('success');
      setTimeout(() => {
        onSave(savedPlaylist);
      }, 1200);
    } catch (err: any) {
      console.error('Failed to update playlist:', err);
      setErrMsg(err?.message || 'Unknown error saving playlist.');
      setStatus('err');
    }
  };

  const formatDuration = (s: number) => {
    const m = Math.floor(s / 60);
    const rs = Math.floor(s % 60);
    return `${m}:${rs.toString().padStart(2, '0')}`;
  };

  const totalDuration = currentTracks.reduce((sum, t) => sum + t.duration, 0);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-xl animate-fade-in font-sans text-left"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-full max-w-6xl h-[90vh] bg-[#12121A] rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden flex flex-col mx-4">
        
        {/* Header */}
        <div className="flex items-center justify-between px-8 py-6 border-b border-white/5 bg-[#16161E]/50">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-500">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-display font-black text-white tracking-tight leading-none mb-1">Playlist Editor</h2>
              <p className="text-xs text-zinc-500 font-medium">Curate and organize your musical journey</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowMetadata(!showMetadata)}
              className={`p-2.5 rounded-xl transition-all flex items-center gap-2 font-bold text-xs border cursor-pointer ${
                showMetadata ? 'bg-orange-500 text-white border-transparent shadow-lg shadow-orange-500/20' : 'bg-white/5 text-zinc-400 border-white/10 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Pencil className="w-4 h-4" />
              {showMetadata ? 'BACK TO TRACKS' : 'EDIT METADATA'}
            </button>
            <button
              onClick={handleSave}
              disabled={status === 'saving'}
              className="px-6 py-2.5 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black text-xs tracking-wider uppercase rounded-xl border-none shadow-lg shadow-orange-500/20 cursor-pointer hover:scale-105 active:scale-95 transition-all disabled:opacity-50 disabled:hover:scale-100"
            >
              {status === 'saving' ? (
                <span className="flex items-center gap-2">
                  <Loader className="w-4 h-4 animate-spin" />
                  PUBLISHING...
                </span>
              ) : 'SAVE & PUBLISH'}
            </button>
            <button
              onClick={onClose}
              className="p-2.5 bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white rounded-xl transition-all cursor-pointer border-none"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* LEFT PANE: Current Tracklist */}
          <div className={`flex-1 flex flex-col border-r border-white/5 ${showMetadata ? 'hidden' : 'flex'}`}>
            <div className="p-6 border-b border-white/5 bg-black/20 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-widest">Your Tracklist</h3>
                <p className="text-[10px] text-zinc-500 font-bold mt-1 uppercase">
                  {currentTracks.length} Songs • {Math.floor(totalDuration / 60)} Minutes
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar bg-black/10">
              {currentTracks.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-40">
                  <Disc className="w-16 h-16 text-zinc-600 animate-pulse" />
                  <p className="text-sm font-bold text-zinc-500 uppercase tracking-widest">Playlist is Empty</p>
                  <p className="text-[10px] text-zinc-600 max-w-[200px]">Search for tracks on the right to start curating.</p>
                </div>
              ) : (
                currentTracks.map((track, idx) => (
                  <div 
                    key={`${track.id}-${idx}`}
                    className="flex items-center gap-3 p-3 bg-[#1A1A24] rounded-2xl border border-white/5 group hover:border-orange-500/30 transition-all shadow-sm"
                  >
                    <div className="flex flex-col gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button 
                        onClick={() => handleMoveTrack(idx, 'up')}
                        disabled={idx === 0}
                        className="p-1 hover:text-orange-400 disabled:opacity-20 cursor-pointer border-none bg-transparent"
                        title="Move Up"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => handleMoveTrack(idx, 'down')}
                        disabled={idx === currentTracks.length - 1}
                        className="p-1 hover:text-orange-400 disabled:opacity-20 cursor-pointer border-none bg-transparent"
                        title="Move Down"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>

                    <img src={track.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300'} className="w-12 h-12 rounded-xl object-cover shadow-md" alt="" />
                    
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-white truncate leading-none mb-1">{track.title}</p>
                      <p className="text-[11px] text-zinc-500 font-bold truncate uppercase tracking-tighter">{track.artist}</p>
                    </div>

                    <div className="flex items-center gap-4">
                      <span className="text-[10px] font-mono text-zinc-600 font-bold">{formatDuration(track.duration)}</span>
                      <button 
                        onClick={() => handleRemoveTrack(idx)}
                        className="p-2.5 text-zinc-600 hover:text-rose-500 hover:bg-rose-500/10 rounded-xl transition-all cursor-pointer border-none bg-transparent"
                        title="Remove Track"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* RIGHT PANE: Search / Discovery */}
          <div className={`w-96 flex flex-col bg-black/20 ${showMetadata ? 'hidden' : 'flex'}`}>
            <div className="p-6 border-b border-white/5 space-y-4 bg-black/20">
              <div className="flex items-center gap-1.5 bg-[#1A1A24] p-1 rounded-2xl border border-white/5">
                <button
                  onClick={() => setSearchScope('library')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer border-none ${
                    searchScope === 'library' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Library
                </button>
                <button
                  onClick={() => setSearchScope('global')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer border-none ${
                    searchScope === 'global' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  Global
                </button>
              </div>

              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input 
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${searchScope === 'library' ? 'Community...' : 'the Network...'}`}
                  className="w-full bg-[#1A1A24] text-[13px] text-white pl-11 pr-4 py-3.5 rounded-2xl border border-white/10 focus:ring-2 focus:ring-orange-500/50 outline-none transition-all shadow-inner placeholder:text-zinc-600"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
              {searchQuery.trim() === '' ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-4">
                  <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center text-zinc-700">
                    <Search className="w-8 h-8" />
                  </div>
                  <div>
                    <p className="text-xs font-black text-zinc-500 uppercase tracking-widest mb-1">Discovery Hub</p>
                    <p className="text-[10px] text-zinc-600 font-bold leading-relaxed">
                      {searchScope === 'library' 
                        ? "Quickly find tracks from your followed community members." 
                        : "Search every track your client has indexed across all relays."}
                    </p>
                  </div>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-8 text-center text-zinc-600 text-[10px] font-black uppercase tracking-[0.2em]">
                  No matching tracks found
                </div>
              ) : (
                searchResults.map(track => (
                  <button
                    key={track.id}
                    onClick={() => handleAddTrack(track)}
                    className="w-full flex items-center gap-3 p-3 rounded-2xl hover:bg-white/10 transition-all text-left group border-none bg-transparent cursor-pointer border border-transparent hover:border-white/5"
                  >
                    <div className="relative shrink-0">
                      <img src={track.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300'} className="w-11 h-11 rounded-xl object-cover border border-white/10" alt="" />
                      <div className="absolute inset-0 bg-orange-500/80 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-xl">
                        <Plus className="w-5 h-5 text-white" />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] font-bold text-zinc-300 group-hover:text-orange-400 truncate leading-tight">{track.title}</p>
                      <p className="text-[10px] text-zinc-600 font-bold truncate uppercase tracking-tight">{track.artist}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* METADATA EDITOR OVERLAY */}
          {showMetadata && (
            <div className="flex-1 flex flex-col bg-black/40 animate-in fade-in slide-in-from-bottom-4 duration-300 overflow-y-auto custom-scrollbar">
              <div className="max-w-3xl mx-auto w-full p-12 space-y-12">
                <div className="flex flex-col md:flex-row items-center md:items-start gap-10">
                  <div className="relative group w-56 h-56 bg-[#1A1A24] rounded-[3rem] border-2 border-white/5 flex items-center justify-center overflow-hidden shrink-0 shadow-2xl transition-all hover:border-orange-500/50">
                    {imageUrl ? (
                      <img src={imageUrl} alt="Preview" className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-16 h-16 text-zinc-700" />
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer border-none"
                    >
                      <div className="flex flex-col items-center gap-2">
                        <Upload className="w-8 h-8 text-white" />
                        <span className="text-[10px] font-black text-white uppercase tracking-widest">Upload Art</span>
                      </div>
                    </button>
                    {isUploading && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <Loader className="w-10 h-10 text-orange-400 animate-spin" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-6 w-full">
                    <div className="space-y-2">
                      <label className="text-[11px] font-black text-zinc-500 uppercase tracking-widest ml-1">Playlist Title</label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Name your curation..."
                        className="w-full bg-[#1A1A24] text-3xl font-display font-black text-white p-5 rounded-[2rem] border border-white/5 focus:ring-4 focus:ring-orange-500/20 outline-none transition-all shadow-inner placeholder:text-zinc-800"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] font-black text-zinc-500 uppercase tracking-widest ml-1">Description</label>
                      <textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        rows={4}
                        placeholder="Tell the story of this collection. What's the vibe?"
                        className="w-full bg-[#1A1A24] text-sm font-bold text-zinc-300 p-5 rounded-[2rem] border border-white/5 focus:ring-4 focus:ring-orange-500/20 outline-none transition-all resize-none shadow-inner placeholder:text-zinc-800 leading-relaxed"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-2">
                    <label className="text-[11px] font-black text-zinc-500 uppercase tracking-widest ml-1">Direct Artwork URL</label>
                    <input
                      type="url"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="https://artwork-server.com/image.jpg"
                      className="w-full bg-[#1A1A24] text-[12px] font-mono text-zinc-400 p-4 rounded-2xl border border-white/10 focus:ring-4 focus:ring-orange-500/20 outline-none transition-all"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[11px] font-black text-zinc-500 uppercase tracking-widest ml-1">Artwork Alt Text</label>
                    <input
                      type="text"
                      value={alt}
                      onChange={(e) => setAlt(e.target.value)}
                      placeholder="e.g. Minimalist album cover with neon lights"
                      className="w-full bg-[#1A1A24] text-[12px] font-bold text-zinc-400 p-4 rounded-2xl border border-white/10 focus:ring-4 focus:ring-orange-500/20 outline-none transition-all"
                    />
                  </div>
                </div>

                <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="image/*" className="hidden" />

                {(status === 'err' || errMsg) && (
                  <div className="p-5 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-xs font-black uppercase tracking-widest">
                    ERROR: {errMsg}
                  </div>
                )}

                <div className="pt-4">
                  <button
                    onClick={() => setShowMetadata(false)}
                    className="w-full py-5 bg-white/5 hover:bg-white/10 text-white font-black text-xs tracking-[0.3em] uppercase rounded-3xl border border-white/10 transition-all cursor-pointer shadow-xl"
                  >
                    CONTINUE CURATING TRACKS
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Status Notification Overlay (Success) */}
        {status === 'success' && (
          <div className="absolute inset-0 z-[200] bg-[#12121A] flex flex-col items-center justify-center animate-in fade-in duration-500 p-12">
            <div className="h-32 w-32 rounded-[3.5rem] bg-orange-500/15 border-2 border-orange-500 flex items-center justify-center text-orange-500 shadow-[0_0_80px_rgba(249,115,22,0.4)] animate-bounce mb-10">
              <CheckCircle className="w-16 h-16" />
            </div>
            <div className="text-center space-y-3">
              <h3 className="text-4xl font-display font-black text-white tracking-tighter uppercase leading-none">Curation Published</h3>
              <p className="text-zinc-500 font-black text-[10px] uppercase tracking-[0.4em] pt-2">Broadcasting changes to the Nostr network</p>
            </div>
            <div className="mt-16 w-64 h-1 bg-white/5 rounded-full overflow-hidden">
               <div className="h-full bg-orange-500 animate-[progress_1.2s_ease-in-out_infinite]" style={{ width: '40%' }}></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
