/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import { Play, Layers, MessageSquare, ArrowLeft, Trash2, Heart, ExternalLink, Globe, Pencil, Star } from 'lucide-react';
import { Track, Playlist, AudioSettings } from '../types';
import { DEFAULT_ALBUM_ART } from '../utils/nostr';
import TrackList from './TrackList';

interface PlaylistDetailsProps {
  playlist: Playlist;
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onLike: (trackId: string) => void;
  onZapClick: (track: Track) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onBackToLibrary: () => void;
  onRemoveTrackFromPlaylist: (trackId: string, playlistId: string) => void;
  onRemoveFromLibrary?: (track: Track) => void;
  onCloneTrack?: (track: Track) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (name: string, artist: string, exactTracks?: Track[]) => void;
  playlists: Playlist[];
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onEditPlaylist?: (playlist: Playlist) => void;
  onClonePlaylist?: (playlist: Playlist) => void;
  onOpenAlbum?: (albumName: string, albumArtist: string, albumYear?: string) => void;
  onOpenArtist?: (artistName: string, pubkey?: string) => void;
  onPlayAlbum?: (tracks: Track[]) => void;
  userPubkey?: string;
  audioSettings?: AudioSettings;
  onPinTrack?: (track: Track) => void;
  onPinPlaylist?: (dTag: string) => void;
  onViewMetadata?: (track: Track) => void;
  musicalProfile?: import('../types').MusicalProfile | null;
  libraryPresence?: Set<string>;
}

const PlaylistDetails = memo(function PlaylistDetails({
  playlist,
  tracks,
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayNext,
  onAddToQueue,
  onLike,
  onZapClick,
  onPlayPlaylist,
  onBackToLibrary,
  onRemoveTrackFromPlaylist,
  onRemoveFromLibrary,
  onCloneTrack,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  playlists,
  onAddTrackToPlaylist,
  onDeletePlaylist,
  onEditPlaylist,
  onClonePlaylist,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  userPubkey,
  audioSettings,
  onPinTrack,
  onPinPlaylist,
  onViewMetadata,
  musicalProfile,
  libraryPresence
}: PlaylistDetailsProps) {
  // Map string trackIds to actual full Track objects
  const playlistTracks = playlist.trackIds
    .map(id => {
      if (id.startsWith('36787:')) {
        const parts = id.split(':');
        const dTag = parts[2];
        const pubkey = parts[1];
        return tracks.find(t => t.dTag === dTag && t.pubkey === pubkey && !t.deleted);
      }
      const found = tracks.find(t => t.sha256 === id && !t.deleted);
      if (found) return found;
      return tracks.find(t => t.id === id && !t.deleted);
    })
    .filter((t): t is Track => !!t);

  const handleRemoveFromLibrary = (track: Track) => {
    if (!onRemoveFromLibrary) return;
    if (confirm(`Remove "${track.title}" from your library? This will publish a deletion event to the network.`)) {
      onRemoveFromLibrary(track);
    }
  };

  const formatDurationSum = (allTracks: Track[]) => {
    const totalSecs = allTracks.reduce((sum, t) => sum + t.duration, 0);
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    if (h > 0) {
      return `${h} hr ${m} min`;
    }
    return `${m} min`;
  };

  return (
    <div className="space-y-6 pb-12 text-left">
      {/* Navigation action bar */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBackToLibrary}
          className="py-1.5 px-3.5 rounded-xl bg-[#16161E] hover:bg-[#20202A] hover:text-white border border-white/10 text-xs font-semibold tracking-wide flex items-center gap-1.5 transition-all text-zinc-400 cursor-pointer select-none"
          id="playlist-detail-back"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Library
        </button>
        <span className={`px-2.5 py-0.5 rounded text-[10px] uppercase font-mono tracking-widest font-bold ${
          playlist.isPublic 
            ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20' 
            : 'bg-zinc-800 text-zinc-500'
        }`}>
          {playlist.isPublic ? 'Shared Playlist' : 'Local Draft'}
        </span>
      </div>

      {/* Hero Header */}
      <div className="relative rounded-2xl bg-[#16161E] border border-white/10 p-6 flex flex-col md:flex-row gap-6 overflow-hidden shadow-2xl select-none">
        {/* Background ambient shade */}
        <div className="absolute top-0 right-0 h-44 w-44 rounded-full bg-orange-500/5 blur-3xl animate-pulse" />

        {/* Art representation stack */}
        <div className="w-32 h-32 md:w-40 md:h-40 bg-[#20202A] border border-white/5 rounded-xl shrink-0 flex items-center justify-center relative shadow-lg overflow-hidden group">
          {playlist.image ? (
            <img 
              src={playlist.image} 
              alt={playlist.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              referrerPolicy="no-referrer"
            />
          ) : playlistTracks.length > 0 ? (
            <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
              {playlistTracks.slice(0, 4).map((t, i) => (
                <img 
                  key={i}
                  src={t.image || DEFAULT_ALBUM_ART}
                  alt={playlist.title}
                  className="w-full h-full object-cover border-[0.5px] border-zinc-900"
                  referrerPolicy="no-referrer"
                />
              ))}
            </div>
          ) : (
            <Layers className="w-12 h-12 text-zinc-500 group-hover:text-orange-400 transition-transform duration-300" />
          )}
        </div>

        <div className="flex-1 flex flex-col justify-between text-left space-y-4">
          <div className="space-y-2">
            <h2 className="font-display font-bold text-3xl text-white tracking-tight leading-none leading-tight mt-1">
              {playlist.title}
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed font-semibold">
              {playlist.description || 'No description added yet.'}
            </p>
            <p className="text-xs text-zinc-500">
              Curated by <span className="font-semibold text-zinc-400">ID:{playlist.creator.slice(0, 10)}...</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400 border-t border-white/5 pt-4">
            <span className="font-mono text-[10px] text-zinc-500">
              CREATED {new Date(playlist.createdAt * 1000).toLocaleDateString()}
            </span>
            <span className="h-1 w-1 rounded-full bg-zinc-600 block" />
            <span className="font-mono text-zinc-300 font-semibold">{playlistTracks.length} tracks</span>
            <span className="h-1 w-1 rounded-full bg-zinc-600 block" />
            <span className="font-mono text-zinc-300 font-semibold">{formatDurationSum(playlistTracks)}</span>

            <div className="flex gap-2.5 ml-auto shrink-0 md:pt-0 pt-2 w-full md:w-auto">
              {onEditPlaylist && userPubkey === playlist.creator && (
                <button
                  onClick={() => onEditPlaylist(playlist)}
                  className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border border-white/10 transition-all cursor-pointer"
                  title="Edit Playlist & Tracks"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
              {onPinPlaylist && userPubkey === playlist.creator && (
                <button
                  onClick={() => onPinPlaylist(playlist.dTag || playlist.id)}
                  className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border border-white/10 transition-all cursor-pointer"
                  title={musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'Unpin from Profile' : 'Pin to Profile'}
                >
                  <Star className={`w-4 h-4 ${musicalProfile?.pinnedPlaylists.includes(playlist.dTag || playlist.id) ? 'fill-current text-orange-500' : ''}`} />
                </button>
              )}
              {onDeletePlaylist && userPubkey === playlist.creator && (

                <button
                  onClick={() => {
                    if (confirm(`Are you sure you want to delete the playlist "${playlist.title}"? This will publish a deletion event to the network.`)) {
                      onDeletePlaylist(playlist.id);
                    }
                  }}
                  className="p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white border border-rose-500/20 transition-all cursor-pointer group"
                  title="Delete Playlist"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              {onClonePlaylist && userPubkey && playlist.creator !== userPubkey && (
                <button
                  onClick={() => onClonePlaylist(playlist)}
                  className="py-2.5 px-4 rounded-xl bg-white/5 hover:bg-orange-500/20 text-zinc-300 hover:text-orange-400 border border-white/10 hover:border-orange-500/30 transition-all cursor-pointer font-bold text-xs flex items-center gap-2"
                >
                  <Layers className="w-4 h-4" />
                  IMPORT PLAYLIST
                </button>
              )}
              <button
                onClick={() => onAddToQueue(playlistTracks)}
                disabled={playlistTracks.length === 0}
                className="w-full md:w-auto py-2.5 px-5 bg-white/10 text-white font-extrabold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-transform duration-200 hover:scale-[1.02] disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed border border-white/10"
              >
                <Layers className="w-4 h-4" />
                ADD TO QUEUE
              </button>
              <button
                onClick={() => onPlayPlaylist(playlist)}
                disabled={playlistTracks.length === 0}
                className="w-full md:w-auto py-2.5 px-5 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-extrabold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-transform duration-200 hover:scale-[1.02] shadow-[0_4px_12px_rgba(249,115,22,0.3)] disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed border-none text-white"
                id="playlist-detail-play-btn"
              >
                <Play className="w-4 h-4 fill-current text-white" />
                PLAY ALL SONGS
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-[#12121A] rounded-2xl border border-white/5 p-1 relative">
        {playlistTracks.length === 0 ? (
          <div className="py-20 text-center flex flex-col items-center justify-center space-y-3">
            <Layers className="w-12 h-12 text-zinc-600 animate-bounce" />
            <p className="font-semibold text-zinc-400 text-sm font-mono">This Playlist is Empty</p>
            <p className="text-xs text-zinc-600 max-w-[280px] leading-relaxed">
              Find tracks in the "Explore & Search" or "Community Feed" dashboards, click the Actions menu (three dots) next to them, and curation-list them here!
            </p>
            <button
              onClick={onBackToLibrary}
              className="mt-2 text-xs text-orange-400 border border-orange-500/20 bg-orange-500/5 hover:bg-orange-500/10 rounded-lg px-3 py-1.5 transition-colors cursor-pointer font-semibold"
            >
              Stream Recommended Tracks
            </button>
          </div>
        ) : (
          <TrackList
            tracks={playlistTracks}
            currentTrack={currentTrack}
            preserveOrder={true}
            isPlaying={isPlaying}
            onTrackSelect={onTrackSelect}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
            onLike={onLike}
            onZapClick={onZapClick}
            playlists={playlists}
            onAddTrackToPlaylist={onAddTrackToPlaylist}
            onDeleteTrack={(trackId) => onRemoveTrackFromPlaylist(trackId, playlist.id)}
            onOpenAlbum={onOpenAlbum}
            onOpenArtist={onOpenArtist}
            onPlayAlbum={onPlayAlbum}
            onCloneTrack={onCloneTrack}
            onCloneAlbum={onCloneAlbum}
            onCloneArtist={onCloneArtist}
            onEditAlbum={onEditAlbum}
            userPubkey={userPubkey}
            audioSettings={audioSettings}
            onPinTrack={onPinTrack}
            onViewMetadata={onViewMetadata}
            musicalProfile={musicalProfile}
            libraryPresence={libraryPresence}
          />
        )}
      </div>
    </div>
  );
});

export default PlaylistDetails;
