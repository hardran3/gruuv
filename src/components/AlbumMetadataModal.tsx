/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, Tag, Calendar, Music, Disc, User, 
  Image as ImageIcon, Wand2, Loader, CheckCircle, 
  ChevronDown, ChevronUp, History, Sparkles, Plus,
  Layers, Users
} from 'lucide-react';
import { Track, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';
import { AlbumGroup, findAlbumMetadataVariants, normalizeFormat } from '../utils/grouping';

interface AlbumMetadataModalProps {
  album: AlbumGroup;
  isEditable: boolean;
  userProfile: { pubkey: string; name: string; privkey?: string } | null;
  allAlbums: AlbumGroup[];
  profiles: Record<string, NostrProfile>;
  onSave: (updatedTracks: Track[]) => void;
  onClose: () => void;
}

export default function AlbumMetadataModal({ 
  album, 
  isEditable: initialIsEditable, 
  userProfile, 
  allAlbums, 
  profiles,
  onSave, 
  onClose 
}: AlbumMetadataModalProps) {
  // Owned tracks in this group
  const ownedTracks = useMemo(() => 
    album.tracks.filter(t => t.pubkey === userProfile?.pubkey && !t.deleted),
  [album.tracks, userProfile?.pubkey]);

  // Local state for bulk fields
  const [albumTitle, setAlbumTitle] = useState(album.name);
  const [albumArtist, setAlbumArtist] = useState(album.artist === 'Various Artists' ? '' : album.artist);
  const [actualAlbumArtist, setActualAlbumArtist] = useState(album.tracks[0]?.albumArtist || '');
  const [genre, setGenre] = useState(album.tracks[0]?.genre || '');
  const [year, setYear] = useState(album.year || '');
  const [coverUrl, setCoverUrl] = useState(album.image || '');

  // UI state
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'err'>('idle');
  const [isFetchingMetadata, setIsFetchingMetadata] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [activeVariantId, setActiveVariantId] = useState<string>(album.id);

  // Discovery: Find all community versions of this album
  const variants = useMemo(() => findAlbumMetadataVariants(album, allAlbums), [album, allAlbums]);
  const activeVariant = useMemo(() => variants.find(v => v.id === activeVariantId) || album, [variants, activeVariantId, album]);

  const isCurrentlyEditable = initialIsEditable && activeVariantId === album.id;

  // When active variant changes, update fields (if in view mode or if specifically "applied")
  useEffect(() => {
    if (!isCurrentlyEditable) {
      setAlbumTitle(activeVariant.name);
      setAlbumArtist(activeVariant.artist === 'Various Artists' ? '' : activeVariant.artist);
      setActualAlbumArtist(activeVariant.tracks[0]?.albumArtist || '');
      setGenre(activeVariant.tracks[0]?.genre || '');
      setYear(activeVariant.year || '');
      setCoverUrl(activeVariant.image || '');
    }
  }, [activeVariant, isCurrentlyEditable]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!userProfile || ownedTracks.length === 0) return;
    
    setStatus('saving');
    try {
      const updatedTracks: Track[] = [];
      for (const track of ownedTracks) {
        const updatedData = {
          ...track,
          album: albumTitle,
          artist: actualAlbumArtist ? track.artist : albumArtist,
          albumArtist: actualAlbumArtist || track.albumArtist,
          genre: genre || track.genre,
          year: year || track.year,
          image: coverUrl || track.image,
        };
        const { id, createdAt, pubkey, zapsCount, likesCount, commentsCount, source, lastPublishReport, ...cleanData } = updatedData;
        const newTrack = await nostrClient.updateTrack(track, cleanData, userProfile);
        updatedTracks.push(newTrack);
        // Small delay for batch safety
        if (ownedTracks.indexOf(track) < ownedTracks.length - 1) await nostrClient.sleep(350);
      }
      setStatus('success');
      setTimeout(() => onSave(updatedTracks), 1500);
    } catch (err: any) {
      setErrMsg(err?.message || 'Save failed');
      setStatus('err');
    }
  };

  return (
    <div 
      className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl animate-fade-in font-sans text-left"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-full max-w-4xl bg-[#16161E] rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-8 py-6 border-b border-white/5 bg-[#12121A]">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-500">
              <Disc className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-display font-black text-white tracking-tight">Album Information</h2>
              <p className="text-xs text-zinc-500 font-medium">
                {isCurrentlyEditable ? `Bulk edit ${ownedTracks.length} tracks in your library` : 'Album details and community variants'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2.5 bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white rounded-xl transition-all cursor-pointer border-none">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar: Album Discovery Hub */}
          <div className="w-64 border-r border-white/5 bg-black/20 flex flex-col">
            <div className="p-4 border-b border-white/5">
              <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                <Sparkles className="w-3 h-3 text-orange-500" />
                Album Variants
              </p>
              <p className="text-[9px] text-zinc-600 font-bold mt-1 uppercase">Other publishers of this release</p>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {variants.map(v => {
                const profile = profiles[v.tracks[0]?.pubkey];
                const isSelected = activeVariantId === v.id;
                return (
                  <button
                    key={v.id}
                    onClick={() => setActiveVariantId(v.id)}
                    className={`w-full p-2.5 rounded-xl flex items-center gap-3 transition-all border-none cursor-pointer text-left ${
                      isSelected ? 'bg-orange-500/10 text-white' : 'bg-transparent text-zinc-500 hover:bg-white/5'
                    }`}
                  >
                    <img 
                      src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${v.tracks[0]?.pubkey.slice(0, 8)}`} 
                      className={`w-7 h-7 rounded-full border ${isSelected ? 'border-orange-500/50' : 'border-white/10'}`} 
                      alt="Avatar"
                    />
                    <div className="min-w-0 flex-1">
                      <p className={`text-[11px] font-bold truncate ${isSelected ? 'text-orange-400' : ''}`}>
                        {profile?.name || 'Anon'}
                      </p>
                      <p className="text-[9px] opacity-60 font-mono truncate">{v.count} Tracks • {v.availableFormats.join('/')}</p>
                    </div>
                  </button>
                );
              })}
              {variants.length === 0 && (
                <div className="p-8 text-center space-y-2 opacity-30">
                  <Disc className="w-8 h-8 mx-auto text-zinc-600" />
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">No variants found</p>
                </div>
              )}
            </div>
          </div>

          {/* Main Content */}
          <div className="flex-1 overflow-y-auto p-8 space-y-8">
            {status === 'success' ? (
              <div className="py-20 flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500 flex items-center justify-center text-emerald-500">
                  <CheckCircle className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-white">Album Successfully Updated!</h3>
                <p className="text-sm text-zinc-500">{ownedTracks.length} tracks have been republished with new tags.</p>
              </div>
            ) : (
              <form onSubmit={handleSave} className="space-y-8">
                {/* Visual Header */}
                <div className="flex items-center gap-8">
                  <div className="w-32 h-32 rounded-3xl overflow-hidden border border-white/10 shadow-2xl shrink-0">
                    {coverUrl ? (
                      <img src={coverUrl} className="w-full h-full object-cover" alt="Cover" referrerPolicy="no-referrer" />
                    ) : (
                      <div className="w-full h-full bg-zinc-900 flex items-center justify-center"><Disc className="w-10 h-10 text-zinc-700" /></div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <h3 className="text-2xl font-display font-black text-white truncate">{albumTitle || 'Untitled Album'}</h3>
                    <p className="text-sm font-bold text-zinc-400">{albumArtist || 'Unknown Artist'}</p>
                    {activeVariantId !== album.id && ownedTracks.length > 0 && (
                      <div className="pt-2">
                        <button 
                          type="button"
                          onClick={() => handleSave()}
                          className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-black uppercase tracking-widest rounded-lg transition-all border-none cursor-pointer flex items-center gap-2"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Apply All Community Album Tags to My Library
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Grid Fields */}
                <div className="grid grid-cols-2 gap-x-8 gap-y-6">
                  <MetadataField label="Album Title" value={albumTitle} onChange={setAlbumTitle} isEditable={isCurrentlyEditable} icon={<Disc />} />
                  <MetadataField label="Artist (Fallback)" value={albumArtist} onChange={setAlbumArtist} isCurrentlyEditable={isCurrentlyEditable} icon={<User />} />
                  <MetadataField label="Album Artist" value={actualAlbumArtist} onChange={setActualAlbumArtist} isCurrentlyEditable={isCurrentlyEditable} icon={<Users />} />
                  <MetadataField label="Genre" value={genre} onChange={setGenre} isEditable={isCurrentlyEditable} icon={<Tag />} />
                  <MetadataField label="Release Year" value={year} onChange={setYear} isEditable={isCurrentlyEditable} icon={<Calendar />} />
                </div>

                {isCurrentlyEditable && (
                  <div className="space-y-4 pt-4">
                    <div className="space-y-1.5">
                      <label className="text-zinc-500 text-[10px] font-black uppercase tracking-widest ml-1">Cover Artwork URL</label>
                      <input 
                        type="url" value={coverUrl} onChange={e => setCoverUrl(e.target.value)}
                        className="w-full bg-white/5 border border-white/5 rounded-2xl px-4 py-3 text-sm text-zinc-100 focus:ring-2 focus:ring-orange-500/50 outline-none transition-all"
                        placeholder="https://..."
                      />
                    </div>
                    <button 
                      type="submit" disabled={status === 'saving' || ownedTracks.length === 0}
                      className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white font-black text-xs uppercase tracking-[0.2em] rounded-2xl shadow-xl shadow-orange-500/20 transition-all border-none cursor-pointer flex items-center justify-center gap-2"
                    >
                      {status === 'saving' ? <Loader className="w-4 h-4 animate-spin" /> : `Save & Republish ${ownedTracks.length} Tracks`}
                    </button>
                  </div>
                )}

                {!isCurrentlyEditable && ownedTracks.length === 0 && (
                  <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-amber-500 text-xs font-bold flex items-center gap-3">
                    <Plus className="w-5 h-5 shrink-0" />
                    You don't own this album yet. Import it to enable editing and metadata management.
                  </div>
                )}

                {/* Advanced Section */}
                <div className="pt-4 border-t border-white/5">
                  <button 
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="flex items-center gap-2 text-[10px] font-black text-zinc-500 uppercase tracking-widest hover:text-zinc-300 transition-colors border-none bg-transparent cursor-pointer"
                  >
                    {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    Advanced Album Information
                  </button>
                  
                  {showAdvanced && (
                    <div className="mt-6 space-y-4 animate-fade-in">
                      <div className="grid grid-cols-2 gap-4">
                        <AdvancedRow label="Track Count" value={activeVariant.tracks.length.toString()} />
                        <AdvancedRow label="Available Formats" value={activeVariant.availableFormats.join(', ')} />
                      </div>
                      <div className="p-4 bg-black/40 rounded-2xl border border-white/5">
                        <p className="text-[8px] font-black text-orange-500/50 uppercase tracking-widest mb-3">Publishers for this version</p>
                        <div className="flex flex-wrap gap-2">
                          {activeVariant.pubkeys.map(pk => (
                            <span key={pk} className="px-2 py-0.5 bg-white/5 rounded text-[9px] font-mono text-zinc-400 border border-white/5">{pk}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MetadataField({ label, value, onChange, isEditable, icon, placeholder }: any) {
  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center gap-2 ml-1">
        <span className="text-zinc-600">{React.cloneElement(icon, { className: 'w-3 h-3' })}</span>
        <label className="text-zinc-500 text-[10px] font-black uppercase tracking-widest">{label}</label>
      </div>
      {isEditable ? (
        <input 
          type="text" value={value || ''} onChange={e => onChange(e.target.value)} placeholder={placeholder}
          className="w-full bg-white/5 border border-white/5 rounded-2xl px-4 py-3 text-sm text-zinc-100 focus:ring-2 focus:ring-orange-500/50 outline-none transition-all font-semibold"
        />
      ) : (
        <div className="w-full bg-white/3 border border-white/5 rounded-2xl px-4 py-3 text-sm text-zinc-300 font-semibold truncate min-h-[44px] flex items-center">
          {value || <span className="opacity-20 italic">Not specified</span>}
        </div>
      )}
    </div>
  );
}

function AdvancedRow({ label, value, mono }: any) {
  if (!value) return null;
  return (
    <div className="p-3 bg-black/40 rounded-xl border border-white/5">
      <p className="text-[8px] font-black text-orange-500/50 uppercase tracking-widest mb-1">{label}</p>
      <p className={`text-[11px] text-zinc-400 truncate ${mono ? 'font-mono' : 'font-bold'}`}>{value}</p>
    </div>
  );
}
