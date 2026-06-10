/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { RefObject } from 'react';
import { Play, Plus, MoreVertical, Star } from 'lucide-react';
import ArtistCollage from './ArtistCollage';
import { Track, AudioSettings, MusicalProfile } from '../types';
import { groupTracksByVersion } from '../utils/grouping';

interface LibraryArtistsTabProps {
  artists: Array<{ name: string; images: string[]; count: number }>;
  tracks: Track[];
  activeUserPubkey?: string;
  userPubkey?: string;
  isOtherUser?: boolean;
  audioSettings?: AudioSettings;
  localMusicalProfile: MusicalProfile | null;
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onPinArtist?: (artist: string) => void;
  onOpenArtist: (artist: string) => void;
  activeArtistMenu: string | null;
  setActiveArtistMenu: (artistName: string | null) => void;
  artistMenuRef: RefObject<HTMLDivElement | null>;
}

export default function LibraryArtistsTab({
  artists,
  tracks,
  activeUserPubkey,
  userPubkey,
  isOtherUser,
  audioSettings,
  localMusicalProfile,
  onPlayAlbum,
  onAddToQueue,
  onCloneArtist,
  onPinArtist,
  onOpenArtist,
  activeArtistMenu,
  setActiveArtistMenu,
  artistMenuRef
}: LibraryArtistsTabProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4 animate-fade-in">
      {artists.map((artist, idx) => (
        <div
          key={`${artist.name}-${idx}`}
          onClick={() => {
            onOpenArtist(artist.name);
          }}
          className="group p-4 bg-[#16161E] rounded-2xl border border-white/5 hover:border-orange-500/30 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg"
        >
          <ArtistCollage
            images={artist.images}
            artistName={artist.name}
            className="w-24 h-24 rounded-full group-hover:scale-105 transition-transform overflow-hidden shadow-xl"
          />
          <div className="space-y-0.5 relative w-full">
            <h4 className="font-bold text-sm text-white group-hover:text-orange-400 transition-colors truncate w-full px-2">
              {artist.name}
            </h4>
            <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">{artist.count} Tracks</p>

            {activeUserPubkey && (
              <div className="absolute right-0 top-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const artistTracks = tracks.filter(t => t.artist === artist.name);
                    const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                    onPlayAlbum?.(deduped);
                  }}
                  className="p-1 rounded-lg text-orange-500 hover:bg-orange-500/10 transition-all cursor-pointer border-none bg-transparent"
                  title="Play Now"
                >
                  <Play className="w-4 h-4 fill-current" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const artistTracks = tracks.filter(t => t.artist === artist.name);
                    const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                    onAddToQueue(deduped);
                  }}
                  className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-all cursor-pointer border-none bg-transparent"
                  title="Add to Queue"
                >
                  <Plus className="w-4 h-4" />
                </button>

                <div className="relative" ref={activeArtistMenu === artist.name ? artistMenuRef : null}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveArtistMenu(activeArtistMenu === artist.name ? null : artist.name);
                    }}
                    className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-none bg-transparent"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {activeArtistMenu === artist.name && (
                    <div className="absolute right-0 top-8 z-30 w-44 bg-[#1A1A24] border border-white/10 rounded-xl shadow-2xl py-1.5 overflow-hidden text-left animate-in fade-in slide-in-from-top-1">
                      {onCloneArtist && (isOtherUser || tracks.some(t => t.artist === artist.name && t.pubkey !== userPubkey)) && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const artistTracks = tracks.filter(t => t.artist === artist.name);
                            const deduped = groupTracksByVersion(artistTracks, audioSettings, userPubkey).map(tg => tg.bestVersion);
                            onCloneArtist(deduped, artist.name);
                            setActiveArtistMenu(null);
                          }}
                          className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-[#20202A] hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-none bg-transparent text-left"
                        >
                          <Plus className="w-3.5 h-3.5 text-zinc-500" />
                          Import Artist
                        </button>
                      )}
                      {onPinArtist && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onPinArtist(artist.name);
                            setActiveArtistMenu(null);
                          }}
                          className="w-full px-3 py-2 text-xs text-zinc-300 hover:bg-[#20202A] hover:text-white flex items-center gap-2 transition-colors cursor-pointer border-t border-white/5 bg-transparent text-left"
                        >
                          <Star className={`w-3.5 h-3.5 ${localMusicalProfile?.pinnedArtists.includes(artist.name) ? 'fill-current text-orange-500' : 'text-zinc-500'}`} />
                          {localMusicalProfile?.pinnedArtists.includes(artist.name) ? 'Unpin from Profile' : 'Pin to Profile'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
