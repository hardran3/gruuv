/**
 * Nostr live station publishing (playback state, station playlists).
 * Kind 32401 - Live Playback State
 * Kind 30004 - Station / Curated Sets
 */
import { hexToBytes } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track, PublishReport } from '../../../types';
import type { NostrBlossomManager } from '../index';

export async function publishPlaybackState(
  core: NostrBlossomManager,
  queue: Track[],
  currentTrack: Track | null,
  position: number,
  status: 'PLAYING' | 'PAUSED'
): Promise<PublishReport | null> {
  const timestamp = Math.floor(Date.now() / 1000);
  const pubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!pubkey) return null;

  const queueRefs = queue.map(t => {
    if (t.dTag && t.pubkey) return `36787:${t.pubkey}:${t.dTag}`;
    return t.sha256 || t.id;
  });

  const buildRawEvent = (pk: string) => {
    const tags: string[][] = [
      ['d', pk], ['status', status], ['position', String(Math.round(position))],
      ...queueRefs.map(ref => ['track', ref])
    ];
    if (currentTrack) {
      tags.push(['current', currentTrack.dTag ? `36787:${currentTrack.pubkey}:${currentTrack.dTag}` : (currentTrack.sha256 || currentTrack.id)]);
      tags.push(['alt', `Now Playing: ${currentTrack.title} by ${currentTrack.artist}`]);
    }
    return { kind: 32401, created_at: timestamp, content: '', pubkey: pk, tags };
  };

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pk));
    } catch (err) {
      console.warn('Playback state sign rejected or failed via extension. Trying local...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), hexToBytes(core.activeProfile.privkey));
    } catch (err) {
      console.error('Local playback state signing failed:', err);
    }
  }

  if (signedEvent) return await core.publishWithConfirmation(signedEvent);
  return null;
}

export async function publishStationPlaylist(
  core: NostrBlossomManager,
  name: string,
  description: string,
  tracks: Track[],
  tags?: string[]
): Promise<PublishReport | null> {
  const timestamp = Math.floor(Date.now() / 1000);
  const pubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!pubkey) return null;

  const dTag = `station-${name.toLowerCase().replace(/\s+/g, '-')}`;
  const buildRawEvent = (pk: string) => {
    const eventTags: string[][] = [
      ['d', dTag], ['name', name], ['description', description],
      ['t', 'gruuv'], ['t', 'station']
    ];
    if (tags) tags.forEach(t => eventTags.push(['t', t]));
    tracks.forEach(track => {
      if (track.dTag && track.pubkey) eventTags.push(['a', `36787:${track.pubkey}:${track.dTag}`]);
    });
    return { kind: 30004, created_at: timestamp, content: description, pubkey: pk, tags: eventTags };
  };

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pk));
    } catch (err) {
      console.warn('Station playlist sign rejected or failed via extension. Trying local...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), hexToBytes(core.activeProfile.privkey));
    } catch (err) {
      console.error('Local station playlist signing failed:', err);
    }
  }

  if (signedEvent) return await core.publishWithConfirmation(signedEvent);
  return null;
}
