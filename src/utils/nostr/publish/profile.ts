/**
 * Nostr profile and social graph publishing (musical profile, user metadata, follow lists).
 */
import { hexToBytes } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { NostrProfile, MusicalProfile } from '../../../types';
import type { NostrBlossomManager } from '../index';

export async function publishMusicalProfile(core: NostrBlossomManager, profile: MusicalProfile): Promise<void> {
  core.musicalProfile = profile;
  const timestamp = Math.floor(Date.now() / 1000);
  const pubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!pubkey) return;

  const tags: string[][] = [['d', 'gruuv-profile']];
  profile.pinnedTracks.forEach(trackId => tags.push(['track', trackId]));
  profile.pinnedAlbums.forEach(album => tags.push(['album', album.title, album.artist]));
  profile.pinnedArtists.forEach(artist => tags.push(['artist', artist]));
  profile.pinnedPlaylists.forEach(playlistId => tags.push(['playlist', playlistId]));

  const buildRawEvent = (pk: string) => ({ kind: 30000, created_at: timestamp, content: '{}', pubkey: pk, tags });

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pk));
    } catch (err) {
      console.warn('Musical profile sign rejected or failed via extension. Trying local...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), hexToBytes(core.activeProfile.privkey));
    } catch (err) {
      console.error('Local musical profile signing failed:', err);
    }
  }

  if (signedEvent) await core.publishWithConfirmation(signedEvent);
}

export async function updateProfile(core: NostrBlossomManager, updatedProfile: Partial<NostrProfile>): Promise<void> {
  const timestamp = Math.floor(Date.now() / 1000);
  const currentProfile = core.activeProfile;
  if (!currentProfile?.pubkey) return;

  const content = JSON.stringify({
    name: updatedProfile.name ?? currentProfile.name,
    about: updatedProfile.about ?? currentProfile.about,
    picture: updatedProfile.picture ?? currentProfile.picture,
  });

  const buildRawEvent = (pk: string) => ({ kind: 0, created_at: timestamp, content, pubkey: pk, tags: [] });

  let signedEvent: any = null;
  if (!currentProfile.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pk));
    } catch (err) {
      console.warn('Profile update rejected or failed via extension.', err);
    }
  }

  if (!signedEvent && currentProfile.privkey) {
    try {
      signedEvent = finalizeEvent(buildRawEvent(currentProfile.pubkey), hexToBytes(currentProfile.privkey));
    } catch (err) {
      console.error('Local profile update signing failed:', err);
    }
  }

  if (signedEvent) await core.publishWithConfirmation(signedEvent);
}

export async function publishCommunityList(core: NostrBlossomManager, pubkeys: string[]): Promise<void> {
  const timestamp = Math.floor(Date.now() / 1000);
  const userPubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!userPubkey) return;

  const tags: string[][] = pubkeys.map(pk => ['p', pk]);
  const buildRawEvent = (pk: string) => ({ kind: 30000, created_at: timestamp, content: '', pubkey: pk, tags: [['d', 'gruuv-community'], ...tags] });

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pk));
    } catch (err) {
      console.warn('Community list sign rejected or failed via extension. Trying local...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), hexToBytes(core.activeProfile.privkey));
    } catch (err) {
      console.error('Local community list signing failed:', err);
    }
  }

  if (signedEvent) await core.publishWithConfirmation(signedEvent);
}

export async function toggleFollowUser(core: NostrBlossomManager, targetPubkey: string): Promise<string[]> {
  const userPubkey = core.activeProfile?.pubkey || core.activePubkey;
  if (!userPubkey) throw new Error('No active user profile found for follow action.');

  const currentFollows: string[] = (core as any).communityPubkeys || [];
  const isFollowing = currentFollows.includes(targetPubkey);
  const newFollowList = isFollowing
    ? currentFollows.filter(pk => pk !== targetPubkey)
    : [...currentFollows, targetPubkey];

  (core as any).communityPubkeys = newFollowList;

  await publishCommunityList(core, newFollowList);
  return newFollowList;
}

export async function publishChatMessage(core: NostrBlossomManager, content: string, roomId: string): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);

  const buildRawEvent = (pk: string) => ({
    kind: 9, created_at: timestamp, content, pubkey: pk,
    tags: [['subject', roomId], ['t', 'gruuv-chat'], ['t', `room:${roomId}`]]
  });

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pk = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pk));
    } catch (err) {
      console.warn('Chat message sign rejected or failed via extension. Trying local...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), hexToBytes(core.activeProfile.privkey));
    } catch (err) {
      console.error('Local chat message signing failed:', err);
    }
  }

  if (signedEvent) {
    await core.publishWithConfirmation(signedEvent);
    return signedEvent;
  }
  return null;
}
