/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, Tag, Link2, Calendar, Music, Disc, Hash, User, Hash as HashIcon, Image as ImageIcon } from 'lucide-react';
import { Track } from '../types';

interface ViewMetadataModalProps {
  track: Track;
  onClose: () => void;
}

export default function ViewMetadataModal({ track, onClose }: ViewMetadataModalProps) {
  const metadataRows = [
    { label: 'Title', value: track.title, icon: <Music className="w-4 h-4" /> },
    { label: 'Artist', value: track.artist, icon: <User className="w-4 h-4" /> },
    { label: 'Album', value: track.album, icon: <Disc className="w-4 h-4" /> },
    { label: 'Album Artist', value: track.albumArtist, icon: <User className="w-4 h-4" /> },
    { label: 'Year', value: track.year, icon: <Calendar className="w-4 h-4" /> },
    { label: 'Genre', value: track.genre, icon: <Tag className="w-4 h-4" /> },
    { label: 'Track Number', value: track.trackNumber, icon: <HashIcon className="w-4 h-4" /> },
    { label: 'Disc Number', value: track.discNumber, icon: <HashIcon className="w-4 h-4" /> },
    { label: 'Format', value: track.format?.toUpperCase() || 'Unknown', icon: <Disc className="w-4 h-4" /> },
    { label: 'Bitrate', value: track.bitrate, icon: <Music className="w-4 h-4" /> },
    { label: 'URL', value: track.url, icon: <Link2 className="w-4 h-4" />, isLink: true },
    { label: 'Image URL', value: track.image, icon: <ImageIcon className="w-4 h-4" />, isLink: true },
    { label: 'Publisher Pubkey', value: track.pubkey, icon: <User className="w-4 h-4" />, mono: true },
    { label: 'Event ID', value: track.id, icon: <Hash className="w-4 h-4" />, mono: true }
  ];

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl animate-fade-in font-sans text-left"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-full max-w-lg bg-[#16161E] rounded-3xl border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/5 bg-[#12121A]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-orange-500/10 flex items-center justify-center text-orange-500">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white tracking-tight">Track Metadata</h2>
              <p className="text-xs text-zinc-500 font-medium">Read-only view of NIP-36787 tags</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white rounded-xl transition-all cursor-pointer border-none"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="space-y-3">
            {metadataRows.map((row, idx) => {
              if (!row.value) return null; // Skip empty fields

              return (
                <div key={idx} className="flex items-start gap-4 p-3 bg-white/5 rounded-2xl border border-white/5">
                  <div className="mt-0.5 text-zinc-500">
                    {row.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-black text-orange-500/80 uppercase tracking-widest mb-1">
                      {row.label}
                    </p>
                    {row.isLink ? (
                      <a 
                        href={row.value} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-xs text-sky-400 hover:text-sky-300 truncate block hover:underline"
                      >
                        {row.value}
                      </a>
                    ) : (
                      <p className={`text-sm text-zinc-200 ${row.mono ? 'font-mono text-xs break-all' : 'font-semibold'}`}>
                        {row.value}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
