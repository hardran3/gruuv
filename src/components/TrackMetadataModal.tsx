/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, Tag, Link2, Calendar, Music, Disc, Hash, User, 
  Image as ImageIcon, Wand2, Loader, CheckCircle, 
  ChevronDown, ChevronUp, History, Sparkles, Plus, Share2
} from 'lucide-react';
import { Track, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';
import { findTrackMetadataVariants } from '../utils/grouping';

interface TrackMetadataModalProps {
  track: Track;
  isEditable: boolean;
  userProfile: { pubkey: string; name: string; privkey?: string } | null;
  allTracks: Track[];
  profiles: Record<string, NostrProfile>;
  onSave: (updatedTrack: Track) => void;
  onClose: () => void;
}

export default function TrackMetadataModal({ 
  track, 
  isEditable: initialIsEditable, 
  userProfile, 
  allTracks, 
  profiles,
  onSave, 
  onClose 
}: TrackMetadataModalProps) {
  // Local state for fields
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [albumArtist, setAlbumArtist] = useState(track.albumArtist || '');
  const [album, setAlbum] = useState(track.album || '');
  const [genre, setGenre] = useState(track.genre || '');
  const [year, setYear] = useState(track.year || '');
  const [trackNumber, setTrackNumber] = useState(track.trackNumber || '');
  const [discNumber, setDiscNumber] = useState(track.discNumber || '');
  const [coverUrl, setCoverUrl] = useState(track.image || '');

  // UI state
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'err'>('idle');
  const [isFetchingMetadata, setIsFetchingMetadata] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [activeVariantId, setActiveVariantId] = useState<string>(track.id);

  // Discovery: Find all community versions of this file
  const variants = useMemo(() => findTrackMetadataVariants(track, allTracks), [track, allTracks]);
  const activeVariant = useMemo(() => variants.find(v => v.id === activeVariantId) || track, [variants, activeVariantId, track]);

  const isUserVersion = track.pubkey === userProfile?.pubkey;
  const isViewingCommunityVariant = activeVariant.pubkey !== userProfile?.pubkey;

  // Final editability depends on ownership AND what variant we are looking at
  const isCurrentlyEditable = initialIsEditable && activeVariantId === track.id;

  // When active variant changes, update fields (if in view mode or if specifically "applied")
  useEffect(() => {
    if (!isCurrentlyEditable) {
      setTitle(activeVariant.title);
      setArtist(activeVariant.artist);
      setAlbumArtist(activeVariant.albumArtist || '');
      setAlbum(activeVariant.album || '');
      setGenre(activeVariant.genre || '');
      setYear(activeVariant.year || '');
      setTrackNumber(activeVariant.trackNumber || '');
      setDiscNumber(activeVariant.discNumber || '');
      setCoverUrl(activeVariant.image || '');
    }
  }, [activeVariant, isCurrentlyEditable]);

  const autoFillMetadata = async () => {
    if (!title && !artist) return;
    setIsFetchingMetadata(true);
    try {
      const query = encodeURIComponent(`${title} ${artist}`.trim());
      const res = await fetch(`https://itunes.apple.com/search?term=${query}&entity=song&limit=1`);
      const data = await res.json();
      if (data.results?.[0]) {
        const match = data.results[0];
        if (match.trackName) setTitle(match.trackName);
        if (match.artistName) setArtist(match.artistName);
        if (match.collectionName) setAlbum(match.collectionName);
        if (match.primaryGenreName) setGenre(match.primaryGenreName);
        if (match.trackNumber) setTrackNumber(match.trackNumber.toString());
        if (match.releaseDate) setYear(match.releaseDate.substring(0, 4));
        if (match.artworkUrl100) setCoverUrl(match.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg'));
      }
    } catch (err) { console.error('iTunes error:', err); }
    finally { setIsFetchingMetadata(false); }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!userProfile) return;
    setStatus('saving');
    try {
      const updatedData = {
        ...track,
        title, artist, albumArtist, album, genre, year, trackNumber,
        discNumber: (discNumber === '1' || discNumber === '1/1') ? '' : discNumber.split('/')[0],
        image: coverUrl || track.image,
      };
      // Strip system fields
      const { id, createdAt, pubkey, zapsCount, likesCount, commentsCount, source, lastPublishReport, ...cleanData } = updatedData;
      const newTrack = await nostrClient.updateTrack(track, cleanData, userProfile);
      setStatus('success');
      setTimeout(() => onSave(newTrack), 1000);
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
              <History className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-display font-black text-white tracking-tight">Track Information</h2>
              <p className="text-xs text-zinc-500 font-medium">
                {isCurrentlyEditable ? 'Customize your library metadata' : 'Track details and community variants'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2.5 bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white rounded-xl transition-all cursor-pointer border-none">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar: Discovery Hub */}
          <div className="w-64 border-r border-white/5 bg-black/20 flex flex-col">
            <div className="p-4 border-b border-white/5">
              <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                <Sparkles className="w-3 h-3 text-orange-500" />
                Discovery Hub
              </p>
              <p className="text-[9px] text-zinc-600 font-bold mt-1 uppercase">Other publishers of this song</p>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {variants.map(v => {
                const profile = profiles[v.pubkey];
                const isSelected = activeVariantId === v.id;
                const isMine = v.pubkey === userProfile?.pubkey;
                return (
                  <button
                    key={v.id}
                    onClick={() => setActiveVariantId(v.id)}
                    className={`w-full p-2.5 rounded-xl flex items-center gap-3 transition-all border-none cursor-pointer text-left ${
                      isSelected ? 'bg-orange-500/10 text-white' : 'bg-transparent text-zinc-500 hover:bg-white/5'
                    }`}
                  >
                    <img 
                      src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${v.pubkey.slice(0, 8)}`} 
                      className={`w-7 h-7 rounded-full border ${isSelected ? 'border-orange-500/50' : 'border-white/10'}`} 
                      alt="Avatar"
                    />
                    <div className="min-w-0 flex-1">
                      <p className={`text-[11px] font-bold truncate ${isSelected ? 'text-orange-400' : ''}`}>
                        {profile?.name || 'Anon'} {isMine && '(You)'}
                      </p>
                      <p className="text-[9px] opacity-60 font-mono truncate">{v.format?.toUpperCase()} • {v.bitrate}</p>
                    </div>
                  </button>
                );
              })}
              {variants.length === 0 && (
                <div className="p-8 text-center space-y-2 opacity-30">
                  <Sparkles className="w-8 h-8 mx-auto text-zinc-600" />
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
                <h3 className="text-xl font-bold text-white">Metadata Updated!</h3>
                <p className="text-sm text-zinc-500">Your changes have been published to the network.</p>
              </div>
            ) : (
              <form onSubmit={handleSave} className="space-y-8">
                {/* Visual Header */}
                <div className="flex items-center gap-8">
                  <div className="w-32 h-32 rounded-3xl overflow-hidden border border-white/10 shadow-2xl shrink-0 group relative">
                    {coverUrl ? (
                      <img src={coverUrl} className="w-full h-full object-cover" alt="Cover" referrerPolicy="no-referrer" />
                    ) : (
                      <div className="w-full h-full bg-zinc-900 flex items-center justify-center"><Disc className="w-10 h-10 text-zinc-700" /></div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <h3 className="text-2xl font-display font-black text-white truncate">{title || 'Untitled'}</h3>
                    <div className="flex items-center gap-3">
                      <p className="text-sm font-bold text-zinc-400">{artist || 'Unknown Artist'}</p>
                      <span className="text-zinc-700">•</span>
                      <p className="text-sm font-medium text-zinc-500 italic truncate">{album || 'Unknown Album'}</p>
                    </div>
                    {isViewingCommunityVariant && isUserVersion && (
                      <div className="pt-2">
                        <button 
                          type="button"
                          onClick={() => handleSave()}
                          className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-black uppercase tracking-widest rounded-lg transition-all border-none cursor-pointer flex items-center gap-2"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Apply Community Tags to My Library
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Grid Fields */}
                <div className="grid grid-cols-2 gap-x-8 gap-y-6">
                  <MetadataField label="Title" value={title} onChange={setTitle} isEditable={isCurrentlyEditable} icon={<Music />} />
                  <MetadataField label="Artist" value={artist} onChange={setArtist} isEditable={isCurrentlyEditable} icon={<User />} />
                  <MetadataField label="Album" value={album} onChange={setAlbum} isEditable={isCurrentlyEditable} icon={<Disc />} />
                  <MetadataField label="Album Artist" value={albumArtist} onChange={setAlbumArtist} isEditable={isCurrentlyEditable} icon={<User />} />
                  <MetadataField label="Genre" value={genre} onChange={setGenre} isEditable={isCurrentlyEditable} icon={<Tag />} />
                  <MetadataField label="Release Year" value={year} onChange={setYear} isEditable={isCurrentlyEditable} icon={<Calendar />} />
                  <MetadataField label="Track #" value={trackNumber} onChange={setTrackNumber} isEditable={isCurrentlyEditable} icon={<Hash />} placeholder="e.g. 01" />
                  <MetadataField label="Disc #" value={discNumber} onChange={setDiscNumber} isEditable={isCurrentlyEditable} icon={<Hash />} placeholder="e.g. 1" />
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
                      type="button" onClick={autoFillMetadata} disabled={isFetchingMetadata}
                      className="w-full py-3 bg-white/5 hover:bg-white/10 text-zinc-300 font-bold text-xs rounded-2xl transition-all border-none cursor-pointer flex items-center justify-center gap-2"
                    >
                      {isFetchingMetadata ? <Loader className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                      {isFetchingMetadata ? 'Searching iTunes...' : 'Auto-fill Tags via iTunes API'}
                    </button>
                    <button 
                      type="submit" disabled={status === 'saving'}
                      className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white font-black text-xs uppercase tracking-[0.2em] rounded-2xl shadow-xl shadow-orange-500/20 transition-all border-none cursor-pointer flex items-center justify-center gap-2"
                    >
                      {status === 'saving' ? <Loader className="w-4 h-4 animate-spin" /> : 'Save & Publish Changes'}
                    </button>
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
                    Advanced Technical Information
                  </button>
                  
                  {showAdvanced && (
                    <div className="mt-6 space-y-4 animate-fade-in">
                      <AdvancedRow label="File SHA256" value={activeVariant.sha256} mono />
                      <AdvancedRow label="Primary Source" value={activeVariant.url} isLink />
                      {activeVariant.fallbackUrls && activeVariant.fallbackUrls.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[9px] font-black text-zinc-600 uppercase tracking-widest ml-1">Fallback Sources</p>
                          {activeVariant.fallbackUrls.map((url, i) => <AdvancedRow key={i} label={`Mirror #${i+1}`} value={url} isLink />)}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-4">
                        <AdvancedRow label="Audio Format" value={activeVariant.format?.toUpperCase()} />
                        <AdvancedRow label="Bitrate" value={activeVariant.bitrate} />
                      </div>
                      <AdvancedRow label="Nostr Event ID" value={activeVariant.id} mono />
                      <AdvancedRow label="Publisher Pubkey" value={activeVariant.pubkey} mono />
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

function AdvancedRow({ label, value, isLink, mono }: any) {
  if (!value) return null;
  return (
    <div className="p-3 bg-black/40 rounded-xl border border-white/5">
      <p className="text-[8px] font-black text-orange-500/50 uppercase tracking-widest mb-1">{label}</p>
      {isLink ? (
        <a href={value} target="_blank" rel="noopener noreferrer" className="text-[11px] text-sky-400 hover:text-sky-300 truncate block hover:underline font-mono">
          {value}
        </a>
      ) : (
        <p className={`text-[11px] text-zinc-400 truncate ${mono ? 'font-mono' : 'font-bold'}`}>{value}</p>
      )}
    </div>
  );
}
