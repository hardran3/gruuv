import { hexToBytes, _localTracks, _localPlaylists } from './constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track, Playlist, NostrProfile, PublishReport, UploadReport, MusicalProfile, Comment, Zap } from '../../types';
import type { NostrBlossomManager } from './index';

import * as trackPub from './publish/track';
import * as playlistPub from './publish/playlist';
import * as socialPub from './publish/social';
import * as profilePub from './publish/profile';
import * as livePub from './publish/live';

export class PublishManager {
  private mirroredImages = new Set<string>();

  constructor(private core: NostrBlossomManager) {}

  public async publishMusicalProfile(profile: MusicalProfile): Promise<any> {
    return profilePub.publishMusicalProfile(this.core, profile);
  }

  public async publishCommunityList(pubkeys: string[]): Promise<any> {
    return profilePub.publishCommunityList(this.core, pubkeys);
  }

  public async toggleFollowUser(targetPubkey: string): Promise<string[]> {
    return profilePub.toggleFollowUser(this.core, targetPubkey);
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
    return trackPub.softDeleteTrack(this.core, track);
  }

  public async publishTrack(
    trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'>,
    authorProfile: { pubkey: string; name: string },
    uploadReport?: UploadReport,
    tempPrivKey?: string,
    skipMirror?: boolean
  ): Promise<Track> {
    return trackPub.publishTrack(
      this.core,
      this.mirroredImages,
      trackData,
      authorProfile,
      uploadReport,
      tempPrivKey,
      skipMirror
    );
  }

  public async publishPlaylist(playlist: Playlist, tracks?: Track[]): Promise<Playlist> {
    return playlistPub.publishPlaylist(this.core, playlist, tracks);
  }

  public async deletePlaylist(playlist: Playlist): Promise<boolean> {
    return playlistPub.deletePlaylist(this.core, playlist);
  }

  public async publishStationPlaylist(queue: Track[], title: string, roomId: string): Promise<any> {
    return livePub.publishStationPlaylist(this.core, queue, title, roomId);
  }

  public async publishPlaybackState(track: Track | null, pos: number, status: 'PLAYING' | 'PAUSED', roomId: string): Promise<any> {
    return livePub.publishPlaybackState(this.core, track, pos, status, roomId);
  }

  public async publishChatMessage(msg: string, roomId: string): Promise<any> {
    return livePub.publishChatMessage(this.core, msg, roomId);
  }

  public async publishUserStatus(track: Track | null, expiration?: number): Promise<PublishReport | null> {
    return socialPub.publishUserStatus(this.core, track, expiration);
  }

  public async updateProfile(profile: NostrProfile): Promise<PublishReport | null> {
    return profilePub.updateProfile(this.core, profile);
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
    return playlistPub.clonePlaylistToLibrary(this.core, playlist, allTracks, profile as any);
  }

  public getComments(trackId: string): Comment[] {
    return socialPub.getComments(trackId);
  }

  public async addComment(trackId: string, content: string, profile: NostrProfile): Promise<Comment> {
    return socialPub.addComment(this.core, trackId, content, profile);
  }

  public async zapArtist(trackId: string, amount: number, commentText: string, profile: NostrProfile): Promise<Zap> {
    return socialPub.zapArtist(this.core, trackId, amount, commentText, profile);
  }

  public getZaps(trackId: string): Zap[] {
    return socialPub.getZaps(trackId);
  }

  public async likeTrack(track: Track): Promise<number> {
    return socialPub.likeTrack(this.core, track);
  }

  public async broadcastExistingTrack(track: Track, profile: NostrProfile): Promise<PublishReport | null> {
    return trackPub.broadcastExistingTrack(this.core, track, profile);
  }

  public async retryBroadcast(trackData: any, authorProfile: NostrProfile): Promise<PublishReport | null> {
    return trackPub.retryBroadcast(this.core, trackData, authorProfile);
  }

  public async publishRelayList(relays: string[]): Promise<any> {
    return profilePub.publishRelayList(this.core, relays);
  }

  public async publishBlossomList(servers: string[]): Promise<any> {
    return profilePub.publishBlossomList(this.core, servers);
  }
}
