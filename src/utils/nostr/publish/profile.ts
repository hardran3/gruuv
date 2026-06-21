/**
 * Nostr profile and community list publication.
 */
import { hexToBytes } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { NostrProfile, MusicalProfile } from '../../../types';
import type { NostrBlossomManager } from '../index';

export async function publishMusicalProfile(core: NostrBlossomManager, profile: MusicalProfile): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  let signedEvent: any = null;

  const buildTags = () => {
    const tags: string[][] = [
      ['d', 'gruuv-profile'],
      ['title', 'Musical Profile'],
      ['t', 'gruuv']
    ];
    
    profile.pinnedTracks.forEach(id => {
      tags.push(['a', id]); 
    });

    profile.pinnedAlbums.forEach(album => {
      tags.push(['album', album.title, album.artist]);
    });

    profile.pinnedArtists.forEach(artist => {
      tags.push(['artist', artist]);
    });

    profile.pinnedPlaylists.forEach(dTag => {
      tags.push(['playlist', dTag]);
    });

    return tags;
  };

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();

      const rawEvent = {
        kind: 30004,
        created_at: timestamp,
        content: '',
        pubkey,
        tags: buildTags()
      };

      signedEvent = await ext.signEvent(rawEvent);
    } catch (err) {
      console.warn('Musical profile sign rejected or failed via extension. Trying local signing...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pubkey = core.activeProfile.pubkey;

      const rawEvent = {
        kind: 30004,
        created_at: timestamp,
        content: '',
        pubkey,
        tags: buildTags()
      };

      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local private key musical profile signing failed:', err);
    }
  }

  if (signedEvent) {
    const report = await core.publishWithConfirmation(signedEvent);
    console.log('Musical profile broadcast report:', report);
    
    core.lastMusicalProfileUpdate = timestamp;
    core.musicalProfile = profile;
    localStorage.setItem(`gruuv_musical_profile_${core.activePubkey}`, JSON.stringify(profile));
    if (core.onMusicalProfileCallback) {
      core.onMusicalProfileCallback(profile);
    }
    
    return signedEvent;
  } else {
    throw new Error('Unable to sign musical profile event. No private key or extension found.');
  }
}

export async function publishCommunityList(core: NostrBlossomManager, pubkeys: string[]): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  let signedEvent: any = null;

  const buildTags = () => {
    const tags: string[][] = [
      ['d', 'gruuv community'],
      ['title', 'Gruuv Community'],
      ['description', 'People followed on Gruuv'],
      ['t', 'gruuv']
    ];
    pubkeys.forEach(pk => {
      tags.push(['p', pk]);
    });
    return tags;
  };

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();

      const rawEvent = {
        kind: 30000,
        created_at: timestamp,
        content: '',
        pubkey,
        tags: buildTags()
      };

      signedEvent = await ext.signEvent(rawEvent);
    } catch (err) {
      console.warn('Community list sign rejected or failed via extension. Trying local signing...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pubkey = core.activeProfile.pubkey;

      const rawEvent = {
        kind: 30000,
        created_at: timestamp,
        content: '',
        pubkey,
        tags: buildTags()
      };

      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local private key community list signing failed:', err);
    }
  }

  if (signedEvent) {
    const report = await core.publishWithConfirmation(signedEvent);
    console.log('Community list broadcast report:', report);
    return signedEvent;
  } else {
    throw new Error('Unable to sign community list event. No private key or extension found.');
  }
}

export async function toggleFollowUser(core: NostrBlossomManager, targetPubkey: string): Promise<string[]> {
  if (!core.activePubkey) {
    throw new Error('User must be logged in to follow/unfollow');
  }
  const newList = core.communityList.includes(targetPubkey)
    ? core.communityList.filter(pk => pk !== targetPubkey)
    : [...core.communityList, targetPubkey];

  await publishCommunityList(core, newList);

  core.communityList = newList;
  localStorage.setItem(`gruuv_community_list_${core.activePubkey}`, JSON.stringify(newList));

  if (core.onCommunityListCallback) {
    core.onCommunityListCallback(newList);
  }

  return newList;
}

export async function updateProfile(core: NostrBlossomManager, profile: NostrProfile): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  const pubkey = profile.pubkey;
  if (!pubkey) return null;

  const buildRawEvent = (pk: string) => {
    const content = {
      name: profile.name,
      about: profile.about,
      picture: profile.picture,
      banner: profile.banner,
      lud16: profile.lud16,
      display_name: profile.name
    };

    return {
      kind: 0,
      created_at: timestamp,
      content: JSON.stringify(content),
      pubkey: pk,
      tags: []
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
      console.warn('Profile update via extension failed or was rejected.', err);
    }
  }

  if (!signedEvent && profile.privkey) {
    try {
      const skBytes = hexToBytes(profile.privkey);
      const pk = profile.pubkey;
      const rawEvent = buildRawEvent(pk);
      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local profile signing failed:', err);
    }
  }

  if (signedEvent) {
    console.log('Publishing Kind 0 profile update...', signedEvent.id);
    return await core.publishWithConfirmation(signedEvent);
  }
  
  return null;
}

export async function publishRelayList(core: NostrBlossomManager, relays: string[]): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  
  const buildRawEvent = (pk: string) => {
    const tags = relays.map(url => ['r', url]);
    return {
      kind: 10002,
      created_at: timestamp,
      content: '',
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
      console.warn('Relay list update via extension failed or was rejected.', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pk = core.activeProfile.pubkey;
      const rawEvent = buildRawEvent(pk);
      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local relay list signing failed:', err);
    }
  }

  if (signedEvent) {
    console.log('Publishing Kind 10002 relay list update...', signedEvent.id);
    const report = await core.publishWithConfirmation(signedEvent);
    
    if (core.activePubkey === signedEvent.pubkey) {
      core.lastRelayListUpdate = timestamp;
      core.outboxRelays = Array.from(new Set(relays));
      if (core.activeProfile) {
        core.activeProfile.outboxRelays = core.outboxRelays;
        localStorage.setItem('gruuv_active_profile', JSON.stringify(core.activeProfile));
      }
    }
    
    return report;
  }
  
  throw new Error('Unable to sign relay list event. No private key or extension found.');
}

export async function publishBlossomList(core: NostrBlossomManager, servers: string[]): Promise<any> {
  const timestamp = Math.floor(Date.now() / 1000);
  
  const buildRawEvent = (pk: string) => {
    const tags = servers.map(url => ['server', url]);
    return {
      kind: 10063,
      created_at: timestamp,
      content: '',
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
      console.warn('Blossom list update via extension failed or was rejected.', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pk = core.activeProfile.pubkey;
      const rawEvent = buildRawEvent(pk);
      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local blossom list signing failed:', err);
    }
  }

  if (signedEvent) {
    console.log('Publishing Kind 10063 blossom list update...', signedEvent.id);
    const report = await core.publishWithConfirmation(signedEvent);
    
    if (core.activePubkey === signedEvent.pubkey) {
      core.lastBlossomListUpdate = timestamp;
    }
    
    return report;
  }
  
  throw new Error('Unable to sign Blossom list event. No private key or extension found.');
}
