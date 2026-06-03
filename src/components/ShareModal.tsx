/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, Copy, Share2, Radio, Globe, Link, CheckCircle } from 'lucide-react';
import { Track } from '../types';
import * as nip19 from 'nostr-tools/nip19';

interface ShareModalProps {
  track: Track;
  onClose: () => void;
  onBroadcast?: (track: Track) => Promise<void>;
  isBroadcasting?: boolean;
  userPubkey?: string;
}

export default function ShareModal({ track, onClose, onBroadcast, isBroadcasting, userPubkey }: ShareModalProps) {
  const [copied, setCopied] = React.useState<string | null>(null);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  let naddr = '';
  try {
    naddr = nip19.naddrEncode({
      identifier: track.dTag || track.id,
      pubkey: track.pubkey,
      kind: track.eventKind || 36787,
      relays: []
    });
  } catch (_) {}

  const shareUrl = `${window.location.origin}/?naddr=${naddr}`;


  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={onClose}>
      <div 
        className="w-full max-w-md bg-[#16161E] border border-white/10 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-6 border-b border-white/5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-orange-500/10 flex items-center justify-center text-orange-500">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-black text-white text-lg tracking-tight uppercase">Share Track</h3>
              <p className="text-[10px] text-zinc-500 font-mono uppercase tracking-widest truncate max-w-[200px]">
                {track.title}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-zinc-500 hover:text-white rounded-xl transition-colors cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Share Link */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest ml-1">App Share Link</label>
            <div className="flex gap-2">
              <div className="flex-1 bg-black/40 border border-white/5 rounded-xl px-3 py-2.5 flex items-center gap-2 overflow-hidden">
                <Link className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                <span className="text-xs text-zinc-300 font-mono truncate">{shareUrl}</span>
              </div>
              <button 
                onClick={() => copyToClipboard(shareUrl, 'link')}
                className={`px-4 rounded-xl font-bold text-[10px] uppercase tracking-widest transition-all cursor-pointer border-none shrink-0 ${
                  copied === 'link' ? 'bg-emerald-500 text-white' : 'bg-orange-500 text-white hover:bg-orange-600'
                }`}
              >
                {copied === 'link' ? <CheckCircle className="w-4 h-4" /> : 'Copy'}
              </button>
            </div>
          </div>

          {/* Nostr Address */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest ml-1">Nostr Address (naddr)</label>
            <div className="flex gap-2">
              <div className="flex-1 bg-black/40 border border-white/5 rounded-xl px-3 py-2.5 flex items-center gap-2 overflow-hidden">
                <Globe className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                <span className="text-xs text-zinc-300 font-mono truncate">{naddr}</span>
              </div>
              <button 
                onClick={() => copyToClipboard(naddr, 'naddr')}
                className={`px-4 rounded-xl font-bold text-[10px] uppercase tracking-widest transition-all cursor-pointer border-none shrink-0 ${
                  copied === 'naddr' ? 'bg-emerald-500 text-white' : 'bg-orange-500 text-white hover:bg-orange-600'
                }`}
              >
                {copied === 'naddr' ? <CheckCircle className="w-4 h-4" /> : 'Copy'}
              </button>
            </div>
          </div>

          {/* Media URL */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest ml-1">Media URL (Blossom)</label>
            <div className="flex gap-2">
              <div className="flex-1 bg-black/40 border border-white/5 rounded-xl px-3 py-2.5 flex items-center gap-2 overflow-hidden">
                <Copy className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                <span className="text-xs text-zinc-300 font-mono truncate">{track.url}</span>
              </div>
              <button 
                onClick={() => copyToClipboard(track.url, 'media')}
                className={`px-4 rounded-xl font-bold text-[10px] uppercase tracking-widest transition-all cursor-pointer border-none shrink-0 ${
                  copied === 'media' ? 'bg-emerald-500 text-white' : 'bg-orange-500 text-white hover:bg-orange-600'
                }`}
              >
                {copied === 'media' ? <CheckCircle className="w-4 h-4" /> : 'Copy'}
              </button>
            </div>
          </div>

          {/* Broadcast Option */}
          {onBroadcast && userPubkey && track.pubkey === userPubkey && (
            <div className="pt-4 border-t border-white/5">
              <button
                onClick={() => onBroadcast(track)}
                disabled={isBroadcasting}
                className="w-full py-3 bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-500 border border-emerald-500/20 rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isBroadcasting ? (
                  <span className="flex items-center gap-2">
                    <Radio className="w-4 h-4 animate-pulse" />
                    Broadcasting...
                  </span>
                ) : (
                  <>
                    <Radio className="w-4 h-4" />
                    Broadcast to Network
                  </>
                )}
              </button>
              <p className="text-[9px] text-zinc-500 text-center mt-2 font-medium uppercase tracking-tighter">
                Re-announce this track metadata to all your connected relays.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
