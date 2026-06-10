/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { RefObject } from 'react';
import { MoreVertical, Star, Trash2, Music, Play } from 'lucide-react';
import * as nip19 from 'nostr-tools/nip19';
import AlbumArt from './AlbumArt';
import { Playlist, NostrProfile, Track } from '../types';

interface LibraryPlaylistsTabProps {
  playlists: Playlist[];
  profiles: Record<string, NostrProfile>;
  tracks: Track[];
  isOtherUser?: boolean;
  activeUserPubkey?: string;
  musicalProfile?: any;
  onSelectPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onPinPlaylist?: (dTag: string) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  activePlaylistMenu: string | null;
  setActivePlaylistMenu: (playlistId: string | null) => void;
  playlistMenuRef: RefObject<HTMLDivElement | null>;
}

export default function LibraryPlaylistsTab({
  playlists,
  profiles,
  tracks,
  isOtherUser,
  activeUserPubkey,
  musicalProfile,
  onSelectPlaylist,
  onPlayPlaylist,
  onAddToQueue,
  onPinPlaylist,
  onDeletePlaylist,
  activePlaylistMenu,
  setActivePlaylistMenu,
  playlistMenuRef
}: LibraryPlaylistsTabProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 animate-fade-in">
      {playlists.map(playlist => {
        const creator = profiles[playlist.creator];
        const firstTrackWithImage = playlist.trackIds
          .map(id => {
            if (id.startsWith('36787:')) {
              const parts = id.split(':');
              return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
            }
            const found = tracks.find(t => t.sha256 === id && !t.deleted);
            if (found) return found;
            return tracks.find(t => t.id === id && !t.deleted);
          })
          .find(t => t?.image);
        const playlistImage = playlist.image || firstTrackWithImage?.image;

        return (
          <div
            key={playlist.id}
            className="group relative rounded-2xl border border-white/5 bg-[#16161E] hover:bg-[#20202A] p-5 flex flex-col justify-between hover:border-orange-500/20 transition-all cursor-pointer shadow-lg select-none"
            onClick={() => onSelectPlaylist(playlist)}
          >
            <div className="flex gap-4">
              <AlbumArt 
                src={playlistImage} 
                alt={playlist.title}
                className="w-20 h-20 rounded-xl object-cover border border-white/5 shadow-lg group-hover:scale-[1.02] transition-transform"
              />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-display font-bold text-white text-lg group-hover:text-orange-400 transition-colors truncate">
                    {playlist.title}
                  </h4>
                  {!isOtherUser && (
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePlaylistMenu(activePlaylistMenu === playlist.id ? null : playlist.id);
                        }}
                        className="p-1 rounded-lg text-zinc-600 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-none bg-transparent"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      {activePlaylistMenu === playlist.id && (
                        <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onPinPlaylist?.(playlist.dTag || playlist.id);
                              setActivePlaylistMenu(null);
                            }}
                            className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-[#20202A] hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent text-left"
                          >
                            <Star className={`w-3.5 h-3.5 ${musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                            {musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'Unpin from Profile' : 'Pin to Profile'}
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm(`Are you sure you want to delete "${playlist.title}"?`)) {
                                onDeletePlaylist?.(playlist.id);
                              }
                              setActivePlaylistMenu(null);
                            }}
                            className="w-full px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 bg-transparent text-left"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Playlist
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-zinc-500 line-clamp-2 leading-relaxed">
                  {playlist.description || 'No description provided.'}
                </p>
                
                <div className="flex items-center gap-1.5 mt-2">
                  <img 
                    src={creator?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${playlist.creator.slice(0, 8)}`}
                    className="w-4 h-4 rounded-full border border-white/10"
                    alt={creator?.name || 'Anon Gruuv\'r'}
                    referrerPolicy="no-referrer"
                  />
                  <p className="text-[10px] font-bold text-zinc-400 truncate">
                    <span className="text-zinc-650 font-medium">by</span> {creator?.name || 'Anon Gruuv\'r'} <span className="text-zinc-500 font-normal font-mono text-[8px]">({(() => {
                      try {
                        const npub = creator?.npub || (playlist.creator.startsWith('npub1') ? playlist.creator : nip19.npubEncode(playlist.creator));
                        return `${npub.slice(0, 8)}...${npub.slice(-8)}`;
                      } catch (e) {
                        return playlist.creator.slice(0, 8) + '...';
                      }
                    })()})</span>
                  </p>
                </div>
              </div>
            </div>
            
            <div className="flex items-center justify-between text-[10px] font-mono font-bold text-zinc-500 border-t border-white/5 pt-4 mt-5">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-zinc-800 rounded text-zinc-400">
                  {playlist.trackIds.length} Songs
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const playlistTracks = playlist.trackIds
                      .map(id => {
                        if (id.startsWith('36787:')) {
                          const parts = id.split(':');
                          return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
                        }
                        const found = tracks.find(t => t.sha256 === id && !t.deleted);
                        if (found) return found;
                        return tracks.find(t => t.id === id && !t.deleted);
                      })
                      .filter((t): t is Track => !!t);
                    onAddToQueue(playlistTracks);
                  }}
                  className="p-1.5 text-zinc-400 hover:text-orange-400 hover:bg-orange-500/10 rounded-lg transition-colors cursor-pointer border-none bg-transparent"
                  title="Add Playlist to Queue"
                >
                  <Music className="w-3.5 h-3.5" />
                </button>
                {onDeletePlaylist && activeUserPubkey === playlist.creator && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`Delete "${playlist.title}"?`)) {
                        onDeletePlaylist(playlist.id);
                      }
                    }}
                    className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer border-none bg-transparent"
                    title="Delete Playlist"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayPlaylist(playlist);
                }}
                className="flex items-center gap-1.5 py-1.5 px-4 bg-orange-500 text-white rounded-lg hover:bg-orange-400 transition-all font-bold cursor-pointer shadow-md shadow-orange-500/10 border-none"
              >
                <Play className="w-3 h-3 fill-current" />
                PLAY
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
