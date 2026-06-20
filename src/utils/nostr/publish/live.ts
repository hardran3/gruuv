/**
 * Nostr live station publishing (playback state, station playlists, chat).
 * Kind 32401 - Live Room Station Playlist
 * Kind 32402 - Live Room Playback State
 * Kind 22402 - Live Room Chat Message
 */
import { hexToBytes } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track } from '../../../types';
import type { NostrBlossomManager } from '../index';

export async function publishStationPlaylist(
  core: NostrBlossomManager,
  queue: Track[],
  title: string,
  roomId: string
): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  const buildTags = () => [
    ['d', roomId],
    ['t', 'gruuv-live-room'],
    ['title', title]
  ];
  
  const content = JSON.stringify(queue.map(t => ({
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    url: t.url,
    sha256: t.sha256,
    image: t.image,
    duration: t.duration,
    pubkey: t.pubkey
  })));

  let signedEvent: any = null;
  const rawEvent = {
    kind: 32401,
    created_at: timestamp,
    content,
    tags: buildTags()
  };

  if (core.activeProfile?.privkey) {
    signedEvent = finalizeEvent(rawEvent, hexToBytes(core.activeProfile.privkey));
  } else if (core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    signedEvent = await (window as any).nostr.signEvent(rawEvent);
  }

  if (signedEvent) return core.publishWithConfirmation(signedEvent);
  throw new Error('Unable to sign playlist event');
}

export async function publishPlaybackState(
  core: NostrBlossomManager,
  track: Track | null,
  pos: number,
  status: 'PLAYING' | 'PAUSED',
  roomId: string
): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  const content = JSON.stringify({
    sha256: track?.sha256 || track?.id,
    position: pos,
    status,
    createdAt: timestamp
  });

  const rawEvent = {
    kind: 32402,
    created_at: timestamp,
    content,
    tags: [['d', roomId], ['t', 'gruuv-live-room']]
  };

  let signedEvent: any = null;
  if (core.activeProfile?.privkey) {
    signedEvent = finalizeEvent(rawEvent, hexToBytes(core.activeProfile.privkey));
  } else if (core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    signedEvent = await (window as any).nostr.signEvent(rawEvent);
  }

  if (signedEvent) {
    core.broadcastEvent(signedEvent);
    return signedEvent;
  }
}

export async function publishChatMessage(
  core: NostrBlossomManager,
  msg: string,
  roomId: string
): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  const rawEvent = {
    kind: 22402,
    created_at: timestamp,
    content: msg,
    tags: [['d', roomId], ['t', 'gruuv-live-room']]
  };

  let signedEvent: any = null;
  if (core.activeProfile?.privkey) {
    signedEvent = finalizeEvent(rawEvent, hexToBytes(core.activeProfile.privkey));
  } else if (core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    signedEvent = await (window as any).nostr.signEvent(rawEvent);
  }

  if (signedEvent) {
    core.broadcastEvent(signedEvent);
    return signedEvent;
  }
}
