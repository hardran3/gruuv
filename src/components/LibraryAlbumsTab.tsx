/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import AlbumCard from './AlbumCard';
import { AlbumGroup } from '../utils/grouping';
import { Track } from '../types';

interface LibraryAlbumsTabProps {
  albums: AlbumGroup[];
  onPlayAlbum?: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track | Track[]) => void;
  onOpenAlbum: (album: string, artist: string, year: string | null) => void;
  onCloneAlbum?: (tracks: Track[], albumName: string, albumArtist: string) => void;
  onCloneArtist?: (tracks: Track[], artistName: string) => void;
  onEditAlbum?: (albumName: string, albumArtist: string, exactTracks?: Track[]) => void;
  onBroadcastAlbum?: (albumName: string, albumArtist: string) => Promise<void>;
  userPubkey?: string;
  isOtherUser?: boolean;
  onPinAlbum?: (title: string, artist: string) => void;
  localMusicalProfile?: any;
  onViewMetadata?: (track: Track) => void;
  libraryPresence?: Set<string>;
  communityPresence?: Set<string>;
}

export default function LibraryAlbumsTab({
  albums,
  onPlayAlbum,
  onAddToQueue,
  onOpenAlbum,
  onCloneAlbum,
  onCloneArtist,
  onEditAlbum,
  onBroadcastAlbum,
  userPubkey,
  isOtherUser,
  onPinAlbum,
  localMusicalProfile,
  onViewMetadata,
  libraryPresence,
  communityPresence
}: LibraryAlbumsTabProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
      {albums.map((album, idx) => (
        <AlbumCard
          key={`${album.name}-${album.artist}-${idx}`}
          album={album}
          onPlay={onPlayAlbum || (() => {})}
          onQueue={onAddToQueue}
          onOpen={onOpenAlbum}
          onClone={onCloneAlbum}
          onCloneArtist={onCloneArtist}
          onEdit={onEditAlbum}
          onBroadcast={onBroadcastAlbum}
          userPubkey={userPubkey}
          isOtherUser={isOtherUser}
          onPinAlbum={onPinAlbum}
          isPinned={localMusicalProfile?.pinnedAlbums.some((pa: any) => pa.title === album.name && pa.artist === album.artist)}
          onViewMetadata={onViewMetadata}
          libraryPresence={libraryPresence}
          communityPresence={communityPresence}
        />
      ))}
    </div>
  );
}
