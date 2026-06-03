/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useMemo } from 'react';
import { 
  Users, 
  Sparkle,
  Radio,
  Clock
} from 'lucide-react';
import { Track, NostrProfile, UserStatus } from '../types';
import * as nip19 from 'nostr-tools/nip19';

interface RightSidebarProps {
  tracks: Track[];
  profiles: Record<string, NostrProfile>;
  userStatuses: Record<string, UserStatus>;
  onViewUserLibrary: (pubkey: string) => void;
  onOpenArtist: (artist: string) => void;
  activeUsersPubkeys: string[];
  followersCount?: Record<string, number>;
}

const RightSidebar = memo(function RightSidebar({
  tracks,
  profiles,
  userStatuses,
  onViewUserLibrary,
  onOpenArtist,
  activeUsersPubkeys,
  followersCount = {}
}: RightSidebarProps) {

  // Recently Added Artists logic from original Explore
  const recentArtists = useMemo(() => {
    const artistMap = new Map<string, { name: string; image: string; latest: number; count: number; pubkey?: string }>();
    tracks.forEach(t => {
      if (t.deleted) return;
      const existing = artistMap.get(t.artist);
      if (!existing || t.createdAt > existing.latest) {
        artistMap.set(t.artist, {
          name: t.artist,
          image: t.image || '',
          latest: t.createdAt,
          count: (existing?.count || 0) + 1,
          pubkey: t.pubkey
        });
      } else {
        existing.count++;
      }
    });

    return Array.from(artistMap.values())
      .sort((a, b) => b.latest - a.latest)
      .slice(0, 8); // Top 8 recent artists
  }, [tracks]);

  return (
    <div className="w-80 bg-[#12121A] border-l border-white/5 flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto p-5 space-y-8 custom-scrollbar">
        
        {/* Recent Artists Section */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-white/5 pb-3">
            <h4 className="font-display font-bold text-white text-xs tracking-widest uppercase flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-orange-400" />
              Recent Artists
            </h4>
          </div>
          <div className="space-y-3">
            {recentArtists.map((artist) => (
              <button
                key={artist.name}
                onClick={() => onOpenArtist(artist.name)}
                className="w-full group flex items-center gap-3 p-2 rounded-xl hover:bg-white/5 transition-all text-left cursor-pointer border-none bg-transparent select-none"
              >
                <div className="w-10 h-10 rounded-full border border-white/10 p-0.5 shrink-0 overflow-hidden bg-[#16161E]">
                  <img 
                    src={artist.image || `https://api.dicebear.com/7.x/bottts/svg?seed=${artist.name}`} 
                    className="w-full h-full rounded-full object-cover grayscale group-hover:grayscale-0 transition-all duration-300" 
                    alt={artist.name}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-zinc-300 group-hover:text-orange-400 truncate transition-colors">
                    {artist.name}
                  </p>
                  <p className="text-[9px] text-zinc-500 font-mono font-bold uppercase tracking-tight">
                    {artist.count} {artist.count === 1 ? 'Track' : 'Tracks'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Community Section (Moved from SocialFeed for global visibility) */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-white/5 pb-3">
            <h4 className="font-display font-bold text-white text-xs tracking-widest uppercase flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-orange-400" />
              Community
            </h4>
            <span className="text-[9px] font-black text-orange-500 bg-orange-500/10 px-1.5 py-0.5 rounded border border-orange-500/20">
              {activeUsersPubkeys.length} ONLINE
            </span>
          </div>
          <div className="space-y-2">
            {activeUsersPubkeys.slice(0, 10).map((pubkey) => {
              const profile = profiles[pubkey];
              const status = userStatuses[pubkey];
              const followers = followersCount[pubkey] || 0;
              return (
                <button
                  key={pubkey}
                  onClick={() => onViewUserLibrary(pubkey)}
                  className="w-full text-left p-2 rounded-xl hover:bg-white/5 flex items-center gap-3 transition-all cursor-pointer border-none bg-transparent select-none"
                >
                  <div className="relative shrink-0">
                    <img
                      src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${pubkey.slice(0, 8)}`}
                      alt={profile?.name || 'Anon'}
                      className="w-8 h-8 rounded-full bg-[#20202A] border border-white/5"
                    />
                    {status && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-orange-500 border-2 border-[#12121A] rounded-full shadow-lg"></span>
                    )}
                  </div>
                  <div className="truncate flex-1">
                    <p className="text-[11px] font-bold text-zinc-300 truncate">
                      {profile?.name || 'Anon'}
                    </p>
                    <div className="flex items-center justify-between gap-1 mt-0.5">
                      {status?.content ? (
                        <p className="text-[9px] text-orange-400 font-bold truncate flex items-center gap-1">
                          <Sparkle className="w-2 h-2 fill-current animate-pulse" />
                          {status.content}
                        </p>
                      ) : (
                        <p className="text-[9px] text-zinc-600 font-mono truncate">
                          {pubkey.slice(0, 12)}...
                        </p>
                      )}
                      {followers > 0 && (
                        <span className="text-[8px] font-mono font-bold text-orange-500/80 shrink-0">
                          {followers} {followers === 1 ? 'Follower' : 'Followers'}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Footer / Stats info? */}
      <div className="p-4 border-t border-white/5 bg-[#16161E] text-center">
        <p className="text-[9px] text-zinc-600 font-black uppercase tracking-[0.2em]">
          Total Network Coverage: {tracks.length} Events
        </p>
      </div>
    </div>
  );
});

export default RightSidebar;
