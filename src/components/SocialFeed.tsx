/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo, useMemo, useState } from 'react';
import { 
  Sparkle,
  Radio,
  Play,
  Volume2,
  Users,
  CheckCircle2,
  ListFilter,
  Library,
  Pin,
  UploadCloud,
  RefreshCw
} from 'lucide-react';
import { Track, NostrProfile, UserStatus } from '../types';
import AlbumArt from './AlbumArt';
import { groupTracksIntoAlbums, AlbumGroup, normalizeFormat } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface SocialFeedProps {
  isActive: boolean;
  tracks: Track[];
  userStatuses: Record<string, UserStatus>;
  statusHistory: UserStatus[];
  onTrackSelect: (track: Track) => void;
  profiles: Record<string, NostrProfile>;
  onViewUserLibrary: (pubkey: string) => void;
  onOpenAlbum?: (name: string, artist: string, year?: string | null) => void;
  onOpenArtist?: (artistName: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (name: string, artist: string, exactTracks?: Track[]) => void;
  onBroadcastAlbum?: (name: string, artist: string) => Promise<void>;

  onConvertFlacAlbum?: (album: AlbumGroup) => void;
  onPinAlbum?: (title: string, artist: string) => void;
  onPinPlaylist?: (dTag: string) => void;
  onViewMetadata?: (track: Track) => void;
  musicalProfile?: any;
  activeUsersPubkeys?: string[];
  followersCount?: Record<string, number>;
  onToggleFollow?: (pubkey: string) => void;
  communityPubkeys?: string[];
  userPubkey?: string;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
  activeStations?: import('../types').LiveRoom[];
  onJoinRoom?: (room: import('../types').LiveRoom) => void;
}

const SocialFeed = memo(function SocialFeed({
  isActive,
  tracks,
  userStatuses,
  statusHistory,
  profiles,
  onViewUserLibrary,
  onTrackSelect,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  onAddToQueue,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  onBroadcastAlbum,
  onConvertFlacAlbum,
  onPinAlbum,
  onViewMetadata,
  musicalProfile,
  activeUsersPubkeys = [],
  followersCount = {},
  onToggleFollow,
  communityPubkeys = [],
  userPubkey,
  libraryPresence,
  communityPresence,
  activeStations = [],
  onJoinRoom
}: SocialFeedProps) {
  const trackCounts = useMemo(() => {
    if (tracks.length === 0) return {};

    const counts: Record<string, number> = {};
    tracks.forEach(t => {
      if (t.deleted) return;
      
      const pubkeys = new Set([t.pubkey, ...(t.seenPubkeys || [])]);
      pubkeys.forEach(pk => {
        if (pk) {
          counts[pk] = (counts[pk] || 0) + 1;
        }
      });
    });
    return counts;
  }, [tracks]);

  const [memberSortMode, setMemberSortMode] = useState<'library' | 'followers'>('library');

  const filteredMemberPubkeys = useMemo(() => {
    return activeUsersPubkeys.filter(pk => (trackCounts[pk] || 0) >= 2);
  }, [activeUsersPubkeys, trackCounts]);

  const sortedMemberPubkeys = useMemo(() => {
    return [...filteredMemberPubkeys].sort((a, b) => {
      const isLiveA = !!userStatuses[a];
      const isLiveB = !!userStatuses[b];
      
      // Always put live users at the top
      if (isLiveA && !isLiveB) return -1;
      if (!isLiveA && isLiveB) return 1;
      
      // Secondary sort based on selected mode
      if (memberSortMode === 'followers') {
        const followersA = followersCount[a] || 0;
        const followersB = followersCount[b] || 0;
        if (followersA !== followersB) return followersB - followersA;
      }
      
      // Default / fallback to library size (song count)
      const songsA = trackCounts[a] || 0;
      const songsB = trackCounts[b] || 0;
      if (songsA !== songsB) return songsB - songsA;

      // Tertiary: alphabetize by name if available
      const nameA = profiles[a]?.name || '';
      const nameB = profiles[b]?.name || '';
      return nameA.localeCompare(nameB);
    });
  }, [filteredMemberPubkeys, userStatuses, followersCount, trackCounts, memberSortMode, profiles]);

  const activityFeed = useMemo(() => {
    return statusHistory
      .map(status => {
        const potentialLinks = status.links || (status.link ? [status.link] : []);
        const foundTrack = tracks.find(t => {
          return potentialLinks.some(link => {
            if (link === t.url || link === t.id) return true;
            if (link.startsWith('36787:')) {
              const parts = link.split(':');
              return t.dTag === parts[2] && t.pubkey === parts[1];
            }
            return false;
          });
        });
        
        const currentActive = userStatuses[status.pubkey];
        const isActive = currentActive && 
                         currentActive.content === status.content && 
                         Math.abs(currentActive.createdAt - status.createdAt) < 60;

        return { 
          status, 
          track: foundTrack, 
          isActive
        };
      })
      .filter(item => item.track);
  }, [statusHistory, tracks, userStatuses]);

  return (
    <div className="flex flex-col lg:flex-row gap-12 max-w-7xl mx-auto pb-12 text-left font-sans animate-fade-in">
      
      {/* Left Column: Activity & Leaderboards */}
      <div className="flex-1 space-y-12">
        {/* Live Stations Section */}
        {activeStations.length > 0 && (
          <section className="space-y-6">
            <div className="flex items-center gap-2 px-1">
              <div className="p-2 bg-orange-500/10 rounded-lg">
                <Radio className="w-5 h-5 text-orange-500" />
              </div>
              <div>
                <h3 className="font-display font-black text-xl text-white tracking-tight uppercase">Live Stations</h3>
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Join a live DJ session</p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeStations.map((station) => {
                const profile = profiles[station.host];
                const currentTrack = station.queue.find(t => (t.sha256 || t.id) === station.currentTrackId);
                
                return (
                  <div 
                    key={station.host}
                    className="group relative p-4 bg-[#16161E] hover:bg-[#1C1C26] rounded-2xl border border-white/5 hover:border-orange-500/20 transition-all flex items-center gap-4 select-none cursor-pointer shadow-lg"
                    onClick={() => onJoinRoom?.(station)}
                  >
                    <div className="relative shrink-0">
                      <AlbumArt 
                        src={currentTrack?.image || profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${station.host.slice(0, 8)}`}
                        className="w-12 h-12 rounded-xl object-cover border border-white/5 shadow-md"
                        alt={station.title}
                      />
                      <div className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4">
                        <span className="relative inline-flex rounded-full h-4 w-4 bg-orange-500 border-2 border-[#16161E] items-center justify-center">
                          <Radio className="w-2 h-2 text-white" />
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <img 
                          src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${station.host.slice(0, 8)}`}
                          className="w-4 h-4 rounded-full border border-white/10"
                          alt={profile?.name || 'Anon'}
                        />
                        <p className="text-[10px] font-black text-zinc-400 truncate group-hover:text-white transition-colors">
                          {profile?.name || 'Anon'}
                        </p>
                        <span className="text-[9px] text-orange-500 font-black ml-auto shrink-0 uppercase tracking-tighter flex items-center gap-1">
                          <Sparkle className="w-2.5 h-2.5 fill-current" />
                          LIVE
                        </span>
                      </div>
                      
                      <div className="flex flex-col">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h4 className="text-sm font-bold text-white truncate leading-tight">
                            {station.title}
                          </h4>
                        </div>
                        <p className="text-[11px] text-zinc-500 font-medium truncate mt-0.5">
                          {station.status === 'PLAYING' ? `Playing: ${currentTrack?.title || 'Station'}` : 'Station On Air'}
                        </p>
                      </div>
                    </div>

                    <button className="p-2.5 bg-white/5 group-hover:bg-orange-500 text-zinc-500 group-hover:text-white rounded-xl transition-all shadow-inner">
                      <Play className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Community Activity Live Feed */}
        {activityFeed.length > 0 && (
          <section className="space-y-6">
            <div className="flex items-center gap-2 px-1">
              <div className="p-2 bg-orange-500/10 rounded-lg">
                <Radio className="w-5 h-5 text-orange-500" />
              </div>
              <div>
                <h3 className="font-display font-black text-xl text-white tracking-tight">Community Activity</h3>
                <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Live and recent listening across the network</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activityFeed.map(({ status, track, isActive }) => {
                const profile = profiles[status.pubkey];
                const timeAgo = Math.floor((Date.now() / 1000) - status.createdAt);
                
                return (
                  <div
                    key={`${status.pubkey}-${status.createdAt}`}
                    className={`group relative p-4 bg-[#16161E] hover:bg-[#1C1C26] rounded-2xl border border-white/5 hover:border-orange-500/20 transition-all flex items-center gap-4 select-none cursor-pointer shadow-lg`}
                    onClick={() => track && onTrackSelect(track)}
                  >
                    <div className="relative shrink-0">
                      <AlbumArt
                        src={track?.image}
                        alt={track?.title}
                        className="w-12 h-12 rounded-xl object-cover border border-white/5 shadow-md"
                      />
                      {isActive && (
                        <div className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4">
                          <span className="relative inline-flex rounded-full h-4 w-4 bg-orange-500 border-2 border-[#16161E] items-center justify-center">
                            <Volume2 className="w-2 h-2 text-white" />
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <img 
                          src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${status.pubkey.slice(0, 8)}`}
                          className="w-4 h-4 rounded-full border border-white/10"
                          alt={profile?.name || 'Anon'}
                        />
                        <p className="text-[10px] font-black text-zinc-400 truncate group-hover:text-white transition-colors">
                          {profile?.name || 'Anon'}
                        </p>
                        <span className="text-[9px] text-zinc-600 font-bold ml-auto shrink-0 uppercase tracking-tighter">
                          {isActive ? (
                            <span className="text-orange-500 flex items-center gap-1">
                              <Sparkle className="w-2.5 h-2.5 fill-current" />
                              Live
                            </span>
                          ) : (
                            timeAgo < 60 ? 'now' : `${Math.floor(timeAgo / 60)}m ago`
                          )}
                        </span>
                      </div>
                      
                      <div className="flex flex-col">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h4 className="text-sm font-bold text-white truncate leading-tight">
                            {track?.title}
                          </h4>
                          {libraryPresence && track && (libraryPresence.has(track.sha256 || '') || (track.dTag && libraryPresence.has(`36787:${track.pubkey}:${track.dTag}`)) || track.pubkey === userPubkey) && (
                            <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" title="In Library" />
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 font-medium truncate mt-0.5">
                          {track?.artist}
                        </p>
                      </div>
                    </div>

                    <button className="p-2.5 bg-white/5 group-hover:bg-orange-500 text-zinc-500 group-hover:text-white rounded-xl transition-all shadow-inner">
                      <Play className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Onboarding Cards: Show if Feed is empty */}
        {activeStations.length === 0 && activityFeed.length === 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-6">
            <div className="bg-[#16161E] p-6 rounded-3xl border border-white/5 space-y-6 shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity">
                <Library className="w-24 h-24 text-orange-500" />
              </div>
              <div className="p-3 bg-orange-500/10 rounded-2xl w-fit">
                <UploadCloud className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white uppercase tracking-tight mb-2">Build Your Collection</h3>
                <p className="text-zinc-400 text-sm leading-relaxed">
                  Start your decentralized library by uploading music. Use the <span className="text-white font-bold">Upload Track</span> button in the sidebar to add your local files to the network.
                </p>
              </div>
            </div>

            <div className="bg-[#16161E] p-6 rounded-3xl border border-white/5 space-y-6 shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity">
                <RefreshCw className="w-24 h-24 text-orange-500" />
              </div>
              <div className="p-3 bg-orange-500/10 rounded-2xl w-fit">
                <RefreshCw className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white uppercase tracking-tight mb-2">Import to Library</h3>
                <p className="text-zinc-400 text-sm leading-relaxed">
                  Easily copy tracks from other users to your own storage. Use the <span className="text-white font-bold">Import to Library</span> menu entry to clone a file to your server and add it to your collection.
                </p>
              </div>
            </div>

            <div className="bg-[#16161E] p-6 rounded-3xl border border-white/5 space-y-6 shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity">
                <Users className="w-24 h-24 text-orange-500" />
              </div>
              <div className="p-3 bg-orange-500/10 rounded-2xl w-fit">
                <Pin className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white uppercase tracking-tight mb-2">Curate your Profile</h3>
                <p className="text-zinc-400 text-sm leading-relaxed">
                  Found something you love? Use the <span className="text-white font-bold">Pin to Library</span> menu entry on any track to add it to your profile. This makes the music you discover more visible across the network for others to find.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right Column: Community Members Sidebar */}
      <div className="w-full lg:w-80 shrink-0 space-y-8">
        <section className="space-y-6">
          <div className="flex flex-col gap-4 px-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-orange-500/10 rounded-lg">
                  <Users className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h3 className="font-display font-black text-xl text-white tracking-tight">Members</h3>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Active nodes in your orbit</p>
                </div>
              </div>
              <span className="text-[10px] font-black text-orange-500 bg-orange-500/10 px-2 py-0.5 rounded-lg border border-orange-500/20">
                {filteredMemberPubkeys.length}
              </span>
            </div>

            {/* Sort Selector */}
            <div className="flex bg-black/20 p-1 rounded-xl border border-white/5 shadow-inner">
              {(['library', 'followers'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setMemberSortMode(mode)}
                  className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer border-none flex items-center justify-center gap-1.5 ${
                    memberSortMode === mode 
                      ? 'bg-orange-500 text-white shadow-lg' 
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <ListFilter className="w-3 h-3" />
                  {mode === 'library' ? 'Songs' : 'Followers'}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#16161E] rounded-3xl border border-white/5 overflow-hidden shadow-xl">
            <div className="p-3 space-y-1">
              {sortedMemberPubkeys.map((pubkey) => {
                const profile = profiles[pubkey];
                const status = userStatuses[pubkey];
                const memberTrackCount = trackCounts[pubkey] || 0;
                const memberFollowersCount = followersCount[pubkey] || 0;
                
                const isFollowing = communityPubkeys.includes(pubkey);
                const isSelf = pubkey === userPubkey;

                return (
                  <div
                    key={pubkey}
                    className="w-full p-3 rounded-2xl hover:bg-white/5 flex items-center justify-between gap-3 transition-all select-none group"
                  >
                    <div 
                      onClick={() => onViewUserLibrary(pubkey)}
                      className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <img
                          src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${pubkey.slice(0, 8)}`}
                          alt={profile?.name || 'Anon'}
                          className="w-10 h-10 rounded-full bg-[#20202A] border border-white/10 group-hover:border-orange-500/30 transition-colors"
                        />
                        {status && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-orange-500 border-2 border-[#16161E] rounded-full shadow-lg"></span>
                        )}
                      </div>
                      <div className="truncate flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-zinc-200 group-hover:text-white truncate">
                            {profile?.name || 'Anon'}
                          </p>
                          <span className="text-[9px] font-mono font-bold text-zinc-600 group-hover:text-zinc-400 shrink-0">
                            {memberTrackCount} {memberTrackCount === 1 ? 'Song' : 'Songs'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5 min-h-[14px]">
                          {status?.content ? (
                            <p className="text-[10px] text-orange-400 font-bold truncate flex items-center gap-1">
                              <Sparkle className="w-2.5 h-2.5 fill-current animate-pulse shrink-0" />
                              <span className="truncate">{status.content}</span>
                            </p>
                          ) : (
                            <span className="text-[10px] text-zinc-600 font-medium italic truncate">
                              Offline
                            </span>
                          )}
                          <span className={`text-[9px] font-mono font-bold shrink-0 ${isFollowing ? 'text-emerald-500/80' : 'text-zinc-500'}`}>
                            {memberFollowersCount} {memberFollowersCount === 1 ? 'Follower' : 'Followers'}
                          </span>
                        </div>
                      </div>
                    </div>
                    
                    {/* Follow Action Button */}
                    {!isSelf && userPubkey && onToggleFollow && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFollow(pubkey);
                        }}
                        className={`w-[60px] py-1 rounded border text-[9px] font-black uppercase tracking-wider transition-all select-none cursor-pointer flex items-center justify-center shrink-0 ${
                          isFollowing
                            ? 'bg-transparent text-emerald-500 border-emerald-500/20 hover:text-red-400 hover:border-red-400/20 hover:bg-red-400/10'
                            : 'bg-orange-500/10 text-orange-500 border-orange-500/20 hover:bg-orange-500 hover:text-white hover:border-transparent'
                        }`}
                      >
                        {isFollowing ? 'Joined' : 'Join'}
                      </button>
                    )}
                  </div>
                );
              })}
              {filteredMemberPubkeys.length === 0 && (
                <div className="p-8 text-center space-y-3">
                  <Users className="w-8 h-8 text-zinc-700 mx-auto opacity-20" />
                  <p className="text-[11px] text-zinc-600 font-bold uppercase tracking-widest">No members found</p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
});

export default SocialFeed;
