import { Track, Playlist, NostrRelay, ConnectionSettings, NostrProfile, UploadReport, UserStatus, MusicalProfile } from '../../types';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import { BlossomManager } from './blossom';
import { ParserManager } from './parser';
import { PublishManager } from './publish';
import { ClientManager } from './client';
import { bytesToHex, DEFAULT_RELAYS, DEFAULT_BLOSSOM_SERVERS, _localTracks, _localPlaylists, _localComments, _localZaps } from './constants';

export * from './constants';

export class NostrBlossomManager {
  public wsClients: (WebSocket | null)[] = [];
  public onTrackCallback?: (track: Track) => void;
  public onPlaylistCallback?: (playlist: Playlist) => void;
  public onStatusCallback?: (status: UserStatus) => void;
  public onLivePlaylistCallback?: (pubkey: string, queue: Track[], title: string, createdAt: number, roomId: string) => void;
  public onLiveStateCallback?: (pubkey: string, state: any, createdAt: number, roomId: string) => void;
  public onLiveChatCallback?: (pubkey: string, msg: any) => void;
  public onProfileCallback?: (profile: Partial<NostrProfile>) => void;
  public connectionSettings!: ConnectionSettings;
  public transientRelays: NostrRelay[] = [];
  public activePubkey: string = '';
  public activeProfile?: NostrProfile;
  public outboxRelays: string[] = [];
  public lastRelayListUpdate: number = 0;
  public lastBlossomListUpdate: number = 0;
  public onSettingsUpdateCallback?: (settings: ConnectionSettings) => void;
  public pendingStatusUpdate: { track: Track | null, expiration?: number } | null = null;
  public lastEventTimestamp: number = 0;
  public lastTimestampWrite: number = 0;
  public scanAborted: boolean = false;
  public onCommunityListCallback?: (pubkeys: string[]) => void;
  public onGlobalCommunityListCallback?: (pubkey: string, followedPubkeys: string[]) => void;
  public communityList: string[] = [];
  public lastCommunityListUpdate: number = 0;
  public lastCommunityListUpdates: Map<string, number> = new Map();
  public musicalProfile: MusicalProfile | null = null;
  public onMusicalProfileCallback?: (profile: MusicalProfile | null) => void;
  public lastMusicalProfileUpdate: number = 0;
  public musicalProfiles: Record<string, MusicalProfile> = {};
  public musicalProfilesUpdateTimes: Record<string, number> = {};
  public onGlobalMusicalProfilesCallback?: (profiles: Record<string, MusicalProfile>) => void;
  public seenEventIds: Set<string> = new Set();
  public messageQueue: string[] = [];
  public isProcessingQueue: boolean = false;
  public recentlyPublishedIds: Set<string> = new Set();
  public activeSyncs: number = 0;
  public onSyncCompleteCallback?: () => void;

  public blossom: BlossomManager;
  public parser: ParserManager;
  public publish: PublishManager;
  public client: ClientManager;

  constructor() {
    this.blossom = new BlossomManager(this);
    this.parser = new ParserManager(this);
    this.publish = new PublishManager(this);
    this.client = new ClientManager(this);

    this.wsClients = [];
    
    const savedTimestamp = localStorage.getItem('gruuv_last_sync_timestamp');
    if (savedTimestamp) {
      this.lastEventTimestamp = parseInt(savedTimestamp);
    }

    const cachedSettings = localStorage.getItem('gruuv_nostr_settings') || localStorage.getItem('groove_nostr_settings');
    if (cachedSettings) {
      try {
        this.connectionSettings = JSON.parse(cachedSettings);
        
        const originalRelaysCount = this.connectionSettings.relays.length;
        this.connectionSettings.relays = this.connectionSettings.relays.filter(
          r => r.url !== 'wss://relay.nostr.band' && r.url !== 'wss://relay.nostr.band/' &&
               r.url !== 'wss://relay.snort.social' && r.url !== 'wss://relay.snort.social/'
        );

        const hasOldBlossom = this.connectionSettings.blossomServers.some(
          b => b.includes('nostr.cooking') || b.includes('cdn.nostr.build')
        );
        if (hasOldBlossom) {
          this.connectionSettings.blossomServers = DEFAULT_BLOSSOM_SERVERS;
        }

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

        if (!this.connectionSettings.audioSettings) {
          this.connectionSettings.audioSettings = { qualityMode: 'normal', autoMp3Bitrate: 320 };
          addedDefault = true;
        } else if (typeof this.connectionSettings.audioSettings.autoMp3Bitrate === 'undefined') {
          this.connectionSettings.audioSettings.autoMp3Bitrate = 320;
          addedDefault = true;
        }

        if (originalRelaysCount !== this.connectionSettings.relays.length || hasOldBlossom || addedDefault) {
          this.saveSettings(this.connectionSettings);
        }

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
      paranoiaMode: false
    };
  }

  public getSettings(): ConnectionSettings {
    return {
      ...this.connectionSettings,
      relays: [...this.connectionSettings.relays, ...this.transientRelays]
    };
  }

  public saveSettings(settings: ConnectionSettings) {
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
              this.client.connectToRelay(newRelay, newIdx);
              changed = true;
            }
          });
          if (changed) this.updateRelayStatus();
        }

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
    this.parser.handlePubkeyChange('');
    this.reconnectAll();
    this.updateRelayStatus();
  }

  public setActivePubkey(pubkey: string) {
    if (!pubkey) return;
    if (this.activePubkey === pubkey && this.outboxRelays.length > 0) return;
    
    this.activePubkey = pubkey;
    if (this.activeProfile?.pubkey !== pubkey || !this.activeProfile.outboxRelays) {
      this.outboxRelays = [];
    } else {
      this.outboxRelays = this.activeProfile.outboxRelays;
    }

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
    this.parser.handlePubkeyChange(pubkey);
    this.client.subscribeToUserProfileData();
    
    this.wsClients.forEach((ws: WebSocket | null) => {
      if (ws) this.client.subscribeToUserMusicData(ws);
    });
  }

  public get getActivePubkey(): string {
    return this.activePubkey;
  }

  public setLastKnownTimestamp(ts: number) {
    const now = Math.floor(Date.now() / 1000);
    if (ts > this.lastEventTimestamp && ts < now + 3600) {
      this.lastEventTimestamp = ts;
      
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

  public updateRelayStatus() {
    localStorage.setItem('gruuv_nostr_settings', JSON.stringify(this.connectionSettings));
    if (this.onSettingsUpdateCallback) {
      this.onSettingsUpdateCallback(this.getSettings());
    }
  }

  public reconnectAll() {
    this.wsClients.forEach((ws: WebSocket | null) => {
      try {
        if (ws) ws.close();
      } catch (e) {}
    });
    this.wsClients = [];
    
    this.connectionSettings.relays.forEach(r => {
      r.connected = false;
      r.status = 'disconnected';
    });
    this.transientRelays.forEach(r => {
      r.connected = false;
      r.status = 'disconnected';
    });
    
    this.client.connect();
  }

  public reconnectDisconnected() {
    const allRelays = this.getSettings().relays;
    let anyChanged = false;
    allRelays.forEach((relay, idx) => {
      const ws = this.wsClients[idx];
      const isFullyConnected = ws && ws.readyState === WebSocket.OPEN && relay.status === 'connected';
      if (!isFullyConnected) {
        console.log(`Relay connection to ${relay.url} is broken or inactive (readyState: ${ws ? ws.readyState : 'none'}). Reconnecting...`);
        try {
          if (ws) ws.close();
        } catch (e) {}
        this.wsClients[idx] = null;
        relay.status = 'disconnected';
        relay.connected = false;
        anyChanged = true;
        this.client.connectToRelay(relay, idx);
      }
    });
    if (anyChanged) {
      this.updateRelayStatus();
    }
  }

  public handleRelayMessage(rawMessage: string) {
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
          this.parser.handleRelayMessageImmediate(rawMessage);
        } catch (e) {
          console.warn('Failed to handle relay message:', e);
        }
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    this.isProcessingQueue = false;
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

  public registerSyncCompleteCallback(cb: () => void) {
    this.onSyncCompleteCallback = cb;
  }

  public registerProfileCallback(cb: (profile: Partial<NostrProfile>) => void) {
    this.onProfileCallback = cb;
  }

  public get getCommunityList(): string[] { return this.communityList; }
  public registerCommunityListCallback(cb: (pubkeys: string[]) => void) {
    this.onCommunityListCallback = cb;
    cb(this.communityList);
  }
  public get getMusicalProfile(): MusicalProfile | null { return this.musicalProfile; }
  public registerMusicalProfileCallback(cb: (profile: MusicalProfile | null) => void) {
    this.onMusicalProfileCallback = cb;
    cb(this.musicalProfile);
  }
  public registerGlobalMusicalProfilesCallback(cb: (profiles: Record<string, MusicalProfile>) => void) {
    this.onGlobalMusicalProfilesCallback = cb;
    cb(this.musicalProfiles);
  }
  public registerGlobalCommunityListCallback(cb: (pubkey: string, followedPubkeys: string[]) => void) {
    this.onGlobalCommunityListCallback = cb;
  }

  public getLocalTracksFeed(): Track[] { return [..._localTracks]; }
  public getLocalPlaylistsFeed(): Playlist[] { return [..._localPlaylists]; }

  // Delegation methods
  public connect() { return this.client.connect(); }
  public connectToRelay(r: NostrRelay, i: number) { return this.client.connectToRelay(r, i); }
  public deltaSync(since?: number) { return this.client.deltaSync(since); }
  public lightScan() { return this.client.lightScan(); }
  public performDeepScan(r: string[], p: any) { return this.client.performDeepScan(r, p); }
  public fetchUserMetadata(p: string[]) { return this.client.fetchUserMetadata(p); }
  public fetchUserFollowLists(p: string[]) { return this.client.fetchUserFollowLists(p); }
  public fetchUserStatuses(p: string[]) { return this.client.fetchUserStatuses(p); }
  public fetchUserMusic(p: string, r: string[] = []) { return this.client.fetchUserMusic(p, r); }
  public fetchOlderUserTracks(p: string, u: number, l: number = 100) { return this.client.fetchOlderUserTracks(p, u, l); }
  public searchTracks(q: string, l: number = 50) { return this.client.searchTracks(q, l); }
  public broadcastEvent(e: any, r?: any, l?: any) { return this.client.broadcastEvent(e, r, l); }
  public publishWithConfirmation(e: any) { return this.client.publishWithConfirmation(e); }
  public sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

  public uploadToBlossom(f: File, s: string, p?: any, k?: string, u?: string) { return this.blossom.uploadToBlossom(f, s, p, k, u); }
  public mirrorToBlossom(t: string, s: string, h?: string, k?: string, sz?: number) { return this.blossom.mirrorToBlossom(t, s, h, k, sz); }
  public mirrorToAllBlossomServers(s: string, h: string, k?: string, sz?: number) { return this.blossom.mirrorToAllBlossomServers(s, h, k, sz); }
  public fetchAndUploadToBlossom(u: string) { return this.blossom.fetchAndUploadToBlossom(u); }
  public getAllBlossomServers() { return this.blossom.getAllBlossomServers(); }

  public publishMusicalProfile(p: MusicalProfile) { return this.publish.publishMusicalProfile(p); }
  public publishCommunityList(p: string[]) { return this.publish.publishCommunityList(p); }
  public toggleFollowUser(p: string) { return this.publish.toggleFollowUser(p); }
  public deleteEvent(e: string, r?: string) { return this.publish.deleteEvent(e, r); }
  public updateTrack(o: Track, t: any, a: any) { return this.publish.updateTrack(o, t, a); }
  public softDeleteTrack(t: Track) { return this.publish.softDeleteTrack(t); }
  public publishTrack(t: any, a: any, u?: UploadReport, k?: string, skipMirror?: boolean) { return this.publish.publishTrack(t, a, u, k, skipMirror); }
  public publishPlaylist(p: Playlist, t?: Track[]) { return this.publish.publishPlaylist(p, t); }
  public deletePlaylist(p: Playlist) { return this.publish.deletePlaylist(p); }
  public publishStationPlaylist(q: Track[], t: string, r: string) { return this.publish.publishStationPlaylist(q, t, r); }
  public publishPlaybackState(t: Track | null, p: number, s: 'PLAYING' | 'PAUSED', r: string) { return this.publish.publishPlaybackState(t, p, s, r); }
  public publishChatMessage(m: string, r: string) { return this.publish.publishChatMessage(m, r); }
  public publishUserStatus(t: Track | null, e?: number) { return this.publish.publishUserStatus(t, e); }
  public updateProfile(p: NostrProfile) { return this.publish.updateProfile(p); }
  public cloneTrackToLibrary(t: Track, p: NostrProfile) { return this.publish.cloneTrackToLibrary(t, p); }
  public clonePlaylistToLibrary(pl: Playlist, t: Track[], pr: NostrProfile) { return this.publish.clonePlaylistToLibrary(pl, t, pr); }
  public getComments(t: string) { return this.publish.getComments(t); }
  public addComment(t: string, c: string, p: NostrProfile) { return this.publish.addComment(t, c, p); }
  public zapArtist(t: string, a: number, c: string, p: NostrProfile) { return this.publish.zapArtist(t, a, c, p); }
  public getZaps(t: string) { return this.publish.getZaps(t); }
  public likeTrack(t: Track) { return this.publish.likeTrack(t); }
  public broadcastExistingTrack(t: Track, p: NostrProfile) { return this.publish.broadcastExistingTrack(t, p); }
  public retryBroadcast(t: any, p: NostrProfile) { return this.publish.retryBroadcast(t, p); }
  public publishRelayList(relays: string[]) { return this.publish.publishRelayList(relays); }
  public publishBlossomList(servers: string[]) { return this.publish.publishBlossomList(servers); }
}

export const nostrClient = new NostrBlossomManager();
