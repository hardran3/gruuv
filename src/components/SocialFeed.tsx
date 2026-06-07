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
  ListFilter
} from 'lucide-react';
import { Track, NostrProfile, UserStatus } from '../types';
import { groupTracksIntoAlbums, AlbumGroup } from '../utils/grouping';
import AlbumCard from './AlbumCard';

interface SocialFeedProps {
  isActive: boolean;
  tracks: Track[];
  topTracks: Track[];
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
  topTracks = [],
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
    if (!isActive || tracks.length === 0) return {};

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

  const sortedMemberPubkeys = useMemo(() => {
    return [...activeUsersPubkeys].sort((a, b) => {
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
  }, [activeUsersPubkeys, userStatuses, followersCount, trackCounts, memberSortMode, profiles]);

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
                <Radio className="w-5 h-5 text-orange-500 animate-pulse" />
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
                      <img 
                        src={currentTrack?.image || profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${station.host.slice(0, 8)}`}
                        className="w-12 h-12 rounded-xl object-cover border border-white/5 shadow-md"
                        alt={station.title}
                      />
                      <div className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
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
                      <img
                        src={track?.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300'}
                        alt={track?.title}
                        className="w-12 h-12 rounded-xl object-cover border border-white/5 shadow-md"
                      />
                      {isActive && (
                        <div className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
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

        {/* FLAC-Only Converter Section */}
        {useMemo(() => {
          if (!isActive || tracks.length === 0) return null;

          const albums = groupTracksIntoAlbums(tracks);
          const needsEnhancement = albums.filter(a => {
            // Fast check: if no FLACs, skip immediately
            const fmts = a.availableFormats.map(f => f.toUpperCase());
            if (!fmts.includes('FLAC')) return false;

            // Group by logical track (title)
            const trackFormats = new Map<string, { hasFlac: boolean, hasMp3: boolean }>();
            a.tracks.forEach(t => {
              const titleKey = (t.title || '').toLowerCase().trim();
              const fmt = (t.format || '').toLowerCase();
              if (!trackFormats.has(titleKey)) trackFormats.set(titleKey, { hasFlac: false, hasMp3: false });
              const state = trackFormats.get(titleKey)!;
              if (fmt === 'flac') state.hasFlac = true;
              if (fmt === 'mp3') state.hasMp3 = true;
            });

            // Include if ANY track has a FLAC version but no MP3 version
            return Array.from(trackFormats.values()).some(state => state.hasFlac && !state.hasMp3);
          });

          if (needsEnhancement.length === 0) return null;

          return (
            <section className="space-y-6">
              <div className="flex items-center gap-2 px-1">
                <div className="p-2 bg-orange-500/10 rounded-lg">
                  <Radio className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h3 className="font-display font-black text-xl text-white tracking-tight">Enhance The Network</h3>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Create MP3 companions for community FLACs</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                {needsEnhancement.slice(0, 12).map((album) => (
                  <AlbumCard
                    key={`flac-convert-${album.id}`}
                    album={album}
                    onPlay={onPlayAlbum || (() => {})}
                    onQueue={onAddToQueue}
                    onOpen={onOpenAlbum!}
                    onClone={onCloneAlbum}
                    onCloneArtist={onCloneArtist}
                    onEdit={onEditAlbum}
                    onBroadcast={onBroadcastAlbum}

                    onConvertFlac={onConvertFlacAlbum}
                    userPubkey={userPubkey}
                    onPinAlbum={onPinAlbum}
                    isPinned={musicalProfile?.pinnedAlbums.some((pa: any) => pa.title === album.name && pa.artist === album.artist)}
                    onViewMetadata={onViewMetadata}
                    libraryPresence={libraryPresence}
                    communityPresence={communityPresence}
                  />
                ))}
              </div>
            </section>
          );
        }, [tracks, onPlayAlbum, onAddToQueue, onOpenAlbum, onCloneAlbum, onCloneArtist, onBroadcastAlbum, onConvertFlacAlbum, userPubkey, onPinAlbum, musicalProfile, libraryPresence])}

        {/* Top Songs Leaderboard */}
        {topTracks.length > 0 && (
          <section className="space-y-6">
            <div className="flex items-center gap-2 px-1">
                <div className="p-2 bg-orange-500/10 rounded-lg">
                  <Sparkle className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h3 className="font-display font-black text-xl text-white tracking-tight">Top Network Tracks</h3>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Global community reach leaderboard</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {topTracks.map((track, idx) => (
                  <button
                    key={track.id}
                    onClick={() => onTrackSelect(track)}
                    className="flex items-center gap-4 p-4 bg-[#16161E] rounded-2xl border border-white/5 hover:border-orange-500/20 transition-all group cursor-pointer text-left shadow-lg select-none"
                  >
                    <div className="w-6 text-center font-mono text-xs font-black text-zinc-600 group-hover:text-orange-500 transition-colors">
                        {(idx + 1).toString().padStart(2, '0')}
                    </div>
                    <div className="relative shrink-0">
                      <img
                        src={track.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300'}
                        alt={track.title}
                        className="w-12 h-12 rounded-xl object-cover border border-white/5 shadow-md"
                      />
                      <div className="absolute -top-2 -right-2 bg-orange-500 text-white text-[9px] font-black px-1.5 rounded-full border-2 border-[#16161E] min-w-[20px] h-[20px] flex items-center justify-center shadow-lg">
                        {track.seenPubkeys ? new Set(track.seenPubkeys.filter(Boolean)).size : 1}
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-sm font-bold text-zinc-100 truncate group-hover:text-orange-400 transition-colors">{track.title}</p>
                          {libraryPresence && (libraryPresence.has(track.sha256 || '') || (track.dTag && libraryPresence.has(`36787:${track.pubkey}:${track.dTag}`)) || track.pubkey === userPubkey) && (
                            <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" title="In Library" />
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 truncate mt-1 font-medium">{track.artist}</p>
                    </div>
                  </button>
                ))}
              </div>
          </section>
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
                {activeUsersPubkeys.length}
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
              {activeUsersPubkeys.length === 0 && (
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
