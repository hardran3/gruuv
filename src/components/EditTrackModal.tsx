/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, Wand2, Loader, CheckCircle, Disc } from 'lucide-react';
import { Track } from '../types';
import { nostrClient } from '../utils/nostr';

interface EditTrackModalProps {
  track: Track;
  userProfile: { pubkey: string; name: string; privkey?: string };
  activeBlossomServer: string;
  onSave: (updatedTrack: Track) => void;
  onClose: () => void;
}

export default function EditTrackModal({ track, userProfile, onSave, onClose }: EditTrackModalProps) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [albumArtist, setAlbumArtist] = useState(track.albumArtist || '');
  const [album, setAlbum] = useState(track.album || '');
  const [genre, setGenre] = useState(track.genre || '');
  const [year, setYear] = useState(track.year || '');
  const [trackNumber, setTrackNumber] = useState(track.trackNumber || '');
  const [discNumber, setDiscNumber] = useState(track.discNumber || '');
  const [coverUrl, setCoverUrl] = useState(track.image || '');

  const [isFetchingMetadata, setIsFetchingMetadata] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'err'>('idle');
  const [errMsg, setErrMsg] = useState('');

  // Auto-fetch from iTunes on open if artwork is missing
  useEffect(() => {
    if (!track.image) {
      autoFillMetadata(track.title, track.artist);
    }
  }, []);

  const autoFillMetadata = async (queryTitle?: string, queryArtist?: string) => {
    const searchTitle = queryTitle ?? title;
    const searchArtist = queryArtist ?? artist;
    if (!searchTitle && !searchArtist) return;

    setIsFetchingMetadata(true);
    try {
      const query = encodeURIComponent(`${searchTitle} ${searchArtist}`.trim());
      const res = await fetch(`https://itunes.apple.com/search?term=${query}&entity=song&limit=1`);
      const data = await res.json();

      if (data.results && data.results.length > 0) {
        const match = data.results[0];
        // Only supplement — never overwrite existing data
        if (match.trackName && !title) setTitle(match.trackName);
        if (match.artistName && !artist) setArtist(match.artistName);
        if (match.collectionArtistName && !albumArtist) setAlbumArtist(match.collectionArtistName);
        if (match.collectionName && (!album || album === 'Single')) setAlbum(match.collectionName);
        if (match.primaryGenreName && !genre) setGenre(match.primaryGenreName);
        if (match.trackNumber && !trackNumber) setTrackNumber(match.trackNumber.toString());
        if (match.discNumber) {
          const d = match.discNumber.toString();
          if (d !== '1' && d !== '1/1' && !discNumber) setDiscNumber(d);
        }
        if (match.releaseDate && !year) setYear(match.releaseDate.substring(0, 4));
        if (match.artworkUrl100 && !coverUrl) {
          setCoverUrl(match.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg'));
        }
      }
    } catch (err) {
      console.error('iTunes API fetch error:', err);
    } finally {
      setIsFetchingMetadata(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('saving');
    setErrMsg('');

    try {
      let finalDiscNumber = discNumber.split('/')[0];
      if (discNumber === '1' || discNumber === '1/1') {
        finalDiscNumber = '';
      }

      const updatedData = {
        ...track,
        title,
        artist,
        albumArtist,
        album,
        genre,
        trackNumber,
        discNumber: finalDiscNumber,
        year,
        image: coverUrl || track.image,
      };

      const {
        id: _oldId,
        createdAt: _c,
        pubkey: _p,
        zapsCount: _z,
        likesCount: _l,
        commentsCount: _cc,
        source: _s,
        ...trackData
      } = updatedData;

      const newTrack = await nostrClient.updateTrack(track, trackData, userProfile);
      setStatus('success');
      setTimeout(() => {
        onSave(newTrack);
      }, 1200);
    } catch (err: any) {
      console.error('Failed to update track:', err);
      setErrMsg(err?.message || 'Unknown error saving track.');
      setStatus('err');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-lg bg-[#12121A] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/5">
          <div className="flex items-center gap-3">
            <Disc className="w-5 h-5 text-orange-400" />
            <div>
              <h2 className="font-display font-bold text-white text-sm">Edit Track Info</h2>
              <p className="text-[10px] text-zinc-500 font-mono truncate max-w-[280px]">{track.url}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-500 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {status === 'success' ? (
          <div className="py-16 flex flex-col items-center justify-center space-y-4 text-center text-zinc-300">
            <div className="h-14 w-14 rounded-full bg-orange-500/15 border border-orange-500 flex items-center justify-center text-orange-400 shadow-[0_0_20px_rgba(249,115,22,0.25)]">
              <CheckCircle className="w-7 h-7" />
            </div>
            <p className="font-bold text-white">Track updated!</p>
            <p className="text-xs text-zinc-500">Metadata updated. Old version removed.</p>
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 space-y-5">

            {/* Artwork preview */}
            {coverUrl && (
              <div className="flex items-center gap-4 p-3 bg-white/3 rounded-xl border border-white/5">
                <img
                  src={coverUrl}
                  alt="Cover"
                  className="w-14 h-14 rounded-lg object-cover flex-shrink-0 border border-white/10"
                  referrerPolicy="no-referrer"
                />
                <div className="flex-1 truncate">
                  <p className="text-xs font-semibold text-zinc-300 truncate">{title || 'Untitled'}</p>
                  <p className="text-[10px] text-zinc-500 truncate">{artist || 'Unknown Artist'}</p>
                </div>
                {isFetchingMetadata && <Loader className="w-4 h-4 text-orange-400 animate-spin flex-shrink-0" />}
              </div>
            )}

            {/* Error */}
            {status === 'err' && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs">
                {errMsg}
              </div>
            )}

            {/* Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Artist</label>
                <input
                  type="text"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  required
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Album Artist</label>
                <input
                  type="text"
                  value={albumArtist}
                  onChange={(e) => setAlbumArtist(e.target.value)}
                  placeholder="Same as Artist"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none placeholder:text-zinc-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Album</label>
                <input
                  type="text"
                  value={album}
                  onChange={(e) => setAlbum(e.target.value)}
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Genre</label>
                <input
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Disc #</label>
                <input
                  type="text"
                  value={discNumber}
                  onChange={(e) => setDiscNumber(e.target.value)}
                  placeholder="e.g. 1"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Track #</label>
                <input
                  type="text"
                  value={trackNumber}
                  onChange={(e) => setTrackNumber(e.target.value)}
                  placeholder="e.g. 01"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none font-mono"
                />
              </div>
            </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Year</label>
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="YYYY"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-zinc-400 text-xs font-semibold">Cover Artwork URL (Optional)</label>
              <input
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://..."
                className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
              />
            </div>

            {/* Auto-fill button */}
            <button
              type="button"
              onClick={() => autoFillMetadata()}
              disabled={isFetchingMetadata || (!title && !artist)}
              className="w-full py-2.5 bg-orange-500/10 text-orange-400 font-bold text-xs tracking-wide rounded-xl border border-orange-500/30 hover:bg-orange-500/20 transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isFetchingMetadata ? <Loader className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              {isFetchingMetadata ? 'Searching iTunes Database...' : 'Auto-fill missing info via iTunes API'}
            </button>

            {/* Save */}
            <button
              type="submit"
              disabled={status === 'saving'}
              className="w-full py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black text-xs tracking-wider uppercase rounded-xl border-none shadow-md shadow-orange-500/20 cursor-pointer hover:opacity-95 flex items-center justify-center gap-2 disabled:opacity-70"
            >
              {status === 'saving' ? (
                <><Loader className="w-4 h-4 animate-spin" /> Saving...</>
              ) : (
                'Save Changes'
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
