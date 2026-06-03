/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, Wand2, Loader, CheckCircle, Disc, Music } from 'lucide-react';
import { Track } from '../types';
import { nostrClient } from '../utils/nostr';
import { groupTracksIntoAlbums } from '../utils/grouping';

interface EditAlbumModalProps {
  albumName: string;
  albumArtist: string;
  exactTracks?: Track[];
  /** All tracks globally — we'll filter to owned album tracks internally if exactTracks is not provided */
  allTracks: Track[];
  userProfile: { pubkey: string; name: string; privkey?: string };
  onSave: (updatedTracks: Track[]) => void;
  onClose: () => void;
}

export default function EditAlbumModal({
  albumName,
  albumArtist,
  exactTracks,
  allTracks,
  userProfile,
  onSave,
  onClose
}: EditAlbumModalProps) {
  // Album-level fields — no title / track number since those are track-specific
  const isCompilation = albumArtist === 'Various Artists';
  const [album, setAlbum] = useState(albumName);
  const [artist, setArtist] = useState(isCompilation ? '' : albumArtist);
  const [genre, setGenre] = useState('');
  const [year, setYear] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [actualAlbumArtist, setActualAlbumArtist] = useState(isCompilation ? 'Various Artists' : '');

  const [isFetchingMetadata, setIsFetchingMetadata] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'err'>('idle');
  const [errMsg, setErrMsg] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const [artworkCandidates, setArtworkCandidates] = useState<{ url: string; label: string }[]>([]);
  const [showArtworkPicker, setShowArtworkPicker] = useState(false);

  // Tracks owned by user in this album - guaranteed to match the grouping engine logic if exactTracks is provided
  const ownedTracks = exactTracks 
    ? exactTracks.filter(t => t.pubkey === userProfile.pubkey && !t.deleted)
    : groupTracksIntoAlbums(allTracks).find(g => g.name === albumName && g.artist === albumArtist)?.tracks.filter(t => t.pubkey === userProfile.pubkey && !t.deleted) || [];

  // Pre-fill existing metadata from the first owned track
  useEffect(() => {
    if (ownedTracks.length > 0) {
      const first = ownedTracks[0];
      if (first.genre) setGenre(first.genre);
      if (first.year) setYear(first.year);
      if (first.image) setCoverUrl(first.image);
      if (first.albumArtist) setActualAlbumArtist(first.albumArtist);
    }
  }, []);

  const autoFillMetadata = async () => {
    if (!album && !artist) return;
    setIsFetchingMetadata(true);
    try {
      // Include both album + artist in the search term so iTunes filters by both upfront
      const query = encodeURIComponent(`${album} ${artist}`.trim());
      const res = await fetch(
        `https://itunes.apple.com/search?term=${query}&entity=album&limit=10`
      );
      const data = await res.json();

      if (data.results && data.results.length > 0) {
        // Score each candidate by how well it matches our artist + album
        const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
        const targetAlbum = normalize(album);
        const targetArtist = normalize(artist);

        let bestMatch = data.results[0];
        let bestScore = -1;

        for (const result of data.results) {
          const resultAlbum = normalize(result.collectionName || '');
          const resultArtist = normalize(result.artistName || '');
          let score = 0;
          if (resultAlbum === targetAlbum) score += 4;
          else if (resultAlbum.includes(targetAlbum) || targetAlbum.includes(resultAlbum)) score += 2;
          if (resultArtist === targetArtist) score += 3;
          else if (resultArtist.includes(targetArtist) || targetArtist.includes(resultArtist)) score += 1;
          if (score > bestScore) { bestScore = score; bestMatch = result; }
        }

        if (bestScore >= 2) {
          const match = bestMatch;
          if (match.artistName && !artist) setArtist(match.artistName);
          if (match.collectionArtistName && !actualAlbumArtist) setActualAlbumArtist(match.collectionArtistName);
          if (match.collectionName && !album) setAlbum(match.collectionName);
          if (match.primaryGenreName && !genre) setGenre(match.primaryGenreName);
          if (match.releaseDate && !year) setYear(match.releaseDate.substring(0, 4));
          if (match.artworkUrl100 && !coverUrl) {
            setCoverUrl(match.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg'));
          }
        } else {
          console.warn('iTunes: no confident album match found for', album, artist);
        }

        // Always store all unique artwork candidates for the picker
        const seen = new Set<string>();
        const candidates = data.results
          .filter((r: any) => r.artworkUrl100)
          .map((r: any) => ({
            url: r.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg'),
            label: `${r.collectionName} — ${r.artistName}`
          }))
          .filter((c: { url: string; label: string }) => {
            if (seen.has(c.url)) return false;
            seen.add(c.url);
            return true;
          });
        if (candidates.length > 0) setArtworkCandidates(candidates);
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
      const updatedTracks: Track[] = [];

      for (const track of ownedTracks) {
        const updatedData = {
          ...track,
          album,
          artist: actualAlbumArtist ? track.artist : artist,
          albumArtist: actualAlbumArtist || track.albumArtist,
          genre: genre || track.genre,
          year: year || track.year,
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
        updatedTracks.push(newTrack);

        // Add a small delay between tracks to prevent extension race conditions
        if (ownedTracks.indexOf(track) < ownedTracks.length - 1) {
          await nostrClient.sleep(350);
        }
      }

      setSavedCount(updatedTracks.length);
      setStatus('success');
      setTimeout(() => {
        onSave(updatedTracks);
      }, 1500);
    } catch (err: any) {
      console.error('Failed to update album:', err);
      setErrMsg(err?.message || 'Unknown error saving album.');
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
              <h2 className="font-display font-bold text-white text-sm">Edit Album Info</h2>
              <p className="text-[10px] text-zinc-500 font-mono truncate max-w-[280px]">
                Updates {ownedTracks.length} track{ownedTracks.length !== 1 ? 's' : ''} you own in this album
              </p>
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
            <p className="font-bold text-white">Album updated!</p>
            <p className="text-xs text-zinc-500">{savedCount} track{savedCount !== 1 ? 's' : ''} republished with new metadata.</p>
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 space-y-5">

            {/* Artwork preview — click to open picker */}
            <div className="flex items-center gap-4 p-3 bg-white/3 rounded-xl border border-white/5">
              <button
                type="button"
                onClick={() => artworkCandidates.length > 0 && setShowArtworkPicker(true)}
                className={`relative w-16 h-16 rounded-lg flex-shrink-0 overflow-hidden border border-white/10 group/art ${
                  artworkCandidates.length > 0 ? 'cursor-pointer' : 'cursor-default'
                }`}
                title={artworkCandidates.length > 0 ? 'Click to choose artwork' : undefined}
              >
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt="Cover"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full bg-[#20202A] flex items-center justify-center">
                    <Disc className="w-7 h-7 text-zinc-600" />
                  </div>
                )}
                {artworkCandidates.length > 0 && (
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover/art:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="text-[9px] font-bold text-white text-center leading-tight px-1">CHANGE</span>
                  </div>
                )}
              </button>
              <div className="flex-1 truncate min-w-0">
                <p className="text-sm font-bold text-zinc-200 truncate">{album || 'Untitled Album'}</p>
                <p className="text-[11px] text-zinc-500 truncate">{artist || 'Unknown Artist'}</p>
                <div className="flex items-center gap-1.5 mt-1">
                  <Music className="w-3 h-3 text-zinc-600" />
                  <span className="text-[10px] text-zinc-600 font-mono">
                    {ownedTracks.length} owned track{ownedTracks.length !== 1 ? 's' : ''} will be updated
                  </span>
                </div>
                {artworkCandidates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowArtworkPicker(true)}
                    className="mt-1 text-[10px] text-orange-400 hover:text-orange-300 font-semibold cursor-pointer bg-transparent border-none p-0 underline-offset-2 hover:underline"
                  >
                    {artworkCandidates.length} artwork option{artworkCandidates.length !== 1 ? 's' : ''} available
                  </button>
                )}
              </div>
              {isFetchingMetadata && <Loader className="w-4 h-4 text-orange-400 animate-spin flex-shrink-0" />}
            </div>

            {/* Artwork picker overlay */}
            {showArtworkPicker && (
              <div className="bg-[#1A1A24] rounded-xl border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-zinc-300">Choose Artwork</p>
                  <button
                    type="button"
                    onClick={() => setShowArtworkPicker(false)}
                    className="p-1 text-zinc-500 hover:text-white rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {artworkCandidates.map((c, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setCoverUrl(c.url);
                        setShowArtworkPicker(false);
                      }}
                      title={c.label}
                      className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-all cursor-pointer group/pick ${
                        coverUrl === c.url
                          ? 'border-orange-500 shadow-lg shadow-orange-500/30'
                          : 'border-transparent hover:border-white/30'
                      }`}
                    >
                      <img
                        src={c.url}
                        alt={c.label}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      {coverUrl === c.url && (
                        <div className="absolute inset-0 bg-orange-500/20 flex items-center justify-center">
                          <CheckCircle className="w-5 h-5 text-orange-400" />
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Error */}
            {status === 'err' && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs">
                {errMsg}
              </div>
            )}

            {ownedTracks.length === 0 && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400 text-xs">
                You don't own any tracks in this album. Import it first before editing.
              </div>
            )}

            {/* Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Album Title</label>
                <input
                  type="text"
                  value={album}
                  onChange={(e) => setAlbum(e.target.value)}
                  required
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Artist (Track fallback)</label>
                <input
                  type="text"
                  value={actualAlbumArtist ? 'Kept as original track artist' : artist}
                  disabled={!!actualAlbumArtist || status !== 'idle'}
                  onChange={(e) => setArtist(e.target.value)}
                  required={!actualAlbumArtist}
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none disabled:opacity-50"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Album Artist</label>
                <input
                  type="text"
                  value={actualAlbumArtist}
                  onChange={(e) => setActualAlbumArtist(e.target.value)}
                  placeholder="Same as Artist"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none placeholder:text-zinc-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Genre</label>
                <input
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="e.g. Electronic"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Release Year</label>
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="YYYY"
                  maxLength={4}
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-2.5 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-zinc-400 text-xs font-semibold">Cover Artwork URL</label>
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
              onClick={autoFillMetadata}
              disabled={isFetchingMetadata || (!album && !artist)}
              className="w-full py-2.5 bg-orange-500/10 text-orange-400 font-bold text-xs tracking-wide rounded-xl border border-orange-500/30 hover:bg-orange-500/20 transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isFetchingMetadata ? <Loader className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              {isFetchingMetadata ? 'Searching iTunes Database...' : 'Auto-fill from iTunes'}
            </button>

            {/* Save */}
            <button
              type="submit"
              disabled={status === 'saving' || ownedTracks.length === 0}
              className="w-full py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black text-xs tracking-wider uppercase rounded-xl border-none shadow-md shadow-orange-500/20 cursor-pointer hover:opacity-95 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {status === 'saving' ? (
                <><Loader className="w-4 h-4 animate-spin" /> Updating {ownedTracks.length} tracks...</>
              ) : (
                `Save & Republish ${ownedTracks.length} Track${ownedTracks.length !== 1 ? 's' : ''}`
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
