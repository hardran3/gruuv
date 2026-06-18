/**
 * Nostr playlist publishing functions (Kind 34139).
 */
import { hexToBytes, _localPlaylists } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track, Playlist } from '../../../types';
import type { NostrBlossomManager } from '../index';
import { sanitizeArtworkUrl } from '../constants';

export async function publishPlaylist(core: NostrBlossomManager, playlist: Playlist, tracks?: Track[]): Promise<Playlist> {
  const timestamp = Math.floor(Date.now() / 1000);
  let signedEvent: any = null;
  const dTagValue = playlist.dTag || `playlist-${Math.random().toString(36).substr(2, 5)}`;

  playlist.image = sanitizeArtworkUrl(playlist.image);

  const tracksMap = new Map<string, Track>();
  if (tracks) {
    tracks.forEach(t => {
      if (t.sha256) tracksMap.set(t.sha256, t);
      if (t.dTag && t.pubkey) tracksMap.set(`36787:${t.pubkey}:${t.dTag}`, t);
      tracksMap.set(t.id, t);
    });
  }

  const buildTags = () => {
    const tags: string[][] = [
      ['d', dTagValue], ['title', playlist.title], ['description', playlist.description],
      ['alt', playlist.alt || `Playlist: ${playlist.title}`], ['t', 'gruuv']
    ];
    if (playlist.image) tags.push(['image', playlist.image]);
    playlist.trackIds.forEach(identifier => {
      if (identifier.startsWith('36787:')) {
        tags.push(['a', identifier]);
      } else {
        const track = tracksMap.get(identifier);
        if (track && track.dTag && track.pubkey) tags.push(['a', `36787:${track.pubkey}:${track.dTag}`]);
      }
    });
    return tags;
  };

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();
      signedEvent = await ext.signEvent({ kind: 34139, created_at: timestamp, content: playlist.description, pubkey, tags: buildTags() });
    } catch (err) {
      console.warn('Playlist sign rejected or failed via extension. Trying local signing...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      signedEvent = finalizeEvent({ kind: 34139, created_at: timestamp, content: playlist.description, tags: buildTags() } as any, skBytes);
    } catch (err) {
      console.error('Local private key playlist signing failed:', err);
    }
  }

  if (signedEvent) {
    await core.publishWithConfirmation(signedEvent);
    playlist.id = dTagValue;
    playlist.creator = signedEvent.pubkey;
    playlist.isPublic = true;
    playlist.dTag = dTagValue;
    const index = _localPlaylists.findIndex(p => p.id === playlist.id);
    if (index !== -1) _localPlaylists[index] = playlist;
    else _localPlaylists.push(playlist);
    return playlist;
  }

  playlist.id = playlist.id || `local-plist-${Math.random().toString(36).substr(2, 9)}`;
  const index = _localPlaylists.findIndex(p => p.id === playlist.id);
  if (index !== -1) _localPlaylists[index] = playlist;
  else _localPlaylists.push(playlist);
  return playlist;
}

export async function deletePlaylist(core: NostrBlossomManager, playlist: Playlist): Promise<boolean> {
  const timestamp = Math.floor(Date.now() / 1000);
  const dTag = playlist.dTag || playlist.id;
  let signedDeleteEvent: any = null;
  let signedTombstoneEvent: any = null;
  let pubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!pubkey) return false;

  const deleteTags = [['a', `34139:${pubkey}:${dTag}`]];
  if (playlist.eventId) deleteTags.push(['e', playlist.eventId]);

  const tombstoneTags = [
    ['d', dTag], ['title', playlist.title], ['description', playlist.description],
    ['alt', `Deleted Playlist: ${playlist.title}`], ['deleted'], ['t', 'gruuv']
  ];

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      pubkey = await ext.getPublicKey();
      signedDeleteEvent = await ext.signEvent({ kind: 5, created_at: timestamp, content: 'Deleted playlist', pubkey, tags: deleteTags });
      signedTombstoneEvent = await ext.signEvent({ kind: 34139, created_at: timestamp + 1, content: 'Playlist removed from library', pubkey, tags: tombstoneTags });
    } catch (err) {
      console.warn('Playlist deletion sign rejected via extension. Trying local signing...', err);
    }
  }

  if (!signedDeleteEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      signedDeleteEvent = finalizeEvent({ kind: 5, created_at: timestamp, content: 'Deleted playlist', tags: deleteTags } as any, skBytes);
      signedTombstoneEvent = finalizeEvent({ kind: 34139, created_at: timestamp + 1, content: 'Playlist removed from library', tags: tombstoneTags } as any, skBytes);
    } catch (err) {
      console.error('Local private key playlist deletion signing failed:', err);
    }
  }

  if (signedDeleteEvent || signedTombstoneEvent) {
    if (signedDeleteEvent) await core.publishWithConfirmation(signedDeleteEvent);
    if (signedTombstoneEvent) await core.publishWithConfirmation(signedTombstoneEvent);
    const index = _localPlaylists.findIndex(p => p.id === dTag);
    if (index !== -1) _localPlaylists[index] = { ...playlist, deleted: true, createdAt: timestamp + 1 };
    return true;
  }
  return false;
}

export async function clonePlaylistToLibrary(
  core: NostrBlossomManager,
  playlist: Playlist,
  allTracks: Track[],
  profile: { pubkey: string; name: string; privkey?: string }
): Promise<Playlist> {
  const playlistTracks = playlist.trackIds
    .map(id => {
      if (id.startsWith('36787:')) {
        const parts = id.split(':');
        return allTracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1]);
      }
      const found = allTracks.find(t => t.sha256 === id && !t.deleted);
      if (found) return found;
      return allTracks.find(t => t.id === id && !t.deleted);
    })
    .filter((t): t is Track => !!t);

  const newTrackIds: string[] = [];
  for (const track of playlistTracks) {
    if (track.pubkey !== profile.pubkey) {
      const clonedTrack = await core.cloneTrackToLibrary(track, profile as any);
      newTrackIds.push(`36787:${clonedTrack.pubkey}:${clonedTrack.dTag}`);
      await core.sleep(1500);
    } else {
      newTrackIds.push(`36787:${track.pubkey}:${track.dTag}`);
    }
  }

  const newPlaylist: Playlist = {
    id: `local-plist-${Math.random().toString(36).substr(2, 9)}`,
    title: playlist.title, description: playlist.description, image: playlist.image,
    trackIds: newTrackIds, creator: profile.pubkey, creatorName: profile.name,
    createdAt: Math.floor(Date.now() / 1000), isPublic: false
  };
  return publishPlaylist(core, newPlaylist, allTracks);
}
