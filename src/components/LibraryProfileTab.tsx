/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Clock, Layers, Star } from 'lucide-react';
import AlbumCard from './AlbumCard';
import AlbumArt from './AlbumArt';
import ArtistCollage from './ArtistCollage';
import TrackList from './TrackList';
import { Playlist, NostrProfile, Track, AudioSettings, MusicalProfile } from '../types';
import { AlbumGroup } from '../utils/grouping';

interface LibraryProfileTabProps {
  libraryStats: { artists: number; albums: number; tracks: number };
  userProfile: NostrProfile | null;
  recentUserAlbums: AlbumGroup[];
  playlists: Playlist[];
  profiles: Record<string, NostrProfile>;
  tracks: Track[];
  globalArtists: Array<{ name: string; images: string[]; count: number }>;
  musicalProfile?: MusicalProfile | null;
  localMusicalProfile?: MusicalProfile | null;
  activeUserPubkey?: string;
  userPubkey?: string;
  isOtherUser?: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
  audioSettings?: AudioSettings;
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onSelectPlaylist: (playlist: Playlist) => void;
  onOpenAlbum: (album: string, artist: string, year: string | null) => void;
  onOpenArtist?: (artist: string) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (albumName: string, albumArtist: string, exactTracks?: Track[]) => void;
  onBroadcastAlbum?: (albumName: string, albumArtist: string) => Promise<void>;
  onPinAlbum?: (title: string, artist: string) => void;
  onPinArtist?: (artist: string) => void;
  onPinPlaylist?: (dTag: string) => void;
  onPinTrack?: (track: Track) => void;
  onViewMetadata?: (track: Track) => void;
  onTrackSelect: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onLike: (trackId: string) => void;
  onZapClick: (track: Track) => void;
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onEditTrack: (track: Track) => void;
  onRemoveFromLibrary?: (track: Track) => void;
  onCloneTrack?: (track: Track) => void;
  onBroadcastTrack?: (track: Track) => Promise<void>;
}

export default function LibraryProfileTab({
  libraryStats,
  userProfile,
  recentUserAlbums,
  playlists,
  profiles,
  tracks,
  globalArtists,
  musicalProfile,
  localMusicalProfile,
  activeUserPubkey,
  userPubkey,
  isOtherUser,
  currentTrack,
  isPlaying,
  libraryPresence,
  communityPresence,
  audioSettings,
  onPlayAlbum,
  onAddToQueue,
  onSelectPlaylist,
  onOpenAlbum,
  onOpenArtist,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  onBroadcastAlbum,
  onPinAlbum,
  onPinArtist,
  onPinPlaylist,
  onPinTrack,
  onViewMetadata,
  onTrackSelect,
  onPlayNext,
  onLike,
  onZapClick,
  onAddTrackToPlaylist,
  onEditTrack,
  onRemoveFromLibrary,
  onCloneTrack,
  onBroadcastTrack
}: LibraryProfileTabProps) {
  return (
    <div className="space-y-8 animate-fade-in pb-12">
      {/* Profile Header */}
      <div className="flex flex-col items-center justify-center space-y-4 py-8 bg-[#16161E] rounded-2xl border border-white/5 shadow-xl relative overflow-hidden min-h-[220px]">
        {userProfile?.banner ? (
          <div className="absolute top-0 left-0 right-0 h-48">
            <img src={userProfile.banner} alt="Banner" className="w-full h-full object-cover opacity-60" referrerPolicy="no-referrer" />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#16161E]/50 to-[#16161E]" />
          </div>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-b from-orange-500/10 to-transparent opacity-50" />
        )}
        {userProfile?.picture ? (
          <img src={userProfile.picture} alt={userProfile.name} className="w-24 h-24 rounded-full border-4 border-[#222230] shadow-2xl object-cover relative z-10" referrerPolicy="no-referrer" />
        ) : (
          <div className="w-24 h-24 rounded-full bg-orange-500/20 border-4 border-[#222230] flex items-center justify-center text-orange-500 shadow-2xl relative z-10">
            <Star className="w-10 h-10" />
          </div>
        )}
        <div className="text-center relative z-10">
          <h2 className="text-2xl font-black text-white tracking-tight">{userProfile?.name || 'Musical Profile'}</h2>
          <p className="text-zinc-500 font-mono text-xs mt-1">
            {libraryStats.artists} Artists • {libraryStats.albums} Albums • {libraryStats.tracks} Tracks
          </p>
        </div>
      </div>

      {/* Recently Added & Updated */}
      {recentUserAlbums.length > 0 && (
        <div className="space-y-4 animate-fade-in">
          <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
            <Clock className="w-4 h-4 text-orange-500" />
            Recently Added & Updated
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {recentUserAlbums.map((album, idx) => (
              <AlbumCard
                key={`recent-${album.name}-${album.artist}-${idx}`}
                album={album}
                onPlay={onPlayAlbum || (() => {})}
                onQueue={onAddToQueue}
                onOpen={onOpenAlbum}
                onClone={onCloneAlbum}
                onCloneArtist={onCloneArtist}
                onEdit={onEditAlbum}
                onBroadcast={onBroadcastAlbum}
                userPubkey={activeUserPubkey || userPubkey}
                isOtherUser={isOtherUser}
                onPinAlbum={onPinAlbum}
                isPinned={localMusicalProfile?.pinnedAlbums.some(pa => pa.title === album.name && pa.artist === album.artist)}
                onViewMetadata={onViewMetadata}
                libraryPresence={libraryPresence}
                communityPresence={communityPresence}
              />
            ))}
          </div>
        </div>
      )}

      {/* Pinned Playlists */}
      {musicalProfile?.pinnedPlaylists && musicalProfile.pinnedPlaylists.length > 0 && (
        <div className="space-y-4 animate-fade-in">
          <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
            <Layers className="w-4 h-4 text-orange-500" />
            Pinned Playlists
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {playlists.filter(p => musicalProfile.pinnedPlaylists.includes(p.dTag || p.id)).map(playlist => {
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
                  key={`pinned-playlist-${playlist.id}`}
                  className="group relative rounded-2xl border border-orange-500/20 bg-[#16161E] hover:bg-[#20202A] p-5 flex flex-col justify-between hover:border-orange-500/40 transition-all cursor-pointer shadow-lg select-none"
                  onClick={() => onSelectPlaylist(playlist)}
                >
                  <div className="flex gap-4">
                    <AlbumArt 
                      src={playlistImage} 
                      alt={playlist.title}
                      className="w-16 h-16 rounded-xl object-cover border border-white/5 shadow-lg group-hover:scale-[1.02] transition-transform"
                    />
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <h4 className="font-display font-bold text-white text-base group-hover:text-orange-400 transition-colors truncate">
                        {playlist.title}
                      </h4>
                      <div className="flex items-center gap-1.5">
                        <img 
                          src={creator?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${playlist.creator.slice(0, 8)}`}
                          className="w-4 h-4 rounded-full border border-white/10"
                          alt={creator?.name || 'User'}
                          referrerPolicy="no-referrer"
                        />
                        <p className="text-[10px] font-bold text-zinc-400 truncate">
                          {creator?.name || 'Anon'}
                        </p>
                      </div>
                    </div>
                    {onPinPlaylist && !isOtherUser && (
                      <button
                        onClick={(e) => { e.stopPropagation(); onPinPlaylist(playlist.dTag || playlist.id); }}
                        className="p-1.5 bg-[#12121A] rounded-full text-orange-500 hover:text-rose-500 hover:bg-rose-500/10 shadow-lg shrink-0 h-fit transition-colors border-none cursor-pointer"
                        title="Unpin Playlist"
                      >
                        <Star className="w-3.5 h-3.5 fill-current" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pinned Artists */}
      {musicalProfile?.pinnedArtists && musicalProfile.pinnedArtists.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
            <Star className="w-4 h-4 text-orange-500 fill-current" />
            Pinned Artists
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {globalArtists.filter(a => musicalProfile.pinnedArtists.includes(a.name)).map((artist, idx) => (
              <div
                key={`pinned-${artist.name}-${idx}`}
                onClick={() => {
                  if (onOpenArtist) onOpenArtist(artist.name);
                }}
                className="group p-4 bg-[#16161E] rounded-2xl border border-orange-500/30 hover:border-orange-500/60 transition-all text-left flex flex-col items-center text-center space-y-3 cursor-pointer select-none shadow-lg relative"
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
                </div>
                
                {/* Unpin button */}
                {onPinArtist && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onPinArtist(artist.name); }}
                    className="absolute top-2 right-2 p-1.5 bg-[#12121A] rounded-full text-orange-500 hover:text-rose-500 hover:bg-rose-500/10 shadow-lg border-none cursor-pointer"
                    title="Unpin Artist"
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pinned Albums */}
      {musicalProfile?.pinnedAlbums && musicalProfile.pinnedAlbums.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
            <Star className="w-4 h-4 text-orange-500 fill-current" />
            Pinned Albums
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {recentUserAlbums.filter(a => musicalProfile.pinnedAlbums.some(pa => pa.title === a.name && pa.artist === a.artist)).map((album, idx) => (
              <AlbumCard
                key={`pinned-${album.name}-${album.artist}-${idx}`}
                album={album}
                onPlay={onPlayAlbum || (() => {})}
                onQueue={onAddToQueue}
                onOpen={onOpenAlbum}
                onClone={onCloneAlbum}
                onCloneArtist={onCloneArtist}
                onEdit={onEditAlbum}
                onBroadcast={onBroadcastAlbum}
                userPubkey={activeUserPubkey || userPubkey}
                isOtherUser={isOtherUser}
                onPinAlbum={onPinAlbum}
                isPinned={true}
                onViewMetadata={onViewMetadata}
                libraryPresence={libraryPresence}
                communityPresence={communityPresence}
              />
            ))}
          </div>
        </div>
      )}

      {/* Pinned Tracks */}
      {musicalProfile?.pinnedTracks && musicalProfile.pinnedTracks.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2 px-2">
            <Star className="w-4 h-4 text-orange-500 fill-current" />
            Pinned Tracks
          </h3>
          <div className="bg-[#12121A] rounded-2xl border border-white/5 p-1 relative">
            <TrackList
              tracks={musicalProfile.pinnedTracks.map(id => tracks.find(t => (t.dTag ? `36787:${t.pubkey}:${t.dTag}` : t.id) === id || t.id === id)).filter((t): t is Track => !!t)}
              preserveOrder={true}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              onTrackSelect={onTrackSelect}
              onPlayNext={onPlayNext}
              onAddToQueue={onAddToQueue}
              onLike={onLike}
              onZapClick={onZapClick}
              onOpenAlbum={onOpenAlbum}
              onOpenArtist={onOpenArtist}
              playlists={playlists}
              userPubkey={activeUserPubkey || userPubkey}
              isOtherUser={isOtherUser}
              onAddTrackToPlaylist={onAddTrackToPlaylist}
              onEditTrack={onEditTrack}
              onViewMetadata={onViewMetadata}
              onRemoveFromLibrary={onRemoveFromLibrary}
              onCloneTrack={onCloneTrack}
              onCloneAlbum={onCloneAlbum}
              onCloneArtist={onCloneArtist}
              onEditAlbum={onEditAlbum}
              onBroadcastTrack={onBroadcastTrack}
              onBroadcastAlbum={onBroadcastAlbum}
              onPinTrack={onPinTrack}
              musicalProfile={localMusicalProfile || musicalProfile}
              libraryPresence={libraryPresence}
              communityPresence={communityPresence}
              audioSettings={audioSettings}
            />
          </div>
        </div>
      )}
      
      {(!musicalProfile || ((!musicalProfile.pinnedArtists || musicalProfile.pinnedArtists.length === 0) && (!musicalProfile.pinnedAlbums || musicalProfile.pinnedAlbums.length === 0) && (!musicalProfile.pinnedTracks || musicalProfile.pinnedTracks.length === 0))) && (
        <div className="py-20 text-center flex flex-col items-center justify-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-[#16161E] border border-white/5 flex items-center justify-center text-zinc-600 shadow-lg">
            <Star className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-zinc-400">Your Musical Profile is Empty</p>
            <p className="text-xs text-zinc-600 max-w-sm mx-auto">
              Pin your favorite artists, albums, and tracks to showcase your unique taste. Use the 3-dot menu on any item to pin it here.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
