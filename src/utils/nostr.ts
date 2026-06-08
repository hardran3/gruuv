/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Track, Playlist, Comment, Zap, NostrRelay, ConnectionSettings, NostrProfile, PublishReport, UploadReport, UserStatus, MusicalProfile } from '../types';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const cleanHex = hex.startsWith('0x') ? hex.slice(2) : hex;
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleanHex.substr(i * 2, 2), 16);
  }
  return bytes;
}

// Standard public relays and Blossom servers
export const DEFAULT_RELAYS: string[] = [
  'wss://relay.primal.net',
  'wss://nos.lol',
  'wss://relay.damus.io',
  'wss://nostr.mom',
  'wss://drops.basspistol.org'
];

const BLASTR_RELAY = 'wss://sendit.nosflare.com';

export const DEFAULT_BLOSSOM_SERVERS: string[] = [
  'https://blossom.primal.net',
  'https://blossom.band',
  'https://24242.io',
  'https://cdn.nostrcheck.me',
  'https://blossom.azzamo.media'
];

// In-memory mock/local cache database for user edits without real extension keys
const _localTracks: Track[] = [];

const _localPlaylists: Playlist[] = [];

const _localComments: Record<string, Comment[]> = {};

const _localZaps: Record<string, Zap[]> = {};

// XMLHttpRequests helper to allow accurate progress dispatching for large audio block uploads
async function uploadWithXHR(
  url: string,
  method: 'PUT' | 'POST',
  body: any,
  headers: Record<string, string>,
  onProgress?: (percent: number) => void
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    
    // Set custom headers
    Object.entries(headers).forEach(([key, value]) => {
      xhr.setRequestHeader(key, value);
    });

    // Wire up progress
    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve(res);
        } catch (_) {
          resolve(xhr.responseText);
        }
      } else {
        reject(new Error(`Server responded with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network connection error.'));
    xhr.send(body);
  });
}

export const DEFAULT_ALBUM_ART = `data:image/svg+xml,%3Csvg%20width%3D%22200%22%20height%3D%22200%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%2224%22%20height%3D%2224%22%20fill%3D%22%2312121A%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%20fill%3D%22%231A1A24%22%20stroke%3D%22%23333%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%228%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%226%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%224%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%222.5%22%20fill%3D%22%23F97316%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%220.8%22%20fill%3D%22%2312121A%22%2F%3E%3C%2Fsvg%3E`;

const sanitizeArtworkUrl = (url?: string): string => {
  if (!url) return '';
  const STALE_ART_ID = '1514525253161-7a46d19cd819';
  if (url.includes(STALE_ART_ID) || url.startsWith('blob:')) {
    return '';
  }
  return url;
};

class NostrBlossomManager {
  private wsClients: WebSocket[] = [];
  private onTrackCallback?: (track: Track) => void;
  private onPlaylistCallback?: (playlist: Playlist) => void;
  private onStatusCallback?: (status: UserStatus) => void;
  private onLivePlaylistCallback?: (pubkey: string, queue: Track[], title: string, createdAt: number, roomId: string) => void;
  private onLiveStateCallback?: (pubkey: string, state: any, createdAt: number, roomId: string) => void;
  private onLiveChatCallback?: (pubkey: string, msg: any) => void;
  private onProfileCallback?: (profile: Partial<NostrProfile>) => void;
  private connectionSettings: ConnectionSettings;
  private transientRelays: NostrRelay[] = [];
  private activePubkey: string = '';
  private activeProfile?: NostrProfile;
  private outboxRelays: string[] = [];
  private lastRelayListUpdate: number = 0;
  private lastBlossomListUpdate: number = 0;
  private onSettingsUpdateCallback?: (settings: ConnectionSettings) => void;
  private pendingStatusUpdate: { track: Track | null, expiration?: number } | null = null;
  private lastEventTimestamp: number = 0;
  private lastTimestampWrite: number = 0;
  private scanAborted: boolean = false;
  private onCommunityListCallback?: (pubkeys: string[]) => void;
  private onGlobalCommunityListCallback?: (pubkey: string, followedPubkeys: string[]) => void;
  private communityList: string[] = [];
  private lastCommunityListUpdate: number = 0;
  private lastCommunityListUpdates: Map<string, number> = new Map();
  private musicalProfile: MusicalProfile | null = null;
  private onMusicalProfileCallback?: (profile: MusicalProfile | null) => void;
  private lastMusicalProfileUpdate: number = 0;
  public musicalProfiles: Record<string, MusicalProfile> = {};
  private musicalProfilesUpdateTimes: Record<string, number> = {};
  private onGlobalMusicalProfilesCallback?: (profiles: Record<string, MusicalProfile>) => void;
  private seenEventIds: Set<string> = new Set();
  private messageQueue: string[] = [];
  private isProcessingQueue: boolean = false;

  constructor() {
    this.wsClients = [];
    
    // Load last sync timestamp to enable since/until requests
    const savedTimestamp = localStorage.getItem('gruuv_last_sync_timestamp');
    if (savedTimestamp) {
      this.lastEventTimestamp = parseInt(savedTimestamp);
    }

    // Load config from localStorage if available, or initialize defaults
    const cachedSettings = localStorage.getItem('gruuv_nostr_settings') || localStorage.getItem('groove_nostr_settings');
    if (cachedSettings) {
      try {
        this.connectionSettings = JSON.parse(cachedSettings);
        
        // Sanitize existing cached relays to remove defunct 'wss://relay.nostr.band' and Snort
        const originalRelaysCount = this.connectionSettings.relays.length;
        this.connectionSettings.relays = this.connectionSettings.relays.filter(
          r => r.url !== 'wss://relay.nostr.band' && r.url !== 'wss://relay.nostr.band/' &&
               r.url !== 'wss://relay.snort.social' && r.url !== 'wss://relay.snort.social/'
        );

        // Sanitize old defunct blossom servers and replace with the shiny new robust fallback defaults
        const hasOldBlossom = this.connectionSettings.blossomServers.some(
          b => b.includes('nostr.cooking') || b.includes('cdn.nostr.build')
        );
        if (hasOldBlossom) {
          this.connectionSettings.blossomServers = DEFAULT_BLOSSOM_SERVERS;
        }

        // Migration: Ensure all DEFAULT_RELAYS are present
        let addedDefault = false;
        DEFAULT_RELAYS.forEach(defaultUrl => {
          const normalizedDefault = defaultUrl.toLowerCase().replace(/\/$/, '');
          const exists = this.connectionSettings.relays.some(
            r => r.url.toLowerCase().replace(/\/$/, '') === normalizedDefault
          );
          if (!exists) {
            this.connectionSettings.relays.push({ url: defaultUrl, connected: false, status: 'disconnected' });
            addedDefault = true;
          }
        });

        // Migration: Ensure audioSettings exist
        if (!this.connectionSettings.audioSettings) {
          this.connectionSettings.audioSettings = { qualityMode: 'normal', autoMp3Bitrate: 320 };
          addedDefault = true;
        } else if (typeof this.connectionSettings.audioSettings.autoMp3Bitrate === 'undefined') {
          this.connectionSettings.audioSettings.autoMp3Bitrate = 320;
          addedDefault = true;
        }

        // Save sanitized/migrated connectionSettings back to local storage if mutated
        if (originalRelaysCount !== this.connectionSettings.relays.length || hasOldBlossom || addedDefault) {
          this.saveSettings(this.connectionSettings);
        }

        // CRITICAL: Always reset relay connection status on startup.
        // Statuses from the previous session (e.g. 'connected') are persisted to
        // localStorage, and connectToRelay() skips any relay that isn't 'disconnected'.
        // Without this reset every relay is skipped on reload and no tracks ever load.
        this.connectionSettings.relays.forEach(r => {
          r.connected = false;
          r.status = 'disconnected';
        });
      } catch (e) {
        this.connectionSettings = this.getDefaultSettings();
      }
    } else {
      this.connectionSettings = this.getDefaultSettings();
    }
  }

  private getDefaultSettings(): ConnectionSettings {
    return {
      relays: DEFAULT_RELAYS.map(url => ({ url, connected: false, status: 'disconnected' })),
      blossomServers: DEFAULT_BLOSSOM_SERVERS,
      useExtensionIfAvailable: true,
      cacheMode: 'all',
      audioSettings: { qualityMode: 'normal', autoMp3Bitrate: 320 },
      paranoiaMode: true
    };
  }

  public getSettings(): ConnectionSettings {
    return {
      ...this.connectionSettings,
      relays: [...this.connectionSettings.relays, ...this.transientRelays]
    };
  }

  public saveSettings(settings: ConnectionSettings) {
    // Filter out transient relays before saving to localStorage
    const permanentRelays = settings.relays.filter(r => !r.isTransient);
    this.connectionSettings = { ...settings, relays: permanentRelays };
    localStorage.setItem('gruuv_nostr_settings', JSON.stringify(this.connectionSettings));
    this.reconnectAll();
  }

  public registerSettingsCallback(cb: (settings: ConnectionSettings) => void) {
    this.onSettingsUpdateCallback = cb;
  }

   public setActiveProfile(profile: NostrProfile) {
    this.activeProfile = profile;
    this.setActivePubkey(profile.pubkey);
    localStorage.setItem('gruuv_active_profile', JSON.stringify(profile));
  }

  public getSavedProfile(): NostrProfile | null {
    const saved = localStorage.getItem('gruuv_active_profile');
    if (saved) {
      try {
        const profile = JSON.parse(saved);
        this.activeProfile = profile;
        // Instantly restore outbox relays from saved profile
        if (profile.outboxRelays && profile.outboxRelays.length > 0) {
          this.outboxRelays = profile.outboxRelays;
          let changed = false;
          profile.outboxRelays.forEach((url: string) => {
            const normalizedUrl = url.toLowerCase().replace(/\/$/, '');
            const allCurrentRelays = this.getSettings().relays;
            const exists = allCurrentRelays.some(
              r => r.url.toLowerCase().replace(/\/$/, '') === normalizedUrl
            );

            if (!exists) {
              const newRelay: NostrRelay = { 
                url, 
                connected: false, 
                status: 'disconnected',
                isTransient: true 
              };
              this.transientRelays.push(newRelay);
              const newIdx = this.connectionSettings.relays.length + this.transientRelays.length - 1;
              this.connectToRelay(newRelay, newIdx);
              changed = true;
            }
          });
          if (changed) this.updateRelayStatus();
        }

        // Ensure we trigger subscriptions and internal state updates
        this.setActivePubkey(profile.pubkey);

        return profile;
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  public generateNewProfile(isGuest: boolean = false): NostrProfile {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);
    const privkeyHex = bytesToHex(sk);
    const npub = nip19.npubEncode(pk);
    const nsec = nip19.nsecEncode(sk);

    const profile: NostrProfile = {
      pubkey: pk,
      npub,
      nsec,
      privkey: privkeyHex,
      name: isGuest ? 'Guest Gruuv\'r' : 'New Groover',
      picture: `https://api.dicebear.com/7.x/bottts/svg?seed=${pk.slice(0, 8)}`,
      about: isGuest ? 'Guest identity for Gruuv.' : 'Freshly generated Nostr identity for Gruuv.',
      createdAt: Math.floor(Date.now() / 1000),
      isGuest
    };

    this.setActiveProfile(profile);
    return profile;
  }

  public logout() {
    this.activeProfile = undefined;
    this.activePubkey = '';
    this.transientRelays = [];
    this.communityList = [];
    this.lastCommunityListUpdate = 0;
    localStorage.removeItem('gruuv_active_profile');
    this.reconnectAll();
  }
  public setActivePubkey(pubkey: string) {
    if (!pubkey) return;
    if (this.activePubkey === pubkey && this.outboxRelays.length > 0) return;
    
    this.activePubkey = pubkey;
    // Only reset if we don't have them in the current activeProfile
    if (this.activeProfile?.pubkey !== pubkey || !this.activeProfile.outboxRelays) {
      this.outboxRelays = [];
    } else {
      this.outboxRelays = this.activeProfile.outboxRelays;
    }

    // Load community list from local storage cache
    const cachedCommunity = localStorage.getItem(`gruuv_community_list_${pubkey}`);
    if (cachedCommunity) {
      try {
        this.communityList = JSON.parse(cachedCommunity);
      } catch (_) {
        this.communityList = [];
      }
    } else {
      this.communityList = [];
    }

    if (this.onCommunityListCallback) {
      this.onCommunityListCallback(this.communityList);
    }
    
    // Load musical profile from local storage cache
    const cachedProfile = localStorage.getItem(`gruuv_musical_profile_${pubkey}`);
    if (cachedProfile) {
      try {
        this.musicalProfile = JSON.parse(cachedProfile);
      } catch (_) {
        this.musicalProfile = null;
      }
    } else {
      this.musicalProfile = null;
    }

    if (this.onMusicalProfileCallback) {
      this.onMusicalProfileCallback(this.musicalProfile);
    }
    
    console.log('Nostr client active pubkey set to:', pubkey);
    this.subscribeToUserProfileData();
    
    // New: Subscribe to music data on all currently open connections
    this.wsClients.forEach(ws => {
      if (ws) this.subscribeToUserMusicData(ws);
    });
  }

  public get getActivePubkey(): string {
    return this.activePubkey;
  }

  private subscribeToUserProfileData() {
    if (!this.activePubkey) return;
    
    const profileSub = [
      'REQ',
      `user_data_${this.activePubkey.slice(0, 8)}`,
      {
        authors: [this.activePubkey],
        kinds: [0, 10002, 10063, 30000, 30004],
        limit: 10
      }
    ];

    console.log('Sending subscription filter to fetch Kind 10002/10063 user profile configs:', profileSub);
    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(profileSub));
        } catch (_) {}
      }
    });
  }

  public fetchUserMetadata(pubkeys: string[]) {
    if (pubkeys.length === 0) return;
    const subId = `profiles_${Math.random().toString(36).substr(2, 4)}`;
    const sub = [
      'REQ',
      subId,
      {
        authors: pubkeys,
        kinds: [0, 10002, 10063, 30000, 30004],
        limit: pubkeys.length * 5
      }
    ];

    // 1. Query all currently connected application relays
    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(sub));
        } catch (_) {}
      }
    });

    // 2. Query Discovery Relays (Specialists + ALL Defaults)
    const discoveryRelays = [
      'wss://purplepag.es',
      'wss://user.kindpag.es',
      'wss://indexer.coracle.social',
      'wss://profiles.nostr1.com',
      'wss://relay.nos.social',
      ...DEFAULT_RELAYS
    ];

    const tempClients: WebSocket[] = [];
    discoveryRelays.forEach(url => {
      // Skip if already connected in wsClients to avoid redundant connections
      const normalizedUrl = url.toLowerCase().replace(/\/$/, '');
      const isAlreadyConnected = this.connectionSettings.relays.some(
        r => r.url.toLowerCase().replace(/\/$/, '') === normalizedUrl && r.connected
      );
      if (isAlreadyConnected) return;

      try {
        const ws = new WebSocket(url);
        ws.onopen = () => {
          try { ws.send(JSON.stringify(sub)); } catch (_) {}
        };
        ws.onmessage = (e) => this.handleRelayMessage(e.data);
        tempClients.push(ws);
      } catch (_) {}
    });

    // Close all discovery subscriptions and connections after 5 seconds
    setTimeout(() => {
      this.wsClients.forEach(ws => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify(['CLOSE', subId]));
          } catch (_) {}
        }
      });
      tempClients.forEach(ws => {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(['CLOSE', subId]));
          }
          ws.close();
        } catch (_) {}
      });
    }, 5000);
  }

  public fetchUserFollowLists(pubkeys: string[]) {
    if (pubkeys.length === 0) return;
    const subId = `follows_${Math.random().toString(36).substr(2, 4)}`;
    const sub = [
      'REQ',
      subId,
      {
        authors: pubkeys,
        kinds: [30000],
        limit: pubkeys.length
      }
    ];
    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(sub));
        } catch (_) {}
      }
    });

    // Close the subscription after 4 seconds to prevent memory/CPU leaks from open streams
    setTimeout(() => {
      this.wsClients.forEach(ws => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify(['CLOSE', subId]));
          } catch (_) {}
        }
      });
    }, 4000);
  }

  public fetchUserStatuses(pubkeys: string[]) {
    if (pubkeys.length === 0) return;
    const subId = `statuses_${Math.random().toString(36).substr(2, 4)}`;
    const sub = [
      'REQ',
      subId,
      {
        authors: pubkeys,
        kinds: [30315],
        limit: pubkeys.length
      }
    ];
    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(sub));
        } catch (_) {}
      }
    });

    // Close after 4 seconds
    setTimeout(() => {
      this.wsClients.forEach(ws => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify(['CLOSE', subId]));
          } catch (_) {}
        }
      });
    }, 4000);
  }

  public async fetchUserMusic(pubkey: string, relays: string[] = []) {
    // 1. Connect to any new relays requested (outbox)
    relays.forEach(url => {
      const normalized = url.toLowerCase().replace(/\/$/, '');
      const exists = this.getSettings().relays.some(r => r.url.toLowerCase().replace(/\/$/, '') === normalized);
      if (!exists) {
        const newRelay: NostrRelay = {
          url,
          connected: false,
          status: 'disconnected',
          isTransient: true
        };
        this.transientRelays.push(newRelay);
        const idx = this.getSettings().relays.length - 1;
        this.connectToRelay(newRelay, idx);
      }
    });

    // 2. Send REQ for this user's music on ALL current connections
    const sub = [
      'REQ',
      `user_music_${pubkey.slice(0, 8)}_${Math.random().toString(36).substr(2, 4)}`,
      {
        authors: [pubkey],
        kinds: [30004, 36787, 1063, 34139],
        limit: 100
      }
    ];

    // Wait a bit for new connections to open if any
    await this.sleep(1000);

    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(sub));
        } catch (_) {}
      }
    });
  }

  public sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Broadcast a signed event to all connected relays and wait for at least
   * one relay to acknowledge it with an OK message (or time out after 5s).
   * Falls back gracefully so the track is never lost.
   */
  private broadcastEvent(
    signedEvent: any, 
    report?: PublishReport, 
    listeners?: Array<{ ws: WebSocket; handler: (e: MessageEvent) => void }>
  ): void {
    console.log('Broadcasting event kind', signedEvent.kind, 'ID:', signedEvent.id);

    const allRelays = this.getSettings().relays;
    const eventId = signedEvent.id;

    // 1. Broadcast to standard connected relays
    this.wsClients.forEach((ws, idx) => {
      const relayUrl = allRelays[idx]?.url || 'unknown';
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(['EVENT', signedEvent]));
          console.log(`Sent event ${signedEvent.id} to connected relay: ${relayUrl}`);
        } catch (e) {
          console.warn(`Failed to send event to ${relayUrl}:`, e);
        }
      }
    });

    // 2. Always hit the Blastr relay for wide distribution
    try {
      const blastrWs = new WebSocket(BLASTR_RELAY);
      blastrWs.onopen = () => {
        blastrWs.send(JSON.stringify(['EVENT', signedEvent]));
        console.log(`Pushed to Blastr relay: ${BLASTR_RELAY}`);
        setTimeout(() => {
          try { blastrWs.close(); } catch (_) {}
        }, 2000);
      };
      blastrWs.onerror = () => {
        try { blastrWs.close(); } catch (_) {}
      };
    } catch (_) {}

    // 3. Broadcast to user's custom Outbox (write) relays from NIP-65 / Kind 10002
    if (this.outboxRelays && this.outboxRelays.length > 0) {
      console.log('Outbox model triggered. Publishing to user custom outbox relays:', this.outboxRelays);
      this.outboxRelays.forEach(relayUrl => {
        const normalizedRelay = relayUrl.toLowerCase().replace(/\/$/, '');
        const existsInStandard = allRelays.some(
          r => r.url.toLowerCase().replace(/\/$/, '') === normalizedRelay
        );
        if (existsInStandard) return; // Already broadcasted in standard list above

        // Add to report if provided
        let reportIdx = -1;
        if (report) {
          report.results.push({ relay: relayUrl, status: 'pending' });
          reportIdx = report.results.length - 1;
        }

        try {
          const tempWs = new WebSocket(relayUrl);
          
          if (report && listeners) {
            const handler = (e: MessageEvent) => {
              try {
                const msg = JSON.parse(e.data);
                if (Array.isArray(msg) && msg[0] === 'OK' && msg[1] === eventId) {
                  const success = msg[2] === true;
                  const message = msg[3];
                  if (report.results[reportIdx]) {
                    report.results[reportIdx].status = success ? 'ok' : 'error';
                    report.results[reportIdx].message = message;
                  }
                  console.log(`Outbox Relay ${relayUrl} responded to ${eventId}: ${success ? 'OK' : 'FAIL'}`);
                }
              } catch (_) {}
            };
            tempWs.addEventListener('message', handler);
            listeners.push({ ws: tempWs, handler });
          }

          tempWs.onopen = () => {
            try {
              tempWs.send(JSON.stringify(['EVENT', signedEvent]));
              console.log(`Successfully published to transient Outbox relay: ${relayUrl}`);
              // Keep open for a bit to receive OK if we are tracking report
              const closeDelay = report ? 4000 : 2000;
              setTimeout(() => {
                try { tempWs.close(); } catch (_) {}
              }, closeDelay);
            } catch (_) {
              try { tempWs.close(); } catch (_) {}
            }
          };
          tempWs.onerror = () => {
            if (report && report.results[reportIdx]) report.results[reportIdx].status = 'error';
            try { tempWs.close(); } catch (_) {}
          };
        } catch (_) {}
      });
    }
  }

  /**
   * Publish a signed event and wait for OK from at least one relay (max 5s).
   * This ensures sequential album edits don't collide and we know each
   * track was accepted before moving to the next one.
   * Returns a report of which relays accepted it.
   */
  private publishWithConfirmation(signedEvent: any): Promise<PublishReport> {
    const allRelays = this.getSettings().relays;
    const report: PublishReport = {
      eventId: signedEvent.id,
      results: allRelays.map(r => ({ relay: r.url, status: 'pending' }))
    };

    return new Promise<PublishReport>((resolve) => {
      let isDone = false;
      const eventId = signedEvent.id;

      // Listen for OK on all open connections
      const listeners: Array<{ ws: WebSocket; handler: (e: MessageEvent) => void }> = [];

      const finish = () => {
        if (isDone) return;
        isDone = true;
        // Mark any remaining pending as timeout
        report.results.forEach(r => {
          if (r.status === 'pending') r.status = 'timeout';
        });
        // Remove our temporary listeners
        listeners.forEach(({ ws, handler }) => {
          try { ws.removeEventListener('message', handler); } catch (_) {}
        });
        resolve(report);
      };

      this.wsClients.forEach((ws, idx) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          if (report.results[idx]) report.results[idx].status = 'error';
          return;
        }

        const handler = (e: MessageEvent) => {
          try {
            const msg = JSON.parse(e.data);
            // NIP-20 OK: ["OK", event_id, true/false, message]
            if (Array.isArray(msg) && msg[0] === 'OK' && msg[1] === eventId) {
              const success = msg[2] === true;
              const message = msg[3];
              
              if (report.results[idx]) {
                report.results[idx].status = success ? 'ok' : 'error';
                report.results[idx].message = message;
              }
              
              console.log(`Relay ${allRelays[idx].url} responded to ${eventId}: ${success ? 'OK' : 'FAIL'} ${message || ''}`);

              // If at least one relay confirmed OK, we can resolve early to keep things snappy, 
              // BUT we keep the listeners active for a bit more to collect other relay results if they are fast.
              if (success && !isDone) {
                 // Wait another 300ms to see if more "OK"s come in before finishing the promise
                 setTimeout(finish, 300);
              }
            }
          } catch (_) {}
        };
        ws.addEventListener('message', handler);
        listeners.push({ ws, handler });
      });

      // Broadcast the event and populate outbox report/listeners
      this.broadcastEvent(signedEvent, report, listeners);

      // Final resolve after 5s regardless — don't stall the user forever
      setTimeout(finish, 5000);
    });
  }

  public registerCallbacks(
    onTrack: (track: Track) => void,
    onPlaylist: (playlist: Playlist) => void,
    onStatus?: (status: UserStatus) => void,
    onLivePlaylist?: (pk: string, queue: Track[], title: string, createdAt: number, roomId: string) => void,
    onLiveState?: (pk: string, state: any, createdAt: number, roomId: string) => void,
    onLiveChat?: (pk: string, msg: any) => void
  ) {
    this.onTrackCallback = onTrack;
    this.onPlaylistCallback = onPlaylist;
    if (onStatus) this.onStatusCallback = onStatus;
    if (onLivePlaylist) this.onLivePlaylistCallback = onLivePlaylist;
    if (onLiveState) this.onLiveStateCallback = onLiveState;
    if (onLiveChat) this.onLiveChatCallback = onLiveChat;
  }

  public registerProfileCallback(cb: (profile: Partial<NostrProfile>) => void) {
    this.onProfileCallback = cb;
  }

  public setLastKnownTimestamp(ts: number) {
    const now = Math.floor(Date.now() / 1000);
    // Safety check: don't accept timestamps more than 1 hour in the future
    if (ts > this.lastEventTimestamp && ts < now + 3600) {
      this.lastEventTimestamp = ts;
      
      // Throttle localStorage writes to once every 2 seconds to avoid blocking during massive scans
      if (Date.now() - this.lastTimestampWrite > 2000) {
        localStorage.setItem('gruuv_last_sync_timestamp', String(this.lastEventTimestamp));
        this.lastTimestampWrite = Date.now();
      }
    }
  }

  public stopScan() {
    this.scanAborted = true;
    console.log('Scan abort signal sent.');
  }

  private subscribeToUserMusicData(ws: WebSocket) {
    if (!this.activePubkey || ws.readyState !== WebSocket.OPEN) return;
    
    const musicSub = [
      'REQ',
      `user_music_${this.activePubkey.slice(0, 8)}`,
      {
        authors: [this.activePubkey],
        kinds: [30004, 36787, 1063, 34139],
        limit: 200
      }
    ];
    try {
      ws.send(JSON.stringify(musicSub));
    } catch (_) {}
  }

  // Connects to all active relays
  public connect() {
    const allRelays = this.getSettings().relays;
    allRelays.forEach((relay, idx) => {
      this.connectToRelay(relay, idx);
    });
  }

  private connectToRelay(relay: NostrRelay, index: number) {
    if (relay.status === 'connecting' || relay.status === 'connected') return;

    relay.status = 'connecting';
    this.updateRelayStatus();

    try {
      const ws = new WebSocket(relay.url);
      this.wsClients[index] = ws;

      ws.onopen = () => {
        relay.status = 'connected';
        relay.connected = true;
        this.updateRelayStatus();

        // If we have a pending status update, publish it now that we have a connection
        if (this.pendingStatusUpdate) {
          const { track, expiration } = this.pendingStatusUpdate;
          this.pendingStatusUpdate = null; // Clear it before calling to avoid loops
          this.publishUserStatus(track, expiration).catch(() => {});
        }

        // Subscribe to Music Tracks, Playlists and User Statuses (NIP-38)
        const tracksSub = ['REQ', 'gruuv_tracks', { kinds: [36787, 1063, 34139], '#t': ['gruuv', 'grooveblossom'], limit: 250 }];
        const statusSub = ['REQ', 'gruuv_statuses', { kinds: [30315], '#d': ['music', 'general'], limit: 100 }];
        const liveDiscoverySub = ['REQ', 'gruuv_live_rooms', { kinds: [32401, 32402, 22402], '#t': ['gruuv-live-room'], limit: 100 }];
        const communitySub = ['REQ', 'gruuv_global_community', { kinds: [30000], '#d': ['gruuv community'], limit: 500 }];

        ws.send(JSON.stringify(tracksSub));
        try { ws.send(JSON.stringify(statusSub)); } catch (_) {}
        try { ws.send(JSON.stringify(liveDiscoverySub)); } catch (_) {}
        try { ws.send(JSON.stringify(communitySub)); } catch (_) {}

        // Send active user profile config subscription (Kind 10002 and Kind 10063) if logged in
        if (this.activePubkey) {
          const profileSub = [
            'REQ',
            `user_data_${this.activePubkey.slice(0, 8)}`,
            {
              authors: [this.activePubkey],
              kinds: [0, 10002, 10063, 30000],
              limit: 10
            }
          ];
          try {
            ws.send(JSON.stringify(profileSub));
          } catch (_) {}
          
          this.subscribeToUserMusicData(ws);
        }
      };

      ws.onmessage = (event) => {
        this.handleRelayMessage(event.data);
      };

      ws.onerror = () => {
        relay.status = 'error';
        relay.connected = false;
        this.updateRelayStatus();
      };

      ws.onclose = () => {
        relay.status = 'disconnected';
        relay.connected = false;
        this.updateRelayStatus();
      };
    } catch (e) {
      relay.status = 'error';
      relay.connected = false;
      this.updateRelayStatus();
    }
  }

  /**
   * Delta Sync: Forward sync from the last known timestamp.
   * Efficiently fetches only NEW events added since the last session.
   */
  public async deltaSync(since?: number): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    const syncSince = since || this.lastEventTimestamp || (now - 86400 * 7);
    this.scanAborted = false; // Reset abort flag
    
    // Ensure we have connections before sending REQ
    const anyConnected = this.connectionSettings.relays.some(r => r.connected) || this.transientRelays.some(r => r.connected);
    if (!anyConnected) {
      console.log('No relays connected yet. Waiting 1.5s before automated sync...');
      await this.sleep(1500);
    }

    console.log(`Performing automated delta sync since: ${new Date(syncSince * 1000).toLocaleString()}`);

    const syncSub = [
      'REQ',
      `delta_${Math.random().toString(36).substr(2, 4)}`,
      {
        kinds: [36787, 1063, 34139],
        '#t': ['gruuv', 'grooveblossom'],
        since: syncSince
      }
    ];

    const subId = syncSub[1];
    const relayPromises: Promise<void>[] = [];

    // Track which relays have responded with EOSE
    this.wsClients.forEach((ws) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        relayPromises.push(new Promise((resolve) => {
          let onMessage: (event: MessageEvent) => void;
          const timeout = setTimeout(() => {
            if (ws) {
              try { ws.removeEventListener('message', onMessage); } catch (_) {}
              try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
            }
            resolve();
          }, 8000); // 8s timeout for delta sync
          
          onMessage = (event: MessageEvent) => {
            try {
              const data = JSON.parse(event.data);
              if (data[0] === 'EOSE' && data[1] === subId) {
                try { ws.removeEventListener('message', onMessage); } catch (_) {}
                clearTimeout(timeout);
                try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
                resolve();
              }
            } catch (_) {}
          };
          
          ws.addEventListener('message', onMessage);
          ws.send(JSON.stringify(syncSub));
        }));
      }
    });

    if (relayPromises.length > 0) {
      await Promise.all(relayPromises);
    }
    
    localStorage.setItem('gruuv_last_sync_timestamp', String(this.lastEventTimestamp));
    console.log('Delta sync complete.');
  }

  /**
   * Light Scan: Fast backward scan to refresh music library state.
   * Now exhaustive: continues until no more events found on connected relays.
   */
  public async lightScan(): Promise<void> {
    console.log('Performing manual light scan (exhaustive backward refresh)...');
    this.scanAborted = false;

    const scanRelay = (ws: WebSocket, url: string): Promise<void> => {
      return new Promise((resolve) => {
        let currentUntil = Math.floor(Date.now() / 1000);
        let relayEvents = 0;
        let activeSubId: string | null = null;
        let onMessage: ((event: MessageEvent) => void) | null = null;

        const cleanup = () => {
          if (activeSubId && ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify(['CLOSE', activeSubId]));
            } catch (_) {}
          }
          if (onMessage && ws) {
            try { ws.removeEventListener('message', onMessage); } catch (_) {}
          }
        };

        const fetchNextBatch = () => {
          if (!ws || ws.readyState !== WebSocket.OPEN || this.scanAborted) {
            cleanup();
            return resolve();
          }
          
          const subId = `light_${Math.random().toString(36).substr(2, 4)}`;
          activeSubId = subId;
          let batchCount = 0;
          let oldestInBatch = currentUntil;

          onMessage = (event: MessageEvent) => {
            try {
              this.handleRelayMessage(event.data);

              const data = JSON.parse(event.data);
              if (data[0] === 'EVENT' && data[1] === subId) {
                batchCount++;
                relayEvents++;
                const createdAt = data[2].created_at;
                if (createdAt < oldestInBatch) oldestInBatch = createdAt;
              } else if (data[0] === 'EOSE' && data[1] === subId) {
                cleanup();
                
                // If we found events and not aborted, keep going backwards until exhaustive
                if (batchCount > 0 && oldestInBatch < currentUntil && !this.scanAborted) {
                  currentUntil = oldestInBatch;
                  // Small yield to prevent main thread saturation
                  setTimeout(fetchNextBatch, 50);
                } else {
                  resolve();
                }
              }
            } catch (_) {
              cleanup();
              resolve();
            }
          };

          ws.addEventListener('message', onMessage);
          ws.send(JSON.stringify(['REQ', subId, {
            kinds: [36787, 1063, 34139],
            '#t': ['gruuv', 'grooveblossom'],
            until: currentUntil - 1,
            limit: 250
          }]));
        };

        fetchNextBatch();

        // Safety timeout for each relay (5 minutes for deep exhaustive scans)
        setTimeout(() => {
          cleanup();
          resolve();
        }, 300000);
      });
    };

    const promises = this.wsClients
      .filter(ws => ws && ws.readyState === WebSocket.OPEN)
      .map((ws, idx) => scanRelay(ws, this.getSettings().relays[idx]?.url || 'unknown'));

    if (promises.length > 0) {
      await Promise.all(promises);
    }
    
    // Also re-request personal music data
    if (this.activePubkey) {
      this.wsClients.forEach(ws => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          this.subscribeToUserMusicData(ws);
        }
      });
    }

    localStorage.setItem('gruuv_last_sync_timestamp', String(this.lastEventTimestamp));
    console.log('Manual light scan complete.');
  }

  private updateRelayStatus() {
    // Notify any subscribers by saving settings again to keep state synced
    localStorage.setItem('gruuv_nostr_settings', JSON.stringify(this.connectionSettings));
    if (this.onSettingsUpdateCallback) {
      this.onSettingsUpdateCallback(this.getSettings());
    }
  }

  private reconnectAll() {
    // Clean old
    this.wsClients.forEach(ws => {
      try {
        if (ws) ws.close();
      } catch (e) {}
    });
    this.wsClients = [];
    
    // Clear status for all relays
    this.connectionSettings.relays.forEach(r => {
      r.connected = false;
      r.status = 'disconnected';
    });
    this.transientRelays.forEach(r => {
      r.connected = false;
      r.status = 'disconnected';
    });
    
    this.connect();
  }

  private handleRelayMessage(rawMessage: string) {
    this.messageQueue.push(rawMessage);
    if (!this.isProcessingQueue) {
      this.isProcessingQueue = true;
      setTimeout(() => this.processMessageQueue(), 0);
    }
  }

  private async processMessageQueue() {
    const BATCH_SIZE = 500;
    while (this.messageQueue.length > 0) {
      const batch = this.messageQueue.splice(0, BATCH_SIZE);
      for (const rawMessage of batch) {
        try {
          this.handleRelayMessageImmediate(rawMessage);
        } catch (e) {
          console.warn('Failed to handle relay message:', e);
        }
      }
      // Yield to the main thread / browser event loop
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    this.isProcessingQueue = false;
  }

  private handleRelayMessageImmediate(rawMessage: string) {
    try {
      const message = JSON.parse(rawMessage);
      if (!Array.isArray(message)) return;

      const [type, filterOrId, event] = message;

      if (type === 'EVENT' && event && typeof event === 'object') {
        const { kind, tags, id, pubkey, created_at, content } = event;

        if (id && typeof id === 'string') {
          if (this.seenEventIds.has(id)) return;
          this.seenEventIds.add(id);
          if (this.seenEventIds.size > 5000) {
            const firstVal = this.seenEventIds.values().next().value;
            if (firstVal) this.seenEventIds.delete(firstVal);
          }
        }

        if (kind === 0) {
          // Kind 0: Nostr profile metadata — parse and broadcast to UI
          try {
            const meta = JSON.parse(content || '{}');
            const updated: Partial<NostrProfile> = {
              pubkey,
              npub: nip19.npubEncode(pubkey),
              createdAt: created_at
            };
            updated.name = meta.name || meta.display_name || `npub1${pubkey.slice(0, 8)}`;
            if (meta.picture) updated.picture = meta.picture;
            if (meta.banner) updated.banner = meta.banner;
            if (meta.about) updated.about = meta.about;
            if (meta.lud16) updated.lud16 = meta.lud16;
            if (meta.nip05 && !updated.lud16) updated.lud16 = meta.nip05;

            // Merge into active profile if it's us and newer (or same timestamp to pick up new parsed fields like banner)
            if (this.activeProfile && pubkey === this.activePubkey) {
              if (this.activeProfile.createdAt && created_at < this.activeProfile.createdAt) {
                return;
              }
              this.activeProfile = { ...this.activeProfile, ...updated };
              localStorage.setItem('gruuv_active_profile', JSON.stringify(this.activeProfile));
            }

            if (this.onProfileCallback) this.onProfileCallback(updated);
          } catch (_) {}
          return;
        } else if (kind === 1063 || kind === 36787) {
          // Parse NIP-94 File Metadata (1063) or Addressable Music Track (36787)
          const urlTag = tags.find((t: string[]) => t[0] === 'url');
          if (!urlTag || !urlTag[1]) return;

          // STRICT FILTER: Match only our app tags or belong to the active user
          const hasAppTag = tags.some((t: string[]) => t[0] === 't' && ['gruuv', 'grooveblossom'].includes(t[1]?.toLowerCase()));
          const isOwner = pubkey === this.activePubkey;
          if (!hasAppTag && !isOwner) return;

          const mimeTag = tags.find((t: string[]) => t[0] === 'm' || t[0] === 'format');
          const isAudio = mimeTag && mimeTag[1] && (mimeTag[1].startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'webm'].includes(mimeTag[1].toLowerCase()));
          // Even if mime missing, if url looks like audio, accept it. 
          // For Kind 36787 (addressable music track), we assume it's audio if kind matches.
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
          
          // Efficiently collect fallback URLs and fallback genre in a single pass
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
            sha256: hashTag ? hashTag[1] : undefined,
            image: sanitizeArtworkUrl(thumbTag ? thumbTag[1] : undefined),
            fallbackUrls: fallbackUrls.length > 0 ? fallbackUrls : undefined,
            source: 'nostr',
            createdAt: created_at,
            deleted: isDeletedTag,
            zapsCount: 0,
            likesCount: 0,
            commentsCount: 0
          };

          if (this.onTrackCallback) this.onTrackCallback(track);
        } else if (kind === 34139) {
          // Parse Playlist (Kind 34139 Music Playlist)
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (!dTag) return;

          // Keep playlists strictly specific to gruuv/grooveblossom or user's own
          const hasAppTag = tags.some((t: string[]) => t[0] === 't' && (t[1]?.toLowerCase() === 'gruuv' || t[1]?.toLowerCase() === 'grooveblossom'));
          const isOwner = pubkey === this.activePubkey;
          if (!hasAppTag && !isOwner) return;

          const titleTag = tags.find((t: string[]) => t[0] === 'title');
          const descTag = tags.find((t: string[]) => t[0] === 'description');
          const imageTag = tags.find((t: string[]) => t[0] === 'image');
          const altTag = tags.find((t: string[]) => t[0] === 'alt');
          const isDeletedTag = tags.some((t: string[]) => t[0] === 'deleted');
          
          // Gather references to tracks using "a" tags: 36787:<pubkey>:<d-tag>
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

          if (this.onPlaylistCallback) this.onPlaylistCallback(playlist);
        } else if (kind === 30315) {
          // Parse User Status (NIP-38)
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

          if (this.onStatusCallback) this.onStatusCallback(status);
        } else if (kind === 32401) {
          // Live Station Playlist
          try {
            const dTag = tags.find((t: any) => t[0] === 'd')?.[1];
            const title = tags.find((t: any) => t[0] === 'title')?.[1] || 'Live Station';
            if (dTag && this.onLivePlaylistCallback) {
              const queue = JSON.parse(content);
              this.onLivePlaylistCallback(pubkey, queue, title, created_at, dTag);
            }
          } catch (_) {}
        } else if (kind === 32402) {
          // Live Playback State
          try {
            const dTag = tags.find((t: any) => t[0] === 'd')?.[1];
            if (dTag && this.onLiveStateCallback) {
              const state = JSON.parse(content);
              this.onLiveStateCallback(pubkey, state, created_at, dTag);
            }
          } catch (_) {}
        } else if (kind === 22402) {
          // Live Chat
          const dTag = tags.find(t => t[0] === 'd')?.[1];
          if (dTag && this.onLiveChatCallback) {
            this.onLiveChatCallback(pubkey, { id, content, createdAt: created_at, roomId: dTag });
          }
        } else if (kind === 10002) {
          // Parse NIP-65 Relay List Metadata for Outbox
          const discovered: {url: string, read: boolean, write: boolean}[] = [];
          tags.forEach((t: string[]) => {
            if (t[0] === 'r' && t[1]) {
              let relayUrl = t[1].trim();
              if (relayUrl.startsWith('http://')) relayUrl = relayUrl.replace('http://', 'ws://');
              if (relayUrl.startsWith('https://')) relayUrl = relayUrl.replace('https://', 'wss://');
              if (!relayUrl.startsWith('ws://') && !relayUrl.startsWith('wss://')) {
                relayUrl = 'wss://' + relayUrl;
              }
              const marker = t[2]; // 'read' or 'write' (if omitted, it represents both read and write)
              discovered.push({
                url: relayUrl,
                read: !marker || marker === 'read',
                write: !marker || marker === 'write'
              });
            }
          });

          const writeRelays = discovered.filter(r => r.write).map(r => r.url);

          if (pubkey === this.activePubkey) {
            if (created_at <= this.lastRelayListUpdate) return;
            this.lastRelayListUpdate = created_at;

            // Update legacy outboxRelays list for publishing fallback logic
            if (writeRelays.length > 0) {
              const cleaned = Array.from(new Set(writeRelays));
              this.outboxRelays = cleaned;
              console.log('Successfully parsed user NIP-65 Outbox write relays:', cleaned);
              
              // Cache dynamically discovered relays to the active profile for next reload
              if (this.activeProfile) {
                this.activeProfile.outboxRelays = cleaned;
                localStorage.setItem('gruuv_active_profile', JSON.stringify(this.activeProfile));
              }
            }

            // Dynamically add and connect to all discovered NIP-65 relays as transient (session-only)
            let changed = false;
            discovered.forEach(dr => {
              const normalizedUrl = dr.url.toLowerCase().replace(/\/$/, '');
              const allCurrentRelays = this.getSettings().relays;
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
                this.transientRelays.push(newRelay);
                const newIdx = this.connectionSettings.relays.length + this.transientRelays.length - 1;
                this.connectToRelay(newRelay, newIdx);
                changed = true;
              }
            });

            if (changed) {
              this.updateRelayStatus();
            }
          }
          
          // Always broadcast profile updates including relays if available
          if (this.onProfileCallback && writeRelays.length > 0) {
            this.onProfileCallback({ pubkey, outboxRelays: writeRelays });
          }
          return;
        } else if (kind === 10063) {
          // Parse Kind 10063 user Blossom Server List
          if (pubkey === this.activePubkey) {
            if (created_at <= this.lastBlossomListUpdate) return;
            this.lastBlossomListUpdate = created_at;

            const parsedServers: string[] = [];
            tags.forEach((t: string[]) => {
              if ((t[0] === 'server' || t[0] === 'r') && t[1]) {
                const urlStr = t[1].trim();
                if (urlStr.startsWith('http')) {
                  parsedServers.push(urlStr.replace(/\/$/, ''));
                }
              }
            });

            // Also inspect event content line-by-line just in case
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
              const currentServers = this.connectionSettings.blossomServers;
              const isDifferent = uniqueServers.length !== currentServers.length || !uniqueServers.every(s => currentServers.includes(s));
              
              if (isDifferent) {
                this.connectionSettings.blossomServers = uniqueServers;
                // Save silently without triggering reconnectAll()
                localStorage.setItem('gruuv_nostr_settings', JSON.stringify(this.connectionSettings));
                if (this.onSettingsUpdateCallback) {
                  this.onSettingsUpdateCallback(this.connectionSettings);
                }
                console.log('Successfully set user custom Blossom servers from kind 10063:', uniqueServers);
              }
            }
          }
        } else if (kind === 30000) {
          // Parse NIP-51 Community People List
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (dTag && dTag[1] === 'gruuv community') {
            const lastUpdate = this.lastCommunityListUpdates.get(pubkey) || 0;
            if (created_at <= lastUpdate) return;
            this.lastCommunityListUpdates.set(pubkey, created_at);

            const memberPubkeys = tags
              .filter((t: string[]) => t[0] === 'p' && t[1])
              .map((t: string[]) => t[1]);

            if (pubkey === this.activePubkey) {
              if (created_at > this.lastCommunityListUpdate) {
                this.lastCommunityListUpdate = created_at;
                this.communityList = memberPubkeys;
                localStorage.setItem(`gruuv_community_list_${this.activePubkey}`, JSON.stringify(memberPubkeys));
                console.log('Successfully parsed user NIP-51 Community People List:', memberPubkeys);
                if (this.onCommunityListCallback) {
                  this.onCommunityListCallback(memberPubkeys);
                }
              }
            }

            if (this.onGlobalCommunityListCallback) {
              this.onGlobalCommunityListCallback(pubkey, memberPubkeys);
            }
          }
        } else if (kind === 30004) {
          const dTag = tags.find((t: string[]) => t[0] === 'd');
          if (dTag && dTag[1] === 'gruuv-profile') {
            const lastUpdate = this.musicalProfilesUpdateTimes[pubkey] || 0;
            if (created_at > lastUpdate) {
              this.musicalProfilesUpdateTimes[pubkey] = created_at;
              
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

              this.musicalProfiles[pubkey] = profile;

              if (pubkey === this.activePubkey) {
                this.lastMusicalProfileUpdate = created_at;
                this.musicalProfile = profile;
                localStorage.setItem(`gruuv_musical_profile_${this.activePubkey}`, JSON.stringify(profile));
                if (this.onMusicalProfileCallback) {
                  this.onMusicalProfileCallback(profile);
                }
              }

              if (this.onGlobalMusicalProfilesCallback) {
                this.onGlobalMusicalProfilesCallback({ ...this.musicalProfiles });
              }
            }
          }
        }
      }
    } catch (e) {
      // Message parsing failed
    }
  }

  public get getCommunityList(): string[] {
    return this.communityList;
  }

  public registerCommunityListCallback(cb: (pubkeys: string[]) => void) {
    this.onCommunityListCallback = cb;
    cb(this.communityList);
  }

  public get getMusicalProfile(): MusicalProfile | null {
    return this.musicalProfile;
  }

  public registerMusicalProfileCallback(cb: (profile: MusicalProfile | null) => void) {
    this.onMusicalProfileCallback = cb;
    cb(this.musicalProfile);
  }

  public registerGlobalMusicalProfilesCallback(cb: (profiles: Record<string, MusicalProfile>) => void) {
    this.onGlobalMusicalProfilesCallback = cb;
    cb(this.musicalProfiles);
  }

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

    // Check extension
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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

    // Local private key signing fallback
    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pubkey = this.activeProfile.pubkey;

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
      const report = await this.publishWithConfirmation(signedEvent);
      console.log('Musical profile broadcast report:', report);
      
      // Update local state proactively
      this.lastMusicalProfileUpdate = timestamp;
      this.musicalProfile = profile;
      localStorage.setItem(`gruuv_musical_profile_${this.activePubkey}`, JSON.stringify(profile));
      if (this.onMusicalProfileCallback) {
        this.onMusicalProfileCallback(profile);
      }
      
      return signedEvent;
    } else {
      throw new Error('Unable to sign musical profile event. No private key or extension found.');
    }
  }

  public registerGlobalCommunityListCallback(cb: (pubkey: string, followedPubkeys: string[]) => void) {
    this.onGlobalCommunityListCallback = cb;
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

    // Check extension
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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

    // Local private key signing fallback
    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pubkey = this.activeProfile.pubkey;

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
      const report = await this.publishWithConfirmation(signedEvent);
      console.log('Community list broadcast report:', report);
      return signedEvent;
    } else {
      throw new Error('Unable to sign community list event. No private key or extension found.');
    }
  }

  public async toggleFollowUser(targetPubkey: string): Promise<string[]> {
    if (!this.activePubkey) {
      throw new Error('User must be logged in to follow/unfollow');
    }
    const newList = this.communityList.includes(targetPubkey)
      ? this.communityList.filter(pk => pk !== targetPubkey)
      : [...this.communityList, targetPubkey];

    await this.publishCommunityList(newList);

    // Save to local cache
    this.communityList = newList;
    localStorage.setItem(`gruuv_community_list_${this.activePubkey}`, JSON.stringify(newList));

    if (this.onCommunityListCallback) {
      this.onCommunityListCallback(newList);
    }

    return newList;
  }

  // NIP-09 Delete Event
  public async deleteEvent(eventId: string, reason: string = 'User deleted'): Promise<void> {
    const timestamp = Math.floor(Date.now() / 1000);
    
    let signedEvent: any = null;

    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = {
          kind: 5,
          created_at: timestamp,
          content: reason,
          pubkey,
          tags: [
            ['e', eventId]
          ]
        };
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Real Nostr deletion failed or rejected by user.', err);
      }
    }

    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pubkey = this.activeProfile.pubkey;
        const rawEvent = {
          kind: 5,
          created_at: timestamp,
          content: reason,
          pubkey,
          tags: [
            ['e', eventId]
          ]
        };
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Failed to sign deletion event locally:', err);
      }
    }

    if (signedEvent) {
      await this.publishWithConfirmation(signedEvent);
    }
  }

  // Update a track using NIP-09 deletion (for 1063) or NIP-33 replacement (for 36787)
  public async updateTrack(
    oldTrack: Track,
    trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'>,
    authorProfile: { pubkey: string; name: string }
  ): Promise<Track> {
    if (oldTrack.eventKind === 1063) {
      // 1. Delete old track event
      await this.deleteEvent(oldTrack.id, 'Updating metadata');
    }
    
    // 2. Publish new track event (if it had a dTag, pass it to preserve the identity)
    return this.publishTrack({ ...trackData, dTag: oldTrack.dTag }, authorProfile);
  }

  // Soft-delete a track by publishing a new version with a ["deleted"] tag
  public async softDeleteTrack(
    track: Track,
    authorProfile: { pubkey: string; name: string }
  ): Promise<Track> {
    const timestamp = Math.floor(Date.now() / 1000);
    const dTag = track.dTag || `track-${Math.random().toString(36).substr(2, 9)}`;

    // Build base track data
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

    // Extension signing
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Extension soft-delete failed. Trying local profile...', err);
      }
    }

    // Local signing
    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pubkey = this.activeProfile.pubkey;
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Local soft-delete signing failed:', err);
      }
    }

    if (signedEvent) {
      await this.publishWithConfirmation(signedEvent);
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

  // Real or mock publishing
  public async publishTrack(
    trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'>,
    authorProfile: { pubkey: string; name: string },
    uploadReport?: UploadReport,
    tempPrivKey?: string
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

    const fallbackAudioUrls: string[] = [];
    const allMirrorResults: Array<{ server: string; status: 'ok' | 'skipped' | 'failed'; message?: string }> = [];

    // Trigger background mirroring to other configured Blossom servers
    try {
      if (track.url && track.sha256) {
        const audioResults = await this.mirrorToAllBlossomServers(track.url, track.sha256, tempPrivKey, track.size);
        allMirrorResults.push(...audioResults);
        
        audioResults.forEach(r => {
          if (r.status === 'ok' || (r.status === 'skipped' && r.message !== 'Source server')) {
            fallbackAudioUrls.push(`${r.server}/${track.sha256}`);
          }
        });
      }
      if (track.image && track.image.startsWith('http')) {
        const coverMatch = track.image.match(/([a-f0-9]{64})/i);
        if (coverMatch) {
          const coverResults = await this.mirrorToAllBlossomServers(track.image, coverMatch[1], tempPrivKey);
          // Tag cover results for clarity
          coverResults.forEach(r => { r.message = `[cover] ${r.message || r.status}`; });
          allMirrorResults.push(...coverResults);
        }
      }
    } catch (e) {
      console.warn('Mirroring error (non-fatal):', e);
    }

    // Attach mirror results to the upload report
    if (track.lastUploadReport && allMirrorResults.length > 0) {
      track.lastUploadReport.mirrorResults = allMirrorResults;
    } else if (uploadReport && allMirrorResults.length > 0) {
      uploadReport.mirrorResults = allMirrorResults;
      track.lastUploadReport = uploadReport;
    }

    const buildRawEvent = (pubkey: string) => {
      const raw = {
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
      
      if (track.albumArtist) {
        raw.tags.push(['albumArtist', track.albumArtist]);
      }
      if (track.mime) {
        raw.tags.push(['m', track.mime]);
      }
      if (track.bitrate) {
        raw.tags.push(['bitrate', track.bitrate]);
      }

      if (track.trackNumber) {
        raw.tags.push(['track_number', track.trackNumber]);
      }
      if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') {
        raw.tags.push(['disc_number', track.discNumber]);
      }
      if (track.genre) {
        raw.tags.push(['genre', track.genre]);
        raw.tags.push(['t', track.genre.toLowerCase()]);
      }
      if (track.image) {
        raw.tags.push(['image', track.image]);
      }
      if (track.sha256) {
        raw.tags.push(['x', track.sha256]);
      }
      if (track.year) {
        raw.tags.push(['released', `${track.year}-01-01`]);
      }

      // Add fallback tags for successfully mirrored audio
      // DEDUPLICATE: Ensure primary URL is not added as a fallback
      const uniqueFallbacks = Array.from(new Set(fallbackAudioUrls))
        .filter(url => {
          const cleanF = url.replace(/\/+$/, '').toLowerCase();
          const cleanT = track.url.replace(/\/+$/, '').toLowerCase();
          if (cleanF === cleanT) return false;
          
          // Robust check: if they share the same hostname and the fallback is a substring of the primary (e.g. blossom standard vs .mp3 extension)
          try {
            const uf = new URL(url);
            const ut = new URL(track.url);
            if (uf.hostname === ut.hostname && (cleanT.includes(cleanF) || cleanF.includes(cleanT))) return false;
          } catch (_) {}
          
          return true;
        });

      uniqueFallbacks.forEach(url => {
        raw.tags.push(['fallback', url]);
      });

      return raw;
    };

    // If extension exists and user wants to publish to real Nostr
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const rawEvent = buildRawEvent(pubkey);
        // Sign via browser extension
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Real Nostr publish failed or rejected by user. Failing back to local profiles signing...', err);
      }
    }

    // Local private key signing fallback
    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pubkey = this.activeProfile.pubkey;
        const rawEvent = buildRawEvent(pubkey);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Failed to sign file metadata event locally:', err);
      }
    }

    if (signedEvent) {
      // Broadcast to standard and outbox relays and wait for confirmation
      const report = await this.publishWithConfirmation(signedEvent);

      // Consistently use dTag as the ID for Kind 36787 to match handleRelayMessage
      track.id = dTag;
      track.pubkey = signedEvent.pubkey;
      track.source = 'nostr';
      track.lastPublishReport = report;
      _localTracks.unshift(track);
      return track;
    }

    // Default: local mock-relays cache broadcast
    _localTracks.unshift(track);
    return track;
  }

  public async publishPlaylist(playlist: Playlist, tracks?: Track[]): Promise<Playlist> {
    const timestamp = Math.floor(Date.now() / 1000);
    let signedEvent: any = null;
    const dTagValue = playlist.dTag || `playlist-${Math.random().toString(36).substr(2, 5)}`;
    
    // Silent Data Cleaner: Purge blob: and stale art before publishing
    playlist.image = sanitizeArtworkUrl(playlist.image);
    
    // Build lookup maps for matching tracks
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

      // Add track references: a tag in format 36787:<pubkey>:<d-tag>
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

    // Check extension
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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

    // Local private key signing fallback
    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pubkey = this.activeProfile.pubkey;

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
      // Send to standard and outbox relays and wait for confirmation
      await this.publishWithConfirmation(signedEvent);

      playlist.id = dTagValue;
      playlist.creator = signedEvent.pubkey;
      playlist.isPublic = true;
      playlist.dTag = dTagValue;
      
      // Replace or push in local cache
      const index = _localPlaylists.findIndex(p => p.id === playlist.id);
      if (index !== -1) {
        _localPlaylists[index] = playlist;
      } else {
        _localPlaylists.push(playlist);
      }
      return playlist;
    }

    playlist.id = playlist.id || `local-plist-${Math.random().toString(36).substr(2, 9)}`;
    // Store locally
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
    let pubkey = this.activeProfile?.pubkey || this.activePubkey;

    if (!pubkey) return false;

    // 1. Build Kind 5 (Hard Deletion)
    const deleteTags = [
      ['a', `34139:${pubkey}:${dTag}`]
    ];
    if (playlist.eventId) {
      deleteTags.push(['e', playlist.eventId]);
    }

    // 2. Build Kind 34139 Tombstone (Soft Deletion)
    const tombstoneTags = [
      ['d', dTag],
      ['title', playlist.title],
      ['description', playlist.description],
      ['alt', `Deleted Playlist: ${playlist.title}`],
      ['deleted'],
      ['t', 'gruuv']
    ];

    // Check extension
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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
          created_at: timestamp + 1, // Ensure tombstone is "newer"
          content: 'Playlist removed from library',
          pubkey,
          tags: tombstoneTags
        };
        signedTombstoneEvent = await ext.signEvent(rawTombstoneEvent);
      } catch (err) {
        console.warn('Playlist deletion sign rejected or failed via extension. Trying local signing...', err);
      }
    }

    // Local private key signing fallback
    if (!signedDeleteEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        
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
      if (signedDeleteEvent) await this.publishWithConfirmation(signedDeleteEvent);
      if (signedTombstoneEvent) await this.publishWithConfirmation(signedTombstoneEvent);
      
      // Update local cache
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

    if (this.activeProfile?.privkey) {
      signedEvent = finalizeEvent(rawEvent, hexToBytes(this.activeProfile.privkey));
    } else if (this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      signedEvent = await (window as any).nostr.signEvent(rawEvent);
    }

    if (signedEvent) return this.publishWithConfirmation(signedEvent);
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
    if (this.activeProfile?.privkey) {
      signedEvent = finalizeEvent(rawEvent, hexToBytes(this.activeProfile.privkey));
    } else if (this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      signedEvent = await (window as any).nostr.signEvent(rawEvent);
    }

    if (signedEvent) {
      this.broadcastEvent(signedEvent);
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
    if (this.activeProfile?.privkey) {
      signedEvent = finalizeEvent(rawEvent, hexToBytes(this.activeProfile.privkey));
    } else if (this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      signedEvent = await (window as any).nostr.signEvent(rawEvent);
    }

    if (signedEvent) {
      this.broadcastEvent(signedEvent);
      return signedEvent;
    }
  }

  // NIP-38 User Status broadcasting (Kind 30315) - SOCIAL PULSE ONLY
  public async publishUserStatus(track: Track | null, expiration?: number): Promise<PublishReport | null> {
    const timestamp = Math.floor(Date.now() / 1000);
    const pubkey = this.activeProfile?.pubkey || this.activePubkey;
    if (!pubkey) return null;

    // Check if we have at least one open connection. If not, queue the update.
    const hasConnection = this.wsClients.some(ws => ws && ws.readyState === WebSocket.OPEN);
    if (!hasConnection) {
      console.log('No active connections for status update. Queuing for later...');
      this.pendingStatusUpdate = { track, expiration };
      return null;
    }

    const buildRawEvent = (pk: string) => {
      const tags: string[][] = [
        ['d', 'music'],
        ['t', 'music'],
        ['t', 'gruuv']
      ];
      
      if (track) {
        // Alignment with Spec: title, artist, image tags
        tags.push(['title', track.title]);
        tags.push(['artist', track.artist]);
        if (track.image) tags.push(['image', track.image]);

        // Link to the track using an 'a' tag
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

    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pk = await ext.getPublicKey();
        const rawEvent = buildRawEvent(pk);
        signedEvent = await ext.signEvent(rawEvent);
      } catch (err) {
        console.warn('Status broadcast via extension failed or was rejected.', err);
      }
    }

    if (!signedEvent && this.activeProfile?.privkey) {
      try {
        const skBytes = hexToBytes(this.activeProfile.privkey);
        const pk = this.activeProfile.pubkey;
        const rawEvent = buildRawEvent(pk);
        signedEvent = finalizeEvent(rawEvent, skBytes);
      } catch (err) {
        console.error('Local status signing failed:', err);
      }
    }

    if (signedEvent) {
      console.log(`Publishing Kind 30315 status (${track ? 'Now Playing' : 'Cleared'})...`, signedEvent.id);
      return await this.publishWithConfirmation(signedEvent);
    }
    
    return null;
  }

  // NIP-01 Profile Metadata broadcasting (Kind 0)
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

    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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
      return await this.publishWithConfirmation(signedEvent);
    }
    
    return null;
  }

  // Helper to fetch an image from a URL and upload it to Blossom
  public async fetchAndUploadToBlossom(url: string): Promise<string> {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Failed to fetch image: ${response.statusText}`);
      const blob = await response.blob();
      const filename = url.split('/').pop()?.split('?')[0] || 'avatar.png';
      const file = new File([blob], filename, { type: blob.type });
      
      // Compute SHA256 for Blossom
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const sha256Hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

      const uploadReport = await this.uploadToBlossom(file, sha256Hex);
      return uploadReport.url;
    } catch (err) {
      console.error('Failed to fetch and upload to Blossom:', err);
      throw err;
    }
  }

  /**
   * Generates a BUD-01/02 compliant NIP-98 authorization header.
   * Handles non-ASCII characters safely and supports required 'server', 'u', and 'method' tags.
   */
  private async getBlossomAuthHeader(
    operation: 'upload' | 'mirror' | 'delete',
    sha256Hex?: string,
    targetServerUrl?: string,
    file?: { name: string; type: string; size: number },
    tempPrivKey?: string,
    method?: string,
    fullUrl?: string
  ): Promise<string> {
    const timestamp = Math.floor(Date.now() / 1000);
    const expiration = timestamp + 3600;
    const cleanServerUrl = targetServerUrl?.replace(/\/+$/, '');

    // Core tags first: t, expiration, then conditional size, then x
    const tags: string[][] = [
      ['t', operation],
      ['expiration', String(expiration)]
    ];

    if (file) {
      tags.push(['size', String(file.size)]);
    }

    if (sha256Hex) {
      tags.push(['x', sha256Hex]);
    }

    // Optional tags required by strict servers
    if (cleanServerUrl) {
      try {
        const urlObj = new URL(cleanServerUrl);
        tags.push(['server', urlObj.hostname]); // BUD-02: Must be domain name only
      } catch (e) {
        tags.push(['server', cleanServerUrl]);
      }
    }

    if (method) {
      tags.push(['method', method]);
    }
    if (fullUrl) {
      tags.push(['u', fullUrl]);
    }

    // OMIT 'name' and 'type' tags. 
    // Passing non-ASCII filenames breaks server-side NIP-01 canonicalization on many backends.

    // Use purely ASCII-safe static content strings to avoid JSON serialization discrepancies
    let contentStr = `Uploading ${sha256Hex || 'blob'}`;
    if (operation === 'delete') contentStr = `Delete Blossom blob`;
    if (operation === 'mirror') contentStr = `Mirroring to Blossom`;

    const authEvent = {
      kind: 24242,
      created_at: timestamp - 5, // Slight backdate to handle clock skew
      content: contentStr,
      tags
    };

    const encodeEvent = (event: any): string => {
      // Use TextEncoder + robust base64 to handle any non-ASCII characters safely
      const jsonStr = JSON.stringify(event);
      const uint8 = new TextEncoder().encode(jsonStr);
      let binString = '';
      for (let i = 0; i < uint8.length; i++) {
        binString += String.fromCharCode(uint8[i]);
      }
      return btoa(binString);
    };

    // 1. Paranoia Mode (Session Key)
    if (tempPrivKey) {
      const skBytes = hexToBytes(tempPrivKey);
      const signedAuthEvent = finalizeEvent(authEvent, skBytes);
      return `Nostr ${encodeEvent(signedAuthEvent)}`;
    }

    // 2. Browser Extension
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const signedAuthEvent = await ext.signEvent({ ...authEvent, pubkey });
        return `Nostr ${encodeEvent(signedAuthEvent)}`;
      } catch (err) {
        console.warn('Extension signing for Blossom auth failed, trying local key...', err);
      }
    }

    // 3. Local Private Key
    if (this.activeProfile?.privkey) {
      const skBytes = hexToBytes(this.activeProfile.privkey);
      const signedAuthEvent = finalizeEvent(authEvent, skBytes);
      return `Nostr ${encodeEvent(signedAuthEvent)}`;
    }

    throw new Error('A cryptographic signer is required for Blossom authentication.');
  }

  // Get deduplicated list of all known Blossom servers
  public getAllBlossomServers(): string[] {
    const defaultServers = DEFAULT_BLOSSOM_SERVERS;
    const userServers = this.connectionSettings.blossomServers || [];
    return Array.from(new Set([...defaultServers, ...userServers])).map(s => s.replace(/\/+$/, ''));
  }

  // Blossom file storage uploader mimicking standard NIP-98 authentication header setup
  public async uploadToBlossom(
    file: File, 
    sha256Hex: string,
    onProgress?: (percent: number) => void,
    tempPrivKey?: string,
    forcedServerUrl?: string
  ): Promise<UploadReport> {
    const blossomServer = forcedServerUrl || this.connectionSettings.blossomServers[0] || DEFAULT_BLOSSOM_SERVERS[0];
    const cleanServerUrl = blossomServer.replace(/\/+$/, '');
    
    let uploadSuccess = false;
    let result: any = null;
    let lastError: any = null;

    // Strategies in prioritized order
    const strategies = [
      { endpoint: `${cleanServerUrl}/upload`, method: 'PUT' as const },
      { endpoint: `${cleanServerUrl}/upload`, method: 'POST' as const },
      { endpoint: `${cleanServerUrl}/media`, method: 'PUT' as const },
      { endpoint: `${cleanServerUrl}/media`, method: 'POST' as const }
    ];

    for (const strategy of strategies) {
      if (uploadSuccess) break;

      // Generate a fresh auth header for each endpoint/method strategy
      const authHeader = await this.getBlossomAuthHeader('upload', sha256Hex, cleanServerUrl, file, tempPrivKey, strategy.method, strategy.endpoint);

      for (const prefix of ['Nostr ', 'Blossom ']) {
        const currentHeader = authHeader.replace(/^Nostr /, prefix);
        try {
          console.log(`Attempting ${strategy.method} to ${strategy.endpoint} with auth prefix "${prefix}"...`);
          result = await uploadWithXHR(
            strategy.endpoint,
            strategy.method,
            file,
            {
              'Authorization': currentHeader,
              'Content-Type': file.type || 'application/octet-stream'
            },
            onProgress
          );
          uploadSuccess = true;
          break;
        } catch (err: any) {
          const status = err?.message?.match(/status (\d+)/)?.[1];
          console.warn(`${strategy.method} to ${strategy.endpoint} with prefix "${prefix}" failed: Status ${status || 'unknown'}`);
          lastError = err;

          // Short-circuit: If the file is too big (413) or unsupported type (415), 
          // stop trying other strategies for THIS server.
          if (status === '413' || status === '415') {
            throw new Error(`Server policy rejection: ${status === '413' ? 'File too large' : 'Unsupported file type'}`);
          }

          // Optimization: If the endpoint itself doesn't exist (404), 
          // don't bother trying the other auth prefix for the SAME endpoint.
          if (status === '404') {
            console.log(`Endpoint ${strategy.endpoint} not found, skipping other auth variants.`);
            break; 
          }
        }
      }
    }

    if (!uploadSuccess) {
      throw new Error(`Upload failed on all strategies. Last error: ${lastError?.message || lastError}`);
    }

    let finalUrl = '';
    if (result) {
      if (typeof result === 'object' && result.url) finalUrl = result.url;
      else if (typeof result === 'string' && result.startsWith('http')) finalUrl = result;
    }
    
    return {
      url: finalUrl || `${cleanServerUrl}/${sha256Hex}`,
      server: cleanServerUrl,
      sha256: sha256Hex
    };
  }

  // Clone a track to the user's library (publish as a new Kind 36787 event under their pubkey)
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
      mime: track.mime
    };
    return await this.publishTrack(cloneData, profile);
  }

  // Mirror a single blob to a target Blossom server (BUD-04)
  public async mirrorToBlossom(
    targetServerUrl: string,
    sourceUrl: string,
    sha256Hex?: string,
    tempPrivKey?: string,
    size?: number
  ): Promise<string> {
    const cleanServerUrl = targetServerUrl.replace(/\/+$/, '');
    const mirrorUrl = `${cleanServerUrl}/mirror`;

    const performRequest = async (method: 'PUT' | 'POST', prefix: 'Nostr ' | 'Blossom ') => {
      // BUD-01/04: authorization header for mirroring MUST be a Kind 24242 event with 't' tag set to 'upload'
      const authHeader = await this.getBlossomAuthHeader(
        'upload',
        sha256Hex,
        cleanServerUrl,
        size ? ({ size } as any) : undefined,
        tempPrivKey,
        method,
        mirrorUrl
      );
      const header = authHeader.replace(/^Nostr /, prefix);

      const response = await fetch(mirrorUrl, {
        method,
        headers: {
          'Authorization': header,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ url: sourceUrl })
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errText}`);
      }
      
      const json = await response.json();
      return json.url || `${cleanServerUrl}/${json.sha256}`;
    };

    try {
      return await performRequest('PUT', 'Nostr ');
    } catch (err: any) {
      try {
        return await performRequest('PUT', 'Blossom ');
      } catch (err2: any) {
        try {
          return await performRequest('POST', 'Nostr ');
        } catch (err3: any) {
          throw new Error(`Mirror failed on all strategies: ${err3?.message || err3}`);
        }
      }
    }
  }

  // Background mirror a blob to all other configured Blossom servers
  public async mirrorToAllBlossomServers(
    sourceUrl: string,
    sha256Hex: string,
    tempPrivKey?: string,
    size?: number
  ): Promise<Array<{ server: string; status: 'ok' | 'skipped' | 'failed'; message?: string }>> {
    const defaultServers = DEFAULT_BLOSSOM_SERVERS;
    const userServers = this.connectionSettings.blossomServers || [];
    const allServers = Array.from(new Set([...defaultServers, ...userServers]));
    
    if (allServers.length === 0) return [];

    const mirrorPromises = allServers.map(async (server) => {
      const cleanServer = server.replace(/\/+$/, '');
      const ensureProtocol = (u: string) => u.startsWith('http') ? u : `https://${u}`;
      
      // Subdomain-aware skipping logic
      try {
        const sourceUrlObj = new URL(ensureProtocol(sourceUrl));
        const targetServerObj = new URL(ensureProtocol(cleanServer));
        const sourceHost = sourceUrlObj.hostname.toLowerCase();
        const targetHost = targetServerObj.hostname.toLowerCase();
        
        if (sourceHost === targetHost || sourceHost.endsWith('.' + targetHost) || targetHost.endsWith('.' + sourceHost)) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Source server' };
        }
      } catch (e) {
        if (sourceUrl.toLowerCase().includes(cleanServer.toLowerCase().replace(/^https?:\/\//, ''))) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Source server' };
        }
      }

      // Check if blob already exists on the target server (HEAD optimization)
      try {
        const headCheck = await fetch(`${cleanServer}/${sha256Hex}`, { method: 'HEAD' });
        if (headCheck.ok) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Already exists' };
        }
      } catch (_) {}

      // Try mirroring
      try {
        await this.mirrorToBlossom(cleanServer, sourceUrl, sha256Hex, tempPrivKey, size);
        return { server: cleanServer, status: 'ok' as const };
      } catch (mirrorErr: any) {
        return { server: cleanServer, status: 'failed' as const, message: mirrorErr?.message || String(mirrorErr) };
      }
    });

    return await Promise.all(mirrorPromises);
  }

  // Clone a playlist to the user's library
  // Also clones all tracks in the playlist that the user doesn't already own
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
        // We don't own this track, clone it
        const clonedTrack = await this.cloneTrackToLibrary(track, profile);
        newTrackIds.push(`36787:${clonedTrack.pubkey}:${clonedTrack.dTag}`);
        
        // Small delay between clones for extensions
        await this.sleep(350);
      } else {
        // We already own it, keep the reference in structured a-tag format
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

  // Get comments on a track (including standard mock feedback)
  public getComments(trackId: string): Comment[] {
    return _localComments[trackId] || [];
  }

  // Add Comment to track (or publish Kind 1 social text note tagging the song)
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

    // Update comment count on track if cached
    const track = _localTracks.find(t => t.id === trackId);
    if (track) {
      track.commentsCount += 1;
    }

    // Real Nostr Publish of a direct reply (Kind 1)
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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
        await this.publishWithConfirmation(signedEvent);
      } catch (e) {
        // Ignored
      }
    }

    return comment;
  }

  // Zap / Tip an artist on Nostr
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

    // Increment count
    const track = _localTracks.find(t => t.id === trackId);
    if (track) {
      track.zapsCount += amount;
    }

    // In a real Nostr setup, this triggers a lightning LNURL-pay invoice query 
    // to the artist's lud16 address (e.g. from their user profile metadata Event Kind 0)
    // Here we simulate the receipt invoice generation or pay confirmation.
    return zap;
  }

  public getZaps(trackId: string): Zap[] {
    return _localZaps[trackId] || [];
  }

  // Like track (Publish Kind 7 event)
  public async likeTrack(trackId: string, profile: NostrProfile): Promise<number> {
    const track = _localTracks.find(t => t.id === trackId);
    if (track) {
      track.likesCount += 1;
      
      // If real extension, publish reaction (Kind 7)
      if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
        try {
          const ext = (window as any).nostr;
          const pubkey = await ext.getPublicKey();
          const rawEvent = {
            kind: 7,
            created_at: Math.floor(Date.now() / 1000),
            content: '🤙',
            pubkey,
            tags: [
              ['e', trackId],
              ['k', '1063']
            ]
          };
          const signedEvent = await ext.signEvent(rawEvent);
          await this.publishWithConfirmation(signedEvent);
        } catch (e) {}
      }
      return track.likesCount;
    }
    return 0;
  }

  // Broadcast an existing track event to all relays (manual sync)
  public async broadcastExistingTrack(track: Track, profile: NostrProfile): Promise<PublishReport | null> {
    const timestamp = Math.floor(Date.now() / 1000);
    
    const rawEvent = {
      kind: track.eventKind || 36787,
      created_at: track.createdAt, // Keep original timestamp to avoid creating a new event version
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

    // Add format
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

    // We must use a signer since we are re-broadcasting. 
    // Ideally we would have the original signature, but since we don't store it, 
    // we re-sign with the same timestamp/data.
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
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
      return await this.publishWithConfirmation(signedEvent);
    }
    return null;
  }

  // Fetch older tracks for a specific author
  public fetchOlderUserTracks(pubkey: string, until: number, limit: number = 100) {
    console.log(`Requesting user tracks older than ${new Date(until * 1000).toISOString()}`);
    const paginationSub = [
      'REQ',
      `user_history_${until}`,
      {
        authors: [pubkey],
        kinds: [36787, 1063],
        until: until - 1,
        limit
      }
    ];

    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(paginationSub));
        } catch (_) {}
      }
    });
  }

  // Fetch all cached tracks (including pre-seeded)
  public getLocalTracksFeed(): Track[] {
    return [..._localTracks];
  }

  // Fetch all cached playlists
  public getLocalPlaylistsFeed(): Playlist[] {
    return [..._localPlaylists];
  }

  // Retry broadcasting a failed upload from history
  public async retryBroadcast(trackData: any, authorProfile: NostrProfile): Promise<PublishReport | null> {
    // This is essentially a specialized version of publishTrack that re-uses existing info
    // But since we might need to re-sign if the original signature isn't stored, 
    // we use broadcastExistingTrack which handles signing.
    
    // Convert minimal log data to a Track-like object for broadcastExistingTrack
    const mockTrack: Track = {
      ...trackData,
      id: trackData.dTag || trackData.id, // Fallback
      source: 'nostr',
      createdAt: Math.floor(Date.now() / 1000), // Use fresh timestamp for the retry event
      zapsCount: 0,
      likesCount: 0,
      commentsCount: 0
    };

    return this.broadcastExistingTrack(mockTrack, authorProfile);
  }

  // Search for tracks across relays by query string (NIP-50)
  public searchTracks(query: string, limit: number = 50) {
    if (!query) return;
    console.log(`Searching relays for: "${query}"`);
    
    const searchSub = [
      'REQ',
      `search_${Math.random().toString(36).substr(2, 4)}`,
      {
        kinds: [36787, 1063],
        search: query,
        limit
      }
    ];

    this.wsClients.forEach(ws => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(searchSub));
        } catch (_) {}
      }
    });
  }

  /**
   * Deep Scan: Exhaustively search default and outbox relays for music events.
   * Refactored to yield more frequently and handle timeouts better to prevent UI freezes.
   */
  public async performDeepScan(
    allOutboxRelays: string[], 
    onProgress: (stats: { relays: number, totalRelays: number, events: number, status: string }) => void
  ) {
    this.scanAborted = false;
    const defaultRelays = DEFAULT_RELAYS;
    const uniqueRelays = Array.from(new Set([...defaultRelays, ...allOutboxRelays]));
    const totalRelays = uniqueRelays.length;
    let eventsFound = 0;
    let relaysCompleted = 0;

    onProgress({ relays: 0, totalRelays, events: 0, status: 'Starting connections...' });

    // Helper to connect and scan a single relay backwards
    const scanRelay = (url: string): Promise<void> => {
      return new Promise((resolve) => {
        let currentUntil = Math.floor(Date.now() / 1000);
        let relayEvents = 0;
        let ws: WebSocket | null = null;
        let timeout: any = null;

        const cleanup = () => {
          if (timeout) clearTimeout(timeout);
          if (ws) {
            try { ws.close(); } catch (_) {}
          }
        };

        const fetchNextBatch = () => {
          if (!ws || ws.readyState !== WebSocket.OPEN || this.scanAborted) return resolve();
          
          const subId = `scan_${Math.random().toString(36).substr(2, 4)}`;
          let batchCount = 0;
          let oldestInBatch = currentUntil;

          const onMessage = (event: MessageEvent) => {
            try {
              // Pass to main parser so it triggers onTrackCallback/onPlaylistCallback
              this.handleRelayMessage(event.data);

              const data = JSON.parse(event.data);
              if (data[0] === 'EVENT' && data[1] === subId) {
                batchCount++;
                relayEvents++;
                eventsFound++;
                const createdAt = data[2].created_at;
                if (createdAt < oldestInBatch) oldestInBatch = createdAt;
                
                if (eventsFound % 10 === 0) {
                  onProgress({ relays: relaysCompleted, totalRelays, events: eventsFound, status: `Scanning ${url}...` });
                }
              } else if (data[0] === 'EOSE' && data[1] === subId) {
                ws?.removeEventListener('message', onMessage);
                if (batchCount > 0 && oldestInBatch < currentUntil && !this.scanAborted) {
                  currentUntil = oldestInBatch;
                  // Small yield to prevent main thread saturation
                  setTimeout(fetchNextBatch, 50);
                } else {
                  relaysCompleted++;
                  cleanup();
                  resolve();
                }
              }
            } catch (_) {}
          };

          ws.addEventListener('message', onMessage);
          ws.send(JSON.stringify(['REQ', subId, {
            kinds: [36787, 1063, 34139],
            '#t': ['gruuv', 'grooveblossom'],
            until: currentUntil - 1,
            limit: 250
          }]));

          // Safety timeout for EOSE
          if (timeout) clearTimeout(timeout);
          timeout = setTimeout(() => {
            ws?.removeEventListener('message', onMessage);
            relaysCompleted++;
            cleanup();
            resolve();
          }, 15000);
        };

        try {
          ws = new WebSocket(url);
          ws.onopen = () => fetchNextBatch();
          ws.onerror = () => { relaysCompleted++; resolve(); };
          ws.onclose = () => { if (relayEvents === 0) { relaysCompleted++; resolve(); } };
        } catch (e) {
          relaysCompleted++;
          resolve();
        }
      });
    };

    // Run scans with limited concurrency (max 4 at a time)
    const concurrency = 4;
    for (let i = 0; i < uniqueRelays.length; i += concurrency) {
      if (this.scanAborted) break;
      const batch = uniqueRelays.slice(i, i + concurrency);
      await Promise.all(batch.map(url => scanRelay(url)));
      await new Promise(r => setTimeout(r, 50));
    }

    onProgress({ relays: totalRelays, totalRelays, events: eventsFound, status: this.scanAborted ? 'Scan stopped' : 'Deep scan complete!' });
    // Final sync of the timestamp
    localStorage.setItem('gruuv_last_sync_timestamp', String(this.lastEventTimestamp));
  }
}

export const nostrClient = new NostrBlossomManager();
