/**
 * Nostr social interaction publishing (likes, comments, zaps, user status).
 */
import { hexToBytes, _localTracks, _localComments, _localZaps } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track, NostrProfile, PublishReport, Comment, Zap } from '../../../types';
import type { NostrBlossomManager } from '../index';

export function getComments(trackId: string): Comment[] {
  return _localComments[trackId] || [];
}

export async function addComment(core: NostrBlossomManager, trackId: string, content: string, profile: NostrProfile): Promise<Comment> {
  const comment: Comment = {
    id: 'cmt-' + Math.random().toString(36).substr(2, 9),
    pubkey: profile.pubkey,
    authorName: profile.name,
    authorPicture: profile.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${profile.name}`,
    content,
    createdAt: Math.floor(Date.now() / 1000)
  };

  if (!_localComments[trackId]) {
    _localComments[trackId] = [];
  }
  _localComments[trackId].push(comment);

  const track = _localTracks.find(t => t.id === trackId);
  if (track) {
    track.commentsCount += 1;
  }

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();
      const rawEvent = {
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        content: `${content}\n\nRe: #${trackId}`,
        pubkey,
        tags: [
          ['e', trackId, '', 'mention'],
          ['t', 'music-review']
        ]
      };
      const signedEvent = await ext.signEvent(rawEvent);
      await core.publishWithConfirmation(signedEvent);
    } catch (e) {}
  }

  return comment;
}

export async function zapArtist(core: NostrBlossomManager, trackId: string, amount: number, commentText: string, profile: NostrProfile): Promise<Zap> {
  const zap: Zap = {
    id: 'zap-' + Math.random().toString(36).substr(2, 9),
    pubkey: profile.pubkey,
    senderName: profile.name,
    amount,
    comment: commentText,
    createdAt: Math.floor(Date.now() / 1000)
  };

  if (!_localZaps[trackId]) {
    _localZaps[trackId] = [];
  }
  _localZaps[trackId].push(zap);

  const track = _localTracks.find(t => t.id === trackId);
  if (track) {
    track.zapsCount += amount;
  }

  return zap;
}

export function getZaps(trackId: string): Zap[] {
  return _localZaps[trackId] || [];
}

export async function likeTrack(core: NostrBlossomManager, track: Track): Promise<number> {
  if (track.userLiked) return track.likesCount;

  track.likesCount += 1;
  track.userLiked = true;

  // Add it to _localTracks if not already there so local cache lookups succeed
  const exists = _localTracks.find(t => t.id === track.id);
  if (!exists) {
    _localTracks.push(track);
  }

  const buildTags = () => {
    if (track.eventKind === 36787 && track.dTag) {
      return [
        ['a', `36787:${track.pubkey}:${track.dTag}`],
        ['k', '36787'],
        ['p', track.pubkey]
      ];
    } else {
      return [
        ['e', track.id],
        ['k', '1063'],
        ['p', track.pubkey]
      ];
    }
  };

  let signedEvent: any = null;

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();
      const rawEvent = {
        kind: 7,
        created_at: Math.floor(Date.now() / 1000),
        content: '🤙',
        pubkey,
        tags: buildTags()
      };
      signedEvent = await ext.signEvent(rawEvent);
    } catch (e) {
      console.warn('Like signing rejected or failed via extension. Trying local...', e);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pubkey = core.activeProfile.pubkey;
      const rawEvent = {
        kind: 7,
        created_at: Math.floor(Date.now() / 1000),
        content: '🤙',
        pubkey,
        tags: buildTags()
      };
      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (e) {
      console.error('Local like signing failed:', e);
    }
  }

  if (signedEvent) {
    core.recentlyPublishedIds.add(signedEvent.id);
    const likedEventIds = new Set(track.likedEventIds || []);
    likedEventIds.add(signedEvent.id);
    track.likedEventIds = Array.from(likedEventIds);
    track.likesCount = likedEventIds.size;
    
    await core.publishWithConfirmation(signedEvent);
  }

  if (core.onTrackCallback) {
    core.onTrackCallback(track);
  }

  return track.likesCount;
}

export async function publishUserStatus(core: NostrBlossomManager, track: Track | null, expiration?: number): Promise<PublishReport | null> {
  const timestamp = Math.floor(Date.now() / 1000);
  const pubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!pubkey) return null;

  const hasConnection = core.wsClients.some((ws: WebSocket | null) => ws && ws.readyState === WebSocket.OPEN);
  if (!hasConnection) {
    console.log('No active connections for status update. Queuing for later...');
    core.pendingStatusUpdate = { track, expiration };
    return null;
  }

  const buildRawEvent = (pk: string) => {
    const tags: string[][] = [
      ['d', 'music'],
      ['t', 'music'],
      ['t', 'gruuv']
    ];
    
    if (track) {
      tags.push(['title', track.title]);
      tags.push(['artist', track.artist]);
      if (track.image) tags.push(['image', track.image]);

      if (track.pubkey && track.dTag) {
        tags.push(['a', `36787:${track.pubkey}:${track.dTag}`]);
      } else {
        tags.push(['e', track.id]);
      }
      
      if (track.url.startsWith('http')) {
        tags.push(['r', track.url]);
      }

      if (expiration) {
        tags.push(['expiration', String(expiration)]);
      }

      tags.push(['alt', `Now playing: ${track.title} by ${track.artist} on Gruuv`]);
    } else {
      tags.push(['alt', 'Music stopped']);
    }

    return {
      kind: 30315,
      created_at: timestamp,
      content: track ? `${track.title} - ${track.artist}` : '',
      pubkey: pk,
      tags
    };
  };

  let signedEvent: any = null;

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      const rawEvent = buildRawEvent(pk);
      signedEvent = await ext.signEvent(rawEvent);
    } catch (err) {
      console.warn('Status broadcast via extension failed or was rejected.', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pk = core.activeProfile.pubkey;
      const rawEvent = buildRawEvent(pk);
      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local status signing failed:', err);
    }
  }

  if (signedEvent) {
    console.log(`Publishing Kind 30315 status (${track ? 'Now Playing' : 'Cleared'})...`, signedEvent.id);
    return await core.publishWithConfirmation(signedEvent);
  }
  
  return null;
}
