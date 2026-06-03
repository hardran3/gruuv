/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { X, Loader, CheckCircle, Layers, Image as ImageIcon, Upload } from 'lucide-react';
import { Playlist, Track } from '../types';
import { nostrClient } from '../utils/nostr';

interface EditPlaylistModalProps {
  playlist: Playlist;
  allTracks: Track[];
  userProfile: { pubkey: string; name: string; privkey?: string };
  onSave: (updatedPlaylist: Playlist) => void;
  onClose: () => void;
}

export default function EditPlaylistModal({ playlist, allTracks, userProfile, onSave, onClose }: EditPlaylistModalProps) {
  const [title, setTitle] = useState(playlist.title);
  const [description, setDescription] = useState(playlist.description || '');
  const [imageUrl, setImageUrl] = useState(playlist.image || '');
  const [alt, setAlt] = useState(playlist.alt || '');

  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'err'>('idle');
  const [errMsg, setErrMsg] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setErrMsg('');
    try {
      // Calculate SHA256 for Blossom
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('saving');
    setErrMsg('');

    try {
      const updatedPlaylist: Playlist = {
        ...playlist,
        title,
        description,
        image: imageUrl || undefined,
        alt: alt || undefined,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-lg bg-[#12121A] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/5">
          <div className="flex items-center gap-3">
            <Layers className="w-5 h-5 text-orange-400" />
            <div>
              <h2 className="font-display font-bold text-white text-sm">Edit Playlist Metadata</h2>
              <p className="text-[10px] text-zinc-500 font-mono">Kind 34139 Music Playlist</p>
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
            <p className="font-bold text-white">Playlist updated!</p>
            <p className="text-xs text-zinc-500">Changes published to the Nostr network.</p>
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 space-y-5">

            {/* Artwork preview & Upload */}
            <div className="flex items-center gap-6">
              <div className="relative group w-24 h-24 bg-[#20202A] rounded-xl border border-white/10 flex items-center justify-center overflow-hidden shrink-0 shadow-lg">
                {imageUrl ? (
                  <img src={imageUrl} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon className="w-8 h-8 text-zinc-700" />
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <Upload className="w-5 h-5 text-white" />
                </button>
                {isUploading && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                    <Loader className="w-5 h-5 text-orange-400 animate-spin" />
                  </div>
                )}
              </div>
              <div className="flex-1 space-y-2">
                <label className="text-zinc-400 text-xs font-semibold">Playlist Artwork</label>
                <p className="text-[10px] text-zinc-500 leading-relaxed">
                  Upload a custom image to Blossom or provide a direct URL. Recommended size: 600x600px.
                </p>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/*"
                  className="hidden"
                />
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://artwork-url.com/image.jpg"
                  className="w-full bg-[#20202A] text-[11px] text-zinc-300 p-2 rounded-lg border-none focus:ring-1 focus:ring-orange-500/50 outline-none"
                />
              </div>
            </div>

            {/* Error */}
            {(status === 'err' || errMsg) && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs">
                {errMsg}
              </div>
            )}

            {/* Fields */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  placeholder="My Awesome Playlist"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none shadow-inner"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="What's the vibe of this collection?"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none resize-none shadow-inner"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-zinc-400 text-xs font-semibold">Artwork Alt Text (Accessibility)</label>
                <input
                  type="text"
                  value={alt}
                  onChange={(e) => setAlt(e.target.value)}
                  placeholder="e.g. Minimalist album cover with neon lights"
                  className="w-full bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 focus:outline-none shadow-inner"
                />
              </div>
            </div>

            {/* Save */}
            <button
              type="submit"
              disabled={status === 'saving' || isUploading}
              className="w-full py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black text-xs tracking-wider uppercase rounded-xl border-none shadow-lg shadow-orange-500/20 cursor-pointer hover:scale-[1.01] transition-transform disabled:opacity-70 disabled:hover:scale-100"
            >
              {status === 'saving' ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader className="w-4 h-4 animate-spin" />
                  Publishing to Relays...
                </span>
              ) : (
                'Save Playlist'
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
