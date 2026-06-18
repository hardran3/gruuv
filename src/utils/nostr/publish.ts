import { hexToBytes, sanitizeArtworkUrl, _localTracks, _localPlaylists, _localComments, _localZaps } from './constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track, Playlist, NostrProfile, PublishReport, UploadReport, MusicalProfile, Comment, Zap } from '../../types';
import type { NostrBlossomManager } from './index';

export class PublishManager {
  private mirroredImages = new Set<string>();

  constructor(private core: NostrBlossomManager) {}

  public async publishMusicalProfile(profile: MusicalProfile): Promise<any> {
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

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;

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
      const report = await this.core.publishWithConfirmation(signedEvent);
      console.log('Musical profile broadcast report:', report);
      
      this.core.lastMusicalProfileUpdate = timestamp;
      this.core.musicalProfile = profile;
      localStorage.setItem(`gruuv_musical_profile_${this.core.activePubkey}`, JSON.stringify(profile));
      if (this.core.onMusicalProfileCallback) {
        this.core.onMusicalProfileCallback(profile);
      }
      
      return signedEvent;
    } else {
      throw new Error('Unable to sign musical profile event. No private key or extension found.');
    }
  }

  public async publishCommunityList(pubkeys: string[]): Promise<any> {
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

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;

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
      const report = await this.core.publishWithConfirmation(signedEvent);
      console.log('Community list broadcast report:', report);
      return signedEvent;
    } else {
      throw new Error('Unable to sign community list event. No private key or extension found.');
    }
  }

  public async toggleFollowUser(targetPubkey: string): Promise<string[]> {
    if (!this.core.activePubkey) {
      throw new Error('User must be logged in to follow/unfollow');
    }
    const newList = this.core.communityList.includes(targetPubkey)
      ? this.core.communityList.filter(pk => pk !== targetPubkey)
      : [...this.core.communityList, targetPubkey];

    await this.publishCommunityList(newList);

    this.core.communityList = newList;
    localStorage.setItem(`gruuv_community_list_${this.core.activePubkey}`, JSON.stringify(newList));

    if (this.core.onCommunityListCallback) {
      this.core.onCommunityListCallback(newList);
    }

    return newList;
  }

  public async deleteEvent(eventId: string, reason: string = 'User deleted'): Promise<void> {
    const timestamp = Math.floor(Date.now() / 1000);
    let signedEvent: any = null;

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = {
          kind: 5,
          created_at: timestamp,
          content: reason,
          pubkey,
          tags: [['e', eventId]]
        };
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Real Nostr deletion failed or rejected by user.', err);
      }
    }

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;
        const rawEvent = {
          kind: 5,
          created_at: timestamp,
          content: reason,
          pubkey,
          tags: [['e', eventId]]
        };
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Failed to sign deletion event locally:', err);
      }
    }

    if (signedEvent) {
      await this.core.publishWithConfirmation(signedEvent);
    }
  }

  public async updateTrack(
    oldTrack: Track,
    trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'>,
    authorProfile: { pubkey: string; name: string }
  ): Promise<Track> {
    if (oldTrack.eventKind === 1063) {
      await this.deleteEvent(oldTrack.id, 'Updating metadata');
    }
    const cloneData = {
      ...trackData,
      fallbackUrls: oldTrack.fallbackUrls
    };
    return this.publishTrack({ ...cloneData, dTag: oldTrack.dTag }, authorProfile, undefined, undefined, true);
  }

  public async softDeleteTrack(
    track: Track
  ): Promise<Track> {
    const timestamp = Math.floor(Date.now() / 1000);
    const dTag = track.dTag || `track-${Math.random().toString(36).substr(2, 9)}`;

    const trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'> = {
      title: track.title,
      artist: track.artist,
      album: track.album,
      url: track.url,
      duration: track.duration,
      size: track.size,
      image: track.image,
      sha256: track.sha256,
      year: track.year,
      genre: track.genre,
      trackNumber: track.trackNumber,
      discNumber: track.discNumber,
      dTag: dTag,
      deleted: true
    };

    let signedEvent: any = null;

    const buildRawEvent = (pubkey: string) => {
      const raw: any = {
        kind: 36787,
        created_at: timestamp,
        content: `Track removed from library - ${track.title} by ${track.artist}`,
        pubkey,
        tags: [
          ['d', dTag],
          ['url', track.url],
          ['title', track.title],
          ['artist', track.artist],
          ['album', track.album],
          ['duration', String(track.duration)],
          ['size', String(track.size)],
          ['deleted'],
          ['t', 'gruuv']
        ]
      };
      
      if (track.image) raw.tags.push(['image', track.image]);
      if (track.sha256) raw.tags.push(['x', track.sha256]);
      if (track.year) raw.tags.push(['released', `${track.year}-01-01`]);
      if (track.trackNumber) raw.tags.push(['track_number', track.trackNumber]);
      if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') {
        raw.tags.push(['disc_number', track.discNumber]);
      }
      if (track.genre) {
        raw.tags.push(['genre', track.genre]);
        raw.tags.push(['t', track.genre.toLowerCase()]);
      }
      
      return raw;
    };

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Extension soft-delete failed. Trying local profile...', err);
      }
    }

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Local soft-delete signing failed:', err);
      }
    }

    if (signedEvent) {
      await this.core.publishWithConfirmation(signedEvent);
      return {
        ...trackData,
        id: signedEvent.id,
        pubkey: signedEvent.pubkey,
        createdAt: timestamp,
        source: 'nostr',
        zapsCount: 0,
        likesCount: 0,
        commentsCount: 0,
        deleted: true
      };
    }

    throw new Error('Failed to sign deletion event.');
  }

  public async publishTrack(
    trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'>,
    authorProfile: { pubkey: string; name: string },
    uploadReport?: UploadReport,
    tempPrivKey?: string,
    skipMirror?: boolean
  ): Promise<Track> {
    const timestamp = Math.floor(Date.now() / 1000);
    const eventId = 'ntrk-' + Math.random().toString(36).substr(2, 9) + timestamp;
    const dTag = trackData.dTag || `track-${Math.random().toString(36).substr(2, 9)}`;

    const track: Track = {
      ...trackData,
      image: sanitizeArtworkUrl(trackData.image),
      id: eventId,
      dTag: dTag,
      eventKind: 36787,
      pubkey: authorProfile.pubkey || 'local-user-pubkey',
      createdAt: timestamp,
      source: authorProfile.pubkey ? 'nostr' : 'local',
      zapsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      lastUploadReport: uploadReport
    };

    let signedEvent: any = null;
    const fallbackAudioUrls: string[] = trackData.fallbackUrls ? [...trackData.fallbackUrls] : [];
    const allMirrorResults: Array<{ server: string; status: 'ok' | 'skipped' | 'failed'; message?: string }> = [];

    try {
      let resolvedSha256 = track.sha256;
      if (!resolvedSha256 && track.url) {
        const hex64Match = track.url.match(/\/([0-9a-fA-F]{64})(?:\.[^.]+)?$/i);
        if (hex64Match) {
          resolvedSha256 = hex64Match[1].toLowerCase();
          track.sha256 = resolvedSha256;
        }
      }

      if (!skipMirror) {
        if (track.url && resolvedSha256) {
          const audioResults = await this.core.mirrorToAllBlossomServers(track.url, resolvedSha256, tempPrivKey, track.size);
          allMirrorResults.push(...audioResults);
          
          audioResults.forEach(r => {
            if (r.status === 'ok' || (r.status === 'skipped' && r.message !== 'Source server')) {
              fallbackAudioUrls.push(`${r.server}/${resolvedSha256}`);
            }
          });
        }
        if (track.image && track.image.startsWith('http')) {
          const coverMatch = track.image.match(/([a-f0-9]{64})/i);
          if (coverMatch) {
            const coverHash = coverMatch[1].toLowerCase();
            if (!this.mirroredImages.has(coverHash)) {
              const coverResults = await this.core.mirrorToAllBlossomServers(track.image, coverHash, tempPrivKey);
              coverResults.forEach(r => { r.message = `[cover] ${r.message || r.status}`; });
              allMirrorResults.push(...coverResults);
              this.mirroredImages.add(coverHash);
            } else {
              console.log(`[Publish] Cover image ${coverHash} already mirrored in this session, skipping duplicate mirror.`);
            }
          }
        }
      }
    } catch (e) {
      console.warn('Mirroring error (non-fatal):', e);
    }

    if (track.lastUploadReport && allMirrorResults.length > 0) {
      track.lastUploadReport.mirrorResults = allMirrorResults;
    } else if (uploadReport && allMirrorResults.length > 0) {
      uploadReport.mirrorResults = allMirrorResults;
      track.lastUploadReport = uploadReport;
    }

    const buildRawEvent = (pubkey: string) => {
      const raw: any = {
        kind: 36787,
        created_at: timestamp,
        content: `${track.artist} - ${track.title}`,
        pubkey,
        tags: [
          ['d', dTag],
          ['url', track.url],
          ['title', track.title],
          ['artist', track.artist],
          ['album', track.album],
          ['duration', String(track.duration)],
          ['size', String(track.size)],
          ['alt', `Song: ${track.title} - ${track.artist}`],
          ['t', 'music'],
          ['t', 'gruuv']
        ]
      };
      
      const formatMatch = track.url.match(/\.([^.]+)$/);
      const determinedFormat = track.format || (formatMatch ? formatMatch[1].toLowerCase() : 'mp3');
      raw.tags.push(['format', determinedFormat]);
      
      if (track.albumArtist) raw.tags.push(['albumArtist', track.albumArtist]);
      if (track.mime) raw.tags.push(['m', track.mime]);
      if (track.bitrate) raw.tags.push(['bitrate', track.bitrate]);
      if (track.trackNumber) raw.tags.push(['track_number', track.trackNumber]);
      if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') {
        raw.tags.push(['disc_number', track.discNumber]);
      }
      if (track.genre) {
        raw.tags.push(['genre', track.genre]);
        raw.tags.push(['t', track.genre.toLowerCase()]);
      }
      if (track.image) raw.tags.push(['image', track.image]);
      if (track.sha256) raw.tags.push(['x', track.sha256]);
      if (track.year) raw.tags.push(['released', `${track.year}-01-01`]);

      const getHostOrigin = (urlStr?: string): string | null => {
        if (!urlStr) return null;
        try {
          const parsed = new URL(urlStr);
          const hostLower = parsed.hostname.toLowerCase();
          if (hostLower.includes('blossom.band')) return 'https://blossom.band';
          if (hostLower.includes('azzamo.media')) return 'https://blossom.azzamo.media';
          const parts = parsed.hostname.split('.');
          if (parts.length > 2 && parts[0].length >= 50) {
            parts.shift();
            parsed.hostname = parts.join('.');
          }
          return `${parsed.protocol}//${parsed.host}`;
        } catch {
          return null;
        }
      };

      const sourceOrigin = getHostOrigin(track.url);
      const uniqueFallbacks = Array.from(new Set(fallbackAudioUrls))
        .filter(url => {
          const cleanF = url.replace(/\/+$/, '').toLowerCase();
          const cleanT = track.url.replace(/\/+$/, '').toLowerCase();
          if (cleanF === cleanT) return false;
          
          const fallbackOrigin = getHostOrigin(url);
          if (sourceOrigin && fallbackOrigin && sourceOrigin.toLowerCase().trim() === fallbackOrigin.toLowerCase().trim()) {
            return false;
          }
          
          return true;
        });

      uniqueFallbacks.forEach(url => {
        raw.tags.push(['fallback', url]);
      });

      return raw;
    };

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Real Nostr publish failed or rejected by user. Failing back to local profiles signing...', err);
      }
    }

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Failed to sign file metadata event locally:', err);
      }
    }

    if (signedEvent) {
      const report = await this.core.publishWithConfirmation(signedEvent);
      track.id = dTag;
      track.pubkey = signedEvent.pubkey;
      track.source = 'nostr';
      track.lastPublishReport = report;

      // Suppress relay echo re-ingestion for this event
      const publishedId = signedEvent.id;
      this.core.recentlyPublishedIds.add(publishedId);
      setTimeout(() => this.core.recentlyPublishedIds.delete(publishedId), 30000);

      _localTracks.unshift(track);
      return track;
    }

    _localTracks.unshift(track);
    return track;
  }

  public async publishPlaylist(playlist: Playlist, tracks?: Track[]): Promise<Playlist> {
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
        ['d', dTagValue],
        ['title', playlist.title],
        ['description', playlist.description],
        ['alt', playlist.alt || `Playlist: ${playlist.title}`],
        ['t', 'gruuv']
      ];

      if (playlist.image) {
        tags.push(['image', playlist.image]);
      }

      playlist.trackIds.forEach(identifier => {
        if (identifier.startsWith('36787:')) {
          tags.push(['a', identifier]);
        } else {
          const track = tracksMap.get(identifier);
          if (track && track.dTag && track.pubkey) {
            tags.push(['a', `36787:${track.pubkey}:${track.dTag}`]);
          }
        }
      });

      return tags;
    };

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = {
          kind: 34139,
          created_at: timestamp,
          content: playlist.description,
          pubkey,
          tags: buildTags()
        };
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Playlist sign rejected or failed via extension. Trying local signing...', err);
      }
    }

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;
        const rawEvent = {
          kind: 34139,
          created_at: timestamp,
          content: playlist.description,
          pubkey,
          tags: buildTags()
        };
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Local private key playlist signing failed:', err);
      }
    }

    if (signedEvent) {
      await this.core.publishWithConfirmation(signedEvent);

      playlist.id = dTagValue;
      playlist.creator = signedEvent.pubkey;
      playlist.isPublic = true;
      playlist.dTag = dTagValue;
      
      const index = _localPlaylists.findIndex(p => p.id === playlist.id);
      if (index !== -1) {
        _localPlaylists[index] = playlist;
      } else {
        _localPlaylists.push(playlist);
      }
      return playlist;
    }

    playlist.id = playlist.id || `local-plist-${Math.random().toString(36).substr(2, 9)}`;
    const index = _localPlaylists.findIndex(p => p.id === playlist.id);
    if (index !== -1) {
      _localPlaylists[index] = playlist;
    } else {
      _localPlaylists.push(playlist);
    }
    return playlist;
  }

  public async deletePlaylist(playlist: Playlist): Promise<boolean> {
    const timestamp = Math.floor(Date.now() / 1000);
    const dTag = playlist.dTag || playlist.id;
    let signedDeleteEvent: any = null;
    let signedTombstoneEvent: any = null;
    let pubkey = this.core.activeProfile?.pubkey || this.core.activePubkey;

    if (!pubkey) return false;

    const deleteTags = [
      ['a', `34139:${pubkey}:${dTag}`]
    ];
    if (playlist.eventId) {
      deleteTags.push(['e', playlist.eventId]);
    }

    const tombstoneTags = [
      ['d', dTag],
      ['title', playlist.title],
      ['description', playlist.description],
      ['alt', `Deleted Playlist: ${playlist.title}`],
      ['deleted'],
      ['t', 'gruuv']
    ];

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        pubkey = await ext.getPublicKey();

        const rawDeleteEvent = {
          kind: 5,
          created_at: timestamp,
          content: 'Deleted playlist',
          pubkey,
          tags: deleteTags
        };
        signedDeleteEvent = await ext.signEvent(rawDeleteEvent);

        const rawTombstoneEvent = {
          kind: 34139,
          created_at: timestamp + 1,
          content: 'Playlist removed from library',
          pubkey,
          tags: tombstoneTags
        };
        signedTombstoneEvent = await ext.signEvent(rawTombstoneEvent);
      } catch (err) {
        console.warn('Playlist deletion sign rejected or failed via extension. Trying local signing...', err);
      }
    }

    if (!signedDeleteEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        
        const rawDeleteEvent = {
          kind: 5,
          created_at: timestamp,
          content: 'Deleted playlist',
          pubkey,
          tags: deleteTags
        };
        signedDeleteEvent = finalizeEvent(rawDeleteEvent, skBytes);

        const rawTombstoneEvent = {
          kind: 34139,
          created_at: timestamp + 1,
          content: 'Playlist removed from library',
          pubkey,
          tags: tombstoneTags
        };
        signedTombstoneEvent = finalizeEvent(rawTombstoneEvent, skBytes);
      } catch (err) {
        console.error('Local private key playlist deletion signing failed:', err);
      }
    }

    if (signedDeleteEvent || signedTombstoneEvent) {
      if (signedDeleteEvent) await this.core.publishWithConfirmation(signedDeleteEvent);
      if (signedTombstoneEvent) await this.core.publishWithConfirmation(signedTombstoneEvent);
      
      const index = _localPlaylists.findIndex(p => p.id === dTag);
      if (index !== -1) {
        _localPlaylists[index] = { ...playlist, deleted: true, createdAt: timestamp + 1 };
      }
      return true;
    }
    return false;
  }

  public async publishStationPlaylist(queue: Track[], title: string, roomId: string): Promise<any> {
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

    if (this.core.activeProfile?.privkey) {
      signedEvent = finalizeEvent(rawEvent, hexToBytes(this.core.activeProfile.privkey));
    } else if (this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      signedEvent = await (window as any).nostr.signEvent(rawEvent);
    }

    if (signedEvent) return this.core.publishWithConfirmation(signedEvent);
    throw new Error('Unable to sign playlist event');
  }

  public async publishPlaybackState(track: Track | null, pos: number, status: 'PLAYING' | 'PAUSED', roomId: string): Promise<any> {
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
    if (this.core.activeProfile?.privkey) {
      signedEvent = finalizeEvent(rawEvent, hexToBytes(this.core.activeProfile.privkey));
    } else if (this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      signedEvent = await (window as any).nostr.signEvent(rawEvent);
    }

    if (signedEvent) {
      this.core.broadcastEvent(signedEvent);
      return signedEvent;
    }
  }

  public async publishChatMessage(msg: string, roomId: string): Promise<any> {
    const timestamp = Math.floor(Date.now() / 1000);
    const rawEvent = {
      kind: 22402,
      created_at: timestamp,
      content: msg,
      tags: [['d', roomId], ['t', 'gruuv-live-room']]
    };

    let signedEvent: any = null;
    if (this.core.activeProfile?.privkey) {
      signedEvent = finalizeEvent(rawEvent, hexToBytes(this.core.activeProfile.privkey));
    } else if (this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      signedEvent = await (window as any).nostr.signEvent(rawEvent);
    }

    if (signedEvent) {
      this.core.broadcastEvent(signedEvent);
      return signedEvent;
    }
  }

  public async publishUserStatus(track: Track | null, expiration?: number): Promise<PublishReport | null> {
    const timestamp = Math.floor(Date.now() / 1000);
    const pubkey = this.core.activeProfile?.pubkey || this.core.activePubkey;
    if (!pubkey) return null;

    const hasConnection = this.core.wsClients.some((ws: WebSocket | null) => ws && ws.readyState === WebSocket.OPEN);
    if (!hasConnection) {
      console.log('No active connections for status update. Queuing for later...');
      this.core.pendingStatusUpdate = { track, expiration };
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

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pk = await ext.getPublicKey();
        const rawEvent = buildRawEvent(pk);
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Status broadcast via extension failed or was rejected.', err);
      }
    }

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pk = this.core.activeProfile.pubkey;
        const rawEvent = buildRawEvent(pk);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Local status signing failed:', err);
      }
    }

    if (signedEvent) {
      console.log(`Publishing Kind 30315 status (${track ? 'Now Playing' : 'Cleared'})...`, signedEvent.id);
      return await this.core.publishWithConfirmation(signedEvent);
    }
    
    return null;
  }

  public async updateProfile(profile: NostrProfile): Promise<PublishReport | null> {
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

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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
      return await this.core.publishWithConfirmation(signedEvent);
    }
    
    return null;
  }

  public async cloneTrackToLibrary(track: Track, profile: NostrProfile): Promise<Track> {
    const cloneData = {
      title: track.title,
      artist: track.artist,
      album: track.album,
      url: track.url,
      duration: track.duration,
      size: track.size,
      sha256: track.sha256,
      image: track.image,
      genre: track.genre,
      trackNumber: track.trackNumber,
      discNumber: track.discNumber,
      year: track.year,
      bitrate: track.bitrate,
      format: track.format,
      mime: track.mime,
      fallbackUrls: track.fallbackUrls
    };
    return await this.publishTrack(cloneData, profile);
  }

  public async clonePlaylistToLibrary(playlist: Playlist, allTracks: Track[], profile: NostrProfile): Promise<Playlist> {
    const playlistTracks = playlist.trackIds
      .map(id => {
        if (id.startsWith('36787:')) {
          const parts = id.split(':');
          const dTag = parts[2];
          const pubkey = parts[1];
          return allTracks.find(t => t.dTag === dTag && t.pubkey === pubkey);
        }
        const found = allTracks.find(t => t.sha256 === id && !t.deleted);
        if (found) return found;
        return allTracks.find(t => t.id === id && !t.deleted);
      })
      .filter((t): t is Track => !!t);

    const newTrackIds: string[] = [];

    for (const track of playlistTracks) {
      if (track.pubkey !== profile.pubkey) {
        const clonedTrack = await this.cloneTrackToLibrary(track, profile);
        newTrackIds.push(`36787:${clonedTrack.pubkey}:${clonedTrack.dTag}`);
        await this.core.sleep(1500);
      } else {
        newTrackIds.push(`36787:${track.pubkey}:${track.dTag}`);
      }
    }

    const newPlaylist: Playlist = {
      id: `local-plist-${Math.random().toString(36).substr(2, 9)}`,
      title: playlist.title,
      description: playlist.description,
      image: playlist.image,
      trackIds: newTrackIds,
      creator: profile.pubkey,
      creatorName: profile.name,
      createdAt: Math.floor(Date.now() / 1000),
      isPublic: false
    };

    return await this.publishPlaylist(newPlaylist, allTracks);
  }

  public getComments(trackId: string): Comment[] {
    return _localComments[trackId] || [];
  }

  public async addComment(trackId: string, content: string, profile: NostrProfile): Promise<Comment> {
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

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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
        await this.core.publishWithConfirmation(signedEvent);
      } catch (e) {}
    }

    return comment;
  }

  public async zapArtist(trackId: string, amount: number, commentText: string, profile: NostrProfile): Promise<Zap> {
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

  public getZaps(trackId: string): Zap[] {
    return _localZaps[trackId] || [];
  }

  public async likeTrack(track: Track): Promise<number> {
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

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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

    if (!signedEvent && this.core.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.core.activeProfile.privkey);
        const pubkey = this.core.activeProfile.pubkey;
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
      this.core.recentlyPublishedIds.add(signedEvent.id);
      const likedEventIds = new Set(track.likedEventIds || []);
      likedEventIds.add(signedEvent.id);
      track.likedEventIds = Array.from(likedEventIds);
      track.likesCount = likedEventIds.size;
      
      await this.core.publishWithConfirmation(signedEvent);
    }

    if (this.core.onTrackCallback) {
      this.core.onTrackCallback(track);
    }

    return track.likesCount;
  }

  public async broadcastExistingTrack(track: Track, profile: NostrProfile): Promise<PublishReport | null> {
    const rawEvent: any = {
      kind: track.eventKind || 36787,
      created_at: track.createdAt,
      content: `${track.artist} - ${track.title}`,
      pubkey: track.pubkey,
      tags: [
        ['d', track.dTag || track.id],
        ['url', track.url],
        ['title', track.title],
        ['artist', track.artist],
        ['album', track.album],
        ['duration', String(track.duration)],
        ['size', String(track.size)],
        ['alt', `Song: ${track.title} - ${track.artist}`],
        ['t', 'music'],
        ['t', 'gruuv']
      ]
    };

    const formatMatch = track.url.match(/\.([^.]+)$/);
    if (formatMatch) {
      rawEvent.tags.push(['format', formatMatch[1].toLowerCase()]);
    } else {
      rawEvent.tags.push(['format', 'mp3']);
    }

    if (track.trackNumber) rawEvent.tags.push(['track_number', track.trackNumber]);
    if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') {
      rawEvent.tags.push(['disc_number', track.discNumber]);
    }
    if (track.genre) {
      rawEvent.tags.push(['genre', track.genre]);
      rawEvent.tags.push(['t', track.genre.toLowerCase()]);
    }
    if (track.image) rawEvent.tags.push(['image', track.image]);
    if (track.sha256) rawEvent.tags.push(['x', track.sha256]);
    if (track.year) rawEvent.tags.push(['released', `${track.year}-01-01`]);

    let signedEvent: any = null;

    if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        signedEvent = await (window as any).nostr.signEvent(rawEvent);
      } catch (e) {
        console.warn('Manual broadcast signing failed via extension');
      }
    }

    if (!signedEvent && profile.privkey) {
      try {
        const skBytes = hexToBytes(profile.privkey);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (e) {
        console.error('Manual broadcast signing failed locally');
      }
    }

    if (signedEvent) {
      return await this.core.publishWithConfirmation(signedEvent);
    }
    return null;
  }

  public async retryBroadcast(trackData: any, authorProfile: NostrProfile): Promise<PublishReport | null> {
    const mockTrack: Track = {
      ...trackData,
      id: trackData.dTag || trackData.id,
      source: 'nostr',
      createdAt: Math.floor(Date.now() / 1000),
      zapsCount: 0,
      likesCount: 0,
      commentsCount: 0
    };

    return this.broadcastExistingTrack(mockTrack, authorProfile);
  }
}
