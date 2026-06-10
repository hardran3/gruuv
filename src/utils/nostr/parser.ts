import * as nip19 from 'nostr-tools/nip19';
import { Track, Playlist, NostrProfile, UserStatus, MusicalProfile, NostrRelay } from '../../types';
import { sanitizeArtworkUrl } from './constants';
import type { NostrBlossomManager } from './index';

export class ParserManager {
  constructor(private core: NostrBlossomManager) {}

  public handleRelayMessageImmediate(rawMessage: string) {
    try {
      const message = JSON.parse(rawMessage);
      if (!Array.isArray(message)) return;

      const [type, filterOrId, event] = message;

      if (type === 'EVENT' && event && typeof event === 'object') {
        const { kind, tags, id, pubkey, created_at, content } = event;

        if (id && typeof id === 'string') {
          if (this.core.seenEventIds.has(id)) return;
          this.core.seenEventIds.add(id);
          if (this.core.seenEventIds.size > 5000) {
            const firstVal = this.core.seenEventIds.values().next().value;
            if (firstVal) this.core.seenEventIds.delete(firstVal);
          }
        }

        if (kind === 0) {
          try {
            const meta = JSON.parse(content || '{}');
            const updated: Partial<NostrProfile> = {
              pubkey,
              npub: nip19.npubEncode(pubkey),
              createdAt: created_at,
              lastFetched: Date.now()
            };
            updated.name = meta.name || meta.display_name || `npub1${pubkey.slice(0, 8)}`;
            if (meta.picture) updated.picture = meta.picture;
            if (meta.banner) updated.banner = meta.banner;
            if (meta.about) updated.about = meta.about;
            if (meta.lud16) updated.lud16 = meta.lud16;
            if (meta.nip05 && !updated.lud16) updated.lud16 = meta.nip05;

            if (this.core.activeProfile && pubkey === this.core.activePubkey) {
              if (this.core.activeProfile.createdAt && created_at < this.core.activeProfile.createdAt) {
                this.core.activeProfile = { ...this.core.activeProfile, lastFetched: Date.now() };
                localStorage.setItem('gruuv_active_profile', JSON.stringify(this.core.activeProfile));
                return;
              }
              this.core.activeProfile = { ...this.core.activeProfile, ...updated };
              localStorage.setItem('gruuv_active_profile', JSON.stringify(this.core.activeProfile));
            }

            if (this.core.onProfileCallback) this.core.onProfileCallback(updated);
          } catch (_) {}
          return;
        } else if (kind === 1063 || kind === 36787) {
          const urlTag = tags.find((t: string[]) => t[0] === 'url');
          if (!urlTag || !urlTag[1]) return;

          const hasAppTag = tags.some((t: string[]) => t[0] === 't' && ['gruuv', 'grooveblossom'].includes(t[1]?.toLowerCase()));
          const isOwner = pubkey === this.core.activePubkey;
          if (!hasAppTag && !isOwner) return;

          const mimeTag = tags.find((t: string[]) => t[0] === 'm' || t[0] === 'format');
          const isAudio = mimeTag && mimeTag[1] && (mimeTag[1].startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'webm'].includes(mimeTag[1].toLowerCase()));
          const looksLikeAudio = urlTag[1].match(/\.(mp3|wav|ogg|m4a|flac|aac|opus|webm)/i);
          if (!isAudio && !looksLikeAudio && kind !== 36787) return;

          const dTag = tags.find((t: string[]) => t[0] === 'd');
          const titleTag = tags.find((t: string[]) => t[0] === 'title' || t[0] === 'name');
          const artistTag = tags.find((t: string[]) => t[0] === 'artist');
          const albumTag = tags.find((t: string[]) => t[0] === 'album');
          const albumArtistTag = tags.find((t: string[]) => t[0] === 'albumArtist' || t[0] === 'album_artist');
          const trackTag = tags.find((t: string[]) => t[0] === 'track' || t[0] === 'track_number');
          const discTag = tags.find((t: string[]) => t[0] === 'disc' || t[0] === 'disc_number');
          const durationTag = tags.find((t: string[]) => t[0] === 'duration');
          const sizeTag = tags.find((t: string[]) => t[0] === 'size');
          const bitrateTag = tags.find((t: string[]) => t[0] === 'bitrate');
          const thumbTag = tags.find((t: string[]) => t[0] === 'thumb' || t[0] === 'image');
          const hashTag = tags.find((t: string[]) => t[0] === 'x');
          const releasedTag = tags.find((t: string[]) => t[0] === 'released');
          const genreTag = tags.find((t: string[]) => t[0] === 'genre');
          
          const fallbackUrls: string[] = [];
          let tGenre: string | undefined = undefined;
          const appTagValues = new Set(['music', 'gruuv', 'grooveblossom']);
          
          for (const t of tags) {
            if (t[0] === 'fallback' && t[1]) {
              fallbackUrls.push(t[1]);
            } else if (!tGenre && t[0] === 't' && t[1] && !appTagValues.has(t[1].toLowerCase())) {
              tGenre = t[1];
            }
          }
          
          const isDeletedTag = tags.some((t: string[]) => t[0] === 'deleted');
          const trackId = kind === 36787 && dTag ? dTag[1] : id;

          const track: Track = {
            id: trackId,
            dTag: dTag ? dTag[1] : undefined,
            eventKind: kind,
            title: titleTag ? titleTag[1] : (tags.find((t: string[]) => t[0] === 'alt')?.[1] || 'Unknown Song'),
            artist: artistTag ? artistTag[1] : 'Unknown Nostr Artist',
            albumArtist: albumArtistTag ? albumArtistTag[1] : undefined,
            album: albumTag ? albumTag[1] : 'Single',
            year: releasedTag ? releasedTag[1].substring(0, 4) : undefined,
            trackNumber: trackTag ? trackTag[1] : undefined,
            discNumber: (discTag && discTag[1] !== '1' && discTag[1] !== '1/1') ? discTag[1].split('/')[0] : undefined,
            genre: genreTag ? genreTag[1] : (tGenre ? tGenre : undefined),
            url: urlTag[1],
            duration: durationTag ? Math.round(Number(durationTag[1])) : 240,
            size: sizeTag ? Number(sizeTag[1]) : 3000000,
            bitrate: bitrateTag ? bitrateTag[1] : undefined,
            mime: mimeTag ? mimeTag[1] : undefined,
            format: mimeTag ? mimeTag[1].split('/').pop() : looksLikeAudio?.[1],
            pubkey: pubkey,
            sha256: hashTag ? hashTag[1] : (urlTag[1] ? (urlTag[1].match(/\/([0-9a-fA-F]{64})(?:\.[^.]+)?$/i)?.[1]?.toLowerCase()) : undefined),
            image: sanitizeArtworkUrl(thumbTag ? thumbTag[1] : undefined),
            fallbackUrls: fallbackUrls.length > 0 ? fallbackUrls : undefined,
            source: 'nostr',
            createdAt: created_at,
            deleted: isDeletedTag,
            zapsCount: 0,
            likesCount: 0,
            commentsCount: 0
          };

          // Skip relay echo of events we just published — prevents duplicate merge/re-render
          if (this.core.recentlyPublishedIds.has(id)) return;

          if (this.core.onTrackCallback) this.core.onTrackCallback(track);
        } else if (kind === 34139) {
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (!dTag) return;

          const hasAppTag = tags.some((t: string[]) => t[0] === 't' && (t[1]?.toLowerCase() === 'gruuv' || t[1]?.toLowerCase() === 'grooveblossom'));
          const isOwner = pubkey === this.core.activePubkey;
          if (!hasAppTag && !isOwner) return;

          const titleTag = tags.find((t: string[]) => t[0] === 'title');
          const descTag = tags.find((t: string[]) => t[0] === 'description');
          const imageTag = tags.find((t: string[]) => t[0] === 'image');
          const altTag = tags.find((t: string[]) => t[0] === 'alt');
          const isDeletedTag = tags.some((t: string[]) => t[0] === 'deleted');
          
          const trackIds: string[] = [];
          tags.forEach((t: string[]) => {
            if (t[0] === 'a' && t[1]) {
              trackIds.push(t[1]);
            }
          });

          const playlist: Playlist = {
            id: dTag[1],
            eventId: id,
            title: titleTag ? titleTag[1] : dTag[1].replace(/-/g, ' '),
            description: descTag ? descTag[1] : (content || 'Decentralized Nostr Playlist'),
            image: imageTag ? imageTag[1] : undefined,
            alt: altTag ? altTag[1] : undefined,
            trackIds,
            creator: pubkey,
            creatorName: `npub1${pubkey.slice(0, 8)}...`,
            createdAt: created_at,
            isPublic: true,
            dTag: dTag[1],
            deleted: isDeletedTag
          };

          if (this.core.onPlaylistCallback) this.core.onPlaylistCallback(playlist);
        } else if (kind === 30315) {
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (!dTag) return;

          const expirationTag = tags.find((t: string[]) => t[0] === 'expiration');
          const linkTags = tags.filter((t: string[]) => ['a', 'r', 'e', 'p'].includes(t[0]));
          
          const status: UserStatus = {
            pubkey,
            content: content || '',
            type: dTag[1],
            link: linkTags[0] ? linkTags[0][1] : undefined,
            links: linkTags.map(t => t[1]),
            expiration: expirationTag ? Number(expirationTag[1]) : undefined,
            createdAt: created_at
          };

          if (this.core.onStatusCallback) this.core.onStatusCallback(status);
        } else if (kind === 32401) {
          try {
            const dTag = tags.find((t: any) => t[0] === 'd')?.[1];
            const title = tags.find((t: any) => t[0] === 'title')?.[1] || 'Live Station';
            if (dTag && this.core.onLivePlaylistCallback) {
              const queue = JSON.parse(content);
              this.core.onLivePlaylistCallback(pubkey, queue, title, created_at, dTag);
            }
          } catch (_) {}
        } else if (kind === 32402) {
          try {
            const dTag = tags.find((t: any) => t[0] === 'd')?.[1];
            if (dTag && this.core.onLiveStateCallback) {
              const state = JSON.parse(content);
              this.core.onLiveStateCallback(pubkey, state, created_at, dTag);
            }
          } catch (_) {}
        } else if (kind === 22402) {
          const dTag = tags.find(t => t[0] === 'd')?.[1];
          if (dTag && this.core.onLiveChatCallback) {
            this.core.onLiveChatCallback(pubkey, { id, content, createdAt: created_at, roomId: dTag });
          }
        } else if (kind === 10002) {
          const discovered: {url: string, read: boolean, write: boolean}[] = [];
          tags.forEach((t: string[]) => {
            if (t[0] === 'r' && t[1]) {
              let relayUrl = t[1].trim();
              if (relayUrl.startsWith('http://')) relayUrl = relayUrl.replace('http://', 'ws://');
              if (relayUrl.startsWith('https://')) relayUrl = relayUrl.replace('https://', 'wss://');
              if (!relayUrl.startsWith('ws://') && !relayUrl.startsWith('wss://')) {
                relayUrl = 'wss://' + relayUrl;
              }
              const marker = t[2];
              discovered.push({
                url: relayUrl,
                read: !marker || marker === 'read',
                write: !marker || marker === 'write'
              });
            }
          });

          const writeRelays = discovered.filter(r => r.write).map(r => r.url);

          if (pubkey === this.core.activePubkey) {
            if (created_at <= this.core.lastRelayListUpdate) return;
            this.core.lastRelayListUpdate = created_at;

            if (writeRelays.length > 0) {
              const cleaned = Array.from(new Set(writeRelays));
              this.core.outboxRelays = cleaned;
              
              if (this.core.activeProfile) {
                this.core.activeProfile.outboxRelays = cleaned;
                localStorage.setItem('gruuv_active_profile', JSON.stringify(this.core.activeProfile));
              }
            }

            let changed = false;
            discovered.forEach(dr => {
              const normalizedUrl = dr.url.toLowerCase().replace(/\/$/, '');
              const allCurrentRelays = this.core.getSettings().relays;
              const exists = allCurrentRelays.some(
                r => r.url.toLowerCase().replace(/\/$/, '') === normalizedUrl
              );

              if (!exists) {
                const newRelay: NostrRelay = { 
                  url: dr.url, 
                  connected: false, 
                  status: 'disconnected',
                  isTransient: true 
                };
                this.core.transientRelays.push(newRelay);
                const newIdx = this.core.connectionSettings.relays.length + this.core.transientRelays.length - 1;
                this.core.connectToRelay(newRelay, newIdx);
                changed = true;
              }
            });

            if (changed) {
              this.core.updateRelayStatus();
            }
          }
          
          if (this.core.onProfileCallback && writeRelays.length > 0) {
            this.core.onProfileCallback({ pubkey, outboxRelays: writeRelays });
          }
          return;
        } else if (kind === 10063) {
          if (pubkey === this.core.activePubkey) {
            if (created_at <= this.core.lastBlossomListUpdate) return;
            this.core.lastBlossomListUpdate = created_at;

            const parsedServers: string[] = [];
            tags.forEach((t: string[]) => {
              if ((t[0] === 'server' || t[0] === 'r') && t[1]) {
                const urlStr = t[1].trim();
                if (urlStr.startsWith('http')) {
                  parsedServers.push(urlStr.replace(/\/$/, ''));
                }
              }
            });

            if (parsedServers.length === 0 && event.content) {
              event.content.split('\n').forEach((line: string) => {
                const trimmed = line.trim();
                if (trimmed.startsWith('http')) {
                  parsedServers.push(trimmed.replace(/\/$/, ''));
                }
              });
            }

            const uniqueServers = Array.from(new Set(parsedServers));
            if (uniqueServers.length > 0) {
              const currentServers = this.core.connectionSettings.blossomServers;
              const isDifferent = uniqueServers.length !== currentServers.length || !uniqueServers.every(s => currentServers.includes(s));
              
              if (isDifferent) {
                this.core.connectionSettings.blossomServers = uniqueServers;
                localStorage.setItem('gruuv_nostr_settings', JSON.stringify(this.core.connectionSettings));
                if (this.core.onSettingsUpdateCallback) {
                  this.core.onSettingsUpdateCallback(this.core.connectionSettings);
                }
              }
            }
          }
        } else if (kind === 30000) {
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (dTag && dTag[1] === 'gruuv community') {
            const lastUpdate = this.core.lastCommunityListUpdates.get(pubkey) || 0;
            if (created_at <= lastUpdate) return;
            this.core.lastCommunityListUpdates.set(pubkey, created_at);

            const memberPubkeys = tags
              .filter((t: string[]) => t[0] === 'p' && t[1])
              .map((t: string[]) => t[1]);

            if (pubkey === this.core.activePubkey) {
              if (created_at > this.core.lastCommunityListUpdate) {
                this.core.lastCommunityListUpdate = created_at;
                this.core.communityList = memberPubkeys;
                localStorage.setItem(`gruuv_community_list_${this.core.activePubkey}`, JSON.stringify(memberPubkeys));
                if (this.core.onCommunityListCallback) {
                  this.core.onCommunityListCallback(memberPubkeys);
                }
              }
            }

            if (this.core.onGlobalCommunityListCallback) {
              this.core.onGlobalCommunityListCallback(pubkey, memberPubkeys);
            }
          }
        } else if (kind === 30004) {
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (dTag && dTag[1] === 'gruuv-profile') {
            const lastUpdate = this.core.musicalProfilesUpdateTimes[pubkey] || 0;
            if (created_at > lastUpdate) {
              this.core.musicalProfilesUpdateTimes[pubkey] = created_at;
              
              const pinnedTracks = tags.filter((t: string[]) => t[0] === 'a' || t[0] === 'e').map((t: string[]) => t[1]);
              const pinnedAlbums = tags.filter((t: string[]) => t[0] === 'album' && t.length >= 3).map((t: string[]) => ({ title: t[1], artist: t[2] }));
              const pinnedArtists = tags.filter((t: string[]) => t[0] === 'artist' && t[1]).map((t: string[]) => t[1]);
              const pinnedPlaylists = tags.filter((t: string[]) => t[0] === 'playlist' && t[1]).map((t: string[]) => t[1]);

              const profile: MusicalProfile = {
                pubkey,
                pinnedTracks,
                pinnedAlbums,
                pinnedArtists,
                pinnedPlaylists
              };

              this.core.musicalProfiles[pubkey] = profile;

              if (pubkey === this.core.activePubkey) {
                this.core.lastMusicalProfileUpdate = created_at;
                this.core.musicalProfile = profile;
                localStorage.setItem(`gruuv_musical_profile_${this.core.activePubkey}`, JSON.stringify(profile));
                if (this.core.onMusicalProfileCallback) {
                  this.core.onMusicalProfileCallback(profile);
                }
              }

              if (this.core.onGlobalMusicalProfilesCallback) {
                this.core.onGlobalMusicalProfilesCallback({ ...this.core.musicalProfiles });
              }
            }
          }
        }
      }
    } catch (e) {
      // Message parsing failed
    }
  }
}
