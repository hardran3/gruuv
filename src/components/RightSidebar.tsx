/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import { 
  Users, 
  Sparkle
} from 'lucide-react';
import { Track, NostrProfile, UserStatus } from '../types';

interface RightSidebarProps {
  tracks: Track[];
  profiles: Record<string, NostrProfile>;
  userStatuses: Record<string, UserStatus>;
  onViewUserLibrary: (pubkey: string) => void;
  activeUsersPubkeys: string[];
  followersCount?: Record<string, number>;
}

const RightSidebar = memo(function RightSidebar({
  tracks,
  profiles,
  userStatuses,
  onViewUserLibrary,
  activeUsersPubkeys,
  followersCount = {}
}: RightSidebarProps) {

  return (
    <div className="w-80 bg-[#12121A] border-l border-white/5 flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto p-5 space-y-8 custom-scrollbar">
        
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
