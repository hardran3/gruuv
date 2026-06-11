/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Track, Playlist, NostrProfile, ConnectionSettings, UserStatus, MusicalProfile, AlbumGroup, ActivityTask, LiveRoom, LiveChatMessage, AppNotification } from '../types';
import { nostrClient } from '../utils/nostr';
import { 
  getAllTracks, 
  getAllPlaylists, 
  getAllProfiles, 
  saveTracksBatch, 
  savePlaylistsBatch, 
  saveProfilesBatch, 
  CACHE_VERSION, 
  clearMetadataCache 
} from '../utils/db';
import {
  groupTracksIntoAlbums,
  mergeTrackBatches,
  mergePlaylistBatches,
  groupTracksByVersion
} from '../utils/grouping';

export function useNostrStore(
  userProfile: NostrProfile | null, 
  connectionSettings: ConnectionSettings,
  isPlaying: boolean
) {
  const [tracks, setTracksState] = useState<Track[]>([]);
  const tracksRef = useRef<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [profiles, setProfiles] = useState<Record<string, NostrProfile>>({});
  
  const unprocessedPubkeysRef = useRef<Set<string>>(new Set());
  const profilesRef = useRef(profiles);
  useEffect(() => { profilesRef.current = profiles; }, [profiles]);

  const [isScanning, setIsScanning] = useState(false);
  const [communityPubkeys, setCommunityPubkeys] = useState<string[]>([]);
  const [musicalProfile, setMusicalProfile] = useState<MusicalProfile | null>(null);
  const [musicalProfiles, setMusicalProfiles] = useState<Record<string, MusicalProfile>>({});
  const [userStatuses, setUserStatuses] = useState<Record<string, UserStatus>>({});
  const [statusHistory, setStatusHistory] = useState<UserStatus[]>([]);
  const [albums, setAlbums] = useState<AlbumGroup[]>([]);
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  const [activeTasks, setActiveTasks] = useState<ActivityTask[]>([]);
  const [isAppInitializing, setIsAppInitializing] = useState(true);
  const [isInitialSync, setIsInitialSync] = useState(true);
  const [ingestedCount, setIngestedCount] = useState(0);
  const [liveStations, setLiveStations] = useState<Record<string, LiveRoom>>({});
  const [liveChat, setLiveChat] = useState<LiveChatMessage[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [libraryPresence, setLibraryPresence] = useState<Set<string>>(new Set());
  const [communityPresence, setCommunityPresence] = useState<Set<string>>(new Set());
  const [networkStats, setNetworkStats] = useState({ numTracks: 0, durationStr: '0m', uniqueArtists: 0, sizeStr: '0 MB' });
  const [libraryStats, setLibraryStats] = useState({ numTracks: 0, durationStr: '0m', uniqueArtists: 0, sizeStr: '0 MB' });

  const libraryPresenceRef = useRef<Set<string>>(new Set());
  const communityPresenceRef = useRef<Set<string>>(new Set());
  const globalContentSeenRef = useRef<Set<string>>(new Set());
  const statsCountersRef = useRef({ 
    global: { totalDuration: 0, totalSize: 0, artists: new Set<string>() },
    library: { totalDuration: 0, totalSize: 0, artists: new Set<string>(), count: 0 }
  });

  const addNotification = useCallback((n: Omit<AppNotification, 'id' | 'timestamp'>) => {
    const id = Math.random().toString(36).substr(2, 9);
    const timestamp = Date.now();
    const newNotification: AppNotification = { ...n, id, timestamp };
    
    // UI Notification logic
    if (!n.silent) {
      setNotifications(prev => [...prev, newNotification]);
      
      // Auto-remove from UI
      const duration = n.duration || (n.type === 'chat' ? 8000 : 5000);
      setTimeout(() => {
        setNotifications(prev => prev.filter(item => item.id !== id));
      }, duration);
    }

    // Browser/OS Notification logic
    // Always notify for high priority types, or if in background
    const isHighPriority = n.type === 'chat' || n.type === 'playback';
    if (isHighPriority || document.visibilityState === 'hidden') {
      if ('Notification' in window && Notification.permission === 'granted') {
        // Sanitize icon: OS tray often can't handle local blob: URLs (especially Linux/KDE)
        const icon = (n.image && !n.image.startsWith('blob:')) ? n.image : '/gruuv_logo.png';
        
        new Notification(n.title, {
          body: n.message,
          icon
        });
      }
    }
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission();
    }
  }, []);

  const [globalFollows, setGlobalFollows] = useState<Record<string, string[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem('gruuv_global_follows_cache') || '{}');
    } catch (_) {
      return {};
    }
  });

  const globalFollowsTimestampsRef = useRef<Record<string, number>>((() => {
    try {
      return JSON.parse(localStorage.getItem('gruuv_global_follows_timestamps') || '{}');
    } catch (_) {
      return {};
    }
  })());

  const followersCount = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.entries(globalFollows).forEach(([_, followedList]) => {
      (followedList as string[]).forEach(followedPubkey => {
        counts[followedPubkey] = (counts[followedPubkey] || 0) + 1;
      });
    });
    return counts;
  }, [globalFollows]);

  const activeStations = useMemo(() => {
    const now = Math.floor(Date.now() / 1000);
    return (Object.values(liveStations) as LiveRoom[]).filter(s => {
      const isFresh = (now - s.lastUpdate) < 180;
      const isPlaying = s.status === 'PLAYING';
      const hasTrack = !!s.currentTrackId;
      const hasQueue = s.queue && s.queue.length > 0;
      // Stricter check: the track must actually be in the queue to be "active"
      const trackInQueue = hasQueue && s.queue.some(t => (t.sha256 || t.id) === s.currentTrackId);
      
      return isFresh && isPlaying && hasTrack && trackInQueue;
    });
  }, [liveStations]);

  const setTracks = useCallback((newTracks: Track[] | ((prev: Track[]) => Track[])) => {
    setTracksState(prev => {
      const next = typeof newTracks === 'function' ? newTracks(prev) : newTracks;
      tracksRef.current = next;
      return next;
    });
  }, []);

  // Buffers for high-speed ingestion
  const pendingTracksRef = useRef<Track[]>([]);
  const pendingPlaylistsRef = useRef<Playlist[]>([]);
  const pendingStatusesRef = useRef<UserStatus[]>([]);
  const pendingGlobalFollowsRef = useRef<Record<string, string[]>>({});
  const pendingProfilesRef = useRef<Record<string, NostrProfile>>({});
  const pendingLiveStationsRef = useRef<Record<string, { pk: string, data: any, type: 'playlist' | 'status', createdAt: number, roomId?: string }>>({});
  const pendingLiveChatRef = useRef<Array<{pk: string, msg: any}>>([]);
  
  const albumsRef = useRef<AlbumGroup[]>([]);
  const trackGroupsRef = useRef<TrackGroup[]>([]);
  
  const mergeWorkerRef = useRef<Worker | null>(null);
  const isWorkerBusyRef = useRef<boolean>(false);
  const pendingWorkerBatchRef = useRef<Track[]>([]);

  // Track settings for incremental reset
  const lastSettingsRef = useRef<string>('');
  const lastPubkeyRef = useRef<string | undefined>(undefined);
  const lastFullFlushRef = useRef<number>(0);

  const flushBatchUpdates = useCallback(() => {
    const isHidden = document.visibilityState === 'hidden';
    const shouldThrottle = isPlaying || isHidden;
    const now = Math.floor(Date.now() / 1000);

    // Clean up expired statuses
    setUserStatuses(prev => {
      let changed = false;
      const updated = { ...prev };
      Object.keys(updated).forEach(pk => {
        const status = updated[pk];
        const isExpired = (status.expiration && status.expiration < now) || 
                          (!status.expiration && (now - status.createdAt) > 1800);
        if (isExpired) {
          delete updated[pk];
          changed = true;
        }
      });
      return changed ? updated : prev;
    });

    const pendingCount = 
      pendingTracksRef.current.length +
      pendingPlaylistsRef.current.length +
      pendingStatusesRef.current.length +
      Object.keys(pendingProfilesRef.current).length +
      Object.keys(pendingGlobalFollowsRef.current).length +
      Object.keys(pendingLiveStationsRef.current).length +
      pendingLiveChatRef.current.length;

    if (pendingCount === 0) return;

    if (shouldThrottle && pendingCount < 2000 && !isHidden) return;

    const activePubkey = userProfile?.pubkey;
    const settingsKey = JSON.stringify(connectionSettings.audioSettings || {});
    
    // Check if we need to force a full rebuild due to settings/profile changes
    const forceFullRebuild = activePubkey !== lastPubkeyRef.current || settingsKey !== lastSettingsRef.current;
    if (forceFullRebuild) {
      lastPubkeyRef.current = activePubkey;
      lastSettingsRef.current = settingsKey;
      albumsRef.current = [];
      trackGroupsRef.current = [];
      libraryPresenceRef.current = new Set();
      communityPresenceRef.current = new Set();
      globalContentSeenRef.current = new Set();
      statsCountersRef.current = { 
        global: { totalDuration: 0, totalSize: 0, artists: new Set<string>() },
        library: { totalDuration: 0, totalSize: 0, artists: new Set<string>(), count: 0 }
      };
      lastFullFlushRef.current = 0;
    }

    const mode = connectionSettings.cacheMode || 'all';

    // Process Follows
    if (Object.keys(pendingGlobalFollowsRef.current).length > 0) {
      const batch = { ...pendingGlobalFollowsRef.current };
      pendingGlobalFollowsRef.current = {};
      setGlobalFollows(prev => {
        const merged = { ...prev };
        let changed = false;
        Object.entries(batch).forEach(([pubkey, followedPubkeys]) => {
          const existing = merged[pubkey] as string[] | undefined;
          if (!existing || existing.length !== (followedPubkeys as string[]).length || !existing.every((v, i) => v === (followedPubkeys as string[])[i])) {
            merged[pubkey] = followedPubkeys as string[];
            globalFollowsTimestampsRef.current[pubkey] = now;
            changed = true;
          }
        });
        if (changed) {
          localStorage.setItem('gruuv_global_follows_cache', JSON.stringify(merged));
          localStorage.setItem('gruuv_global_follows_timestamps', JSON.stringify(globalFollowsTimestampsRef.current));
          return merged;
        }
        return prev;
      });
    }

    // Process Profiles
    if (Object.keys(pendingProfilesRef.current).length > 0) {
      const batch = { ...pendingProfilesRef.current };
      pendingProfilesRef.current = {};
      const profilesToSave: NostrProfile[] = [];
      setProfiles(prev => {
        const merged = { ...prev };
        let changed = false;
        Object.entries(batch).forEach(([pubkey, update]) => {
          const existing = merged[pubkey] as NostrProfile | undefined;
          if (!existing || (update as NostrProfile).createdAt >= (existing.createdAt || 0)) {
            const updatedProfile = { ...existing, ...(update as any) } as NostrProfile;
            merged[pubkey] = updatedProfile;
            profilesToSave.push(updatedProfile);
            changed = true;
          } else if (existing && (update as NostrProfile).createdAt < (existing.createdAt || 0)) {
            const updatedProfile = { ...existing, lastFetched: (update as NostrProfile).lastFetched || Date.now() };
            merged[pubkey] = updatedProfile;
            profilesToSave.push(updatedProfile);
            changed = true;
          }
        });
        return changed ? merged : prev;
      });
      if (profilesToSave.length > 0) saveProfilesBatch(profilesToSave).catch(() => {});
    }

    // Process Statuses
    if (pendingStatusesRef.current.length > 0) {
      const batch = [...pendingStatusesRef.current];
      pendingStatusesRef.current = [];
      setUserStatuses(prev => {
        const updated = { ...prev };
        batch.forEach(status => {
          unprocessedPubkeysRef.current.add(status.pubkey);
          const existing = updated[status.pubkey];
          if (!existing || status.createdAt >= existing.createdAt) {
            const isExpired = (status.expiration && status.expiration < now) || 
                              (!status.expiration && (now - status.createdAt) > 1800);
            const isCleared = status.content.trim() === '';
            if (isExpired || isCleared) delete updated[status.pubkey];
            else updated[status.pubkey] = status;
          }
        });
        return updated;
      });
      setStatusHistory(prev => {
        let updated = [...prev];
        batch.forEach(status => {
          const isMusic = status.type === 'music' || status.links?.some(l => l.startsWith('36787:')) || status.content.includes(' - ');
          const isCleared = status.content.trim() === '';
          if (isMusic && !isCleared) {
            const exists = updated.some(s => s.pubkey === status.pubkey && s.content === status.content && Math.abs(s.createdAt - status.createdAt) < 300);
            if (!exists) updated.unshift(status);
          }
        });
        return updated.slice(0, 100);
      });
    }

    // Process Tracks
    if (pendingTracksRef.current.length > 0) {
      const batch = [...pendingTracksRef.current];
      pendingTracksRef.current = [];
      batch.forEach(t => {
        unprocessedPubkeysRef.current.add(t.pubkey);
        if (t.seenPubkeys) t.seenPubkeys.forEach(pk => unprocessedPubkeysRef.current.add(pk));
      });

      const next = mergeTrackBatches(batch, tracksRef.current, activePubkey);
      tracksRef.current = next;

      // INCREMENTAL Grouping: Still perform the work in the ref to keep state up to date
      const updatedAlbums = groupTracksIntoAlbums(batch, connectionSettings.audioSettings, activePubkey, albumsRef.current);
      albumsRef.current = updatedAlbums;

      const updatedGroups = groupTracksByVersion(batch, connectionSettings.audioSettings, activePubkey, trackGroupsRef.current);
      trackGroupsRef.current = updatedGroups;

      // INCREMENTAL Presence & Stats: Update the background counters/sets using ONLY the new batch
      batch.forEach(t => {
        if (t.deleted) return;
        
        const isMine = t.pubkey === activePubkey || (t.seenPubkeys && t.seenPubkeys.includes(activePubkey));
        const key = t.sha256 || t.id;

        // Global Stats (Deduplicated by content hash/ID)
        if (!globalContentSeenRef.current.has(key)) {
          globalContentSeenRef.current.add(key);
          statsCountersRef.current.global.totalDuration += (t.duration || 0);
          statsCountersRef.current.global.totalSize += (t.size || 0);
          if (t.artist) statsCountersRef.current.global.artists.add(t.artist.toLowerCase().trim());
        }

        // Library Stats & Presence (Deduplicated by content hash/ID)
        if (isMine) {
          if (!libraryPresenceRef.current.has(key)) {
            statsCountersRef.current.library.totalDuration += (t.duration || 0);
            statsCountersRef.current.library.totalSize += (t.size || 0);
            if (t.artist) statsCountersRef.current.library.artists.add(t.artist.toLowerCase().trim());
            statsCountersRef.current.library.count++;
            libraryPresenceRef.current.add(key);
          }
        } else {
          communityPresenceRef.current.add(key);
        }
      });

      const nowMs = Date.now();
      const shouldForceFlush = isInitialSync && (nowMs - lastFullFlushRef.current > 5000);

      // SILENT INGESTION: Only update the main state if we are NOT in the initial sync phase (or every 5s)
      if (!isInitialSync || shouldForceFlush) {
        setTracksState(next);
        setAlbums(updatedAlbums);
        setTopTracks(updatedGroups.map(tg => tg.bestVersion).filter(t => !t.deleted).sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1)).slice(0, 50));
        
        // Update presence states
        setLibraryPresence(new Set(libraryPresenceRef.current));
        setCommunityPresence(new Set(communityPresenceRef.current));

        // Format and update both sets of header stats
        const formatStats = (c: any, count: number) => {
          const hrs = Math.floor(c.totalDuration / 3600);
          const mins = Math.floor((c.totalDuration % 3600) / 60);
          const gb = c.totalSize / (1024 * 1024 * 1024);
          return {
            numTracks: count,
            durationStr: hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`,
            uniqueArtists: c.artists.size,
            sizeStr: gb >= 0.1 ? `${gb.toFixed(2)} GB` : `${(c.totalSize / (1024 * 1024)).toFixed(1)} MB`
          };
        };

        setNetworkStats({ ...formatStats(statsCountersRef.current.global, globalContentSeenRef.current.size), label: 'Network Size' });
        setLibraryStats({ ...formatStats(statsCountersRef.current.library, statsCountersRef.current.library.count), label: 'Library Size' });

        lastFullFlushRef.current = nowMs;
      } else {
        // Just update the simple counter for the splash screen
        setIngestedCount(next.length);
      }

      const toCache = mode === 'all' ? batch : (mode === 'library' && activePubkey ? batch.filter(t => t.pubkey === activePubkey || (t.seenPubkeys && t.seenPubkeys.includes(activePubkey))) : []);
      if (toCache.length > 0) saveTracksBatch(toCache, activePubkey).catch(() => {});
    }

    // Process Playlists
    if (pendingPlaylistsRef.current.length > 0) {
      const batch = [...pendingPlaylistsRef.current];
      pendingPlaylistsRef.current = [];
      batch.forEach(p => unprocessedPubkeysRef.current.add(p.creator));
      setPlaylists(prev => mergePlaylistBatches(batch, prev));
      const toCache = mode === 'all' ? batch : (mode === 'library' && activePubkey ? batch.filter(p => p.creator === activePubkey) : []);
      if (toCache.length > 0) savePlaylistsBatch(toCache).catch(() => {});
    }

    // Process Live Stations
    const stationPendingIds = Object.keys(pendingLiveStationsRef.current);
    if (stationPendingIds.length > 0) {
      const batch = { ...pendingLiveStationsRef.current };
      pendingLiveStationsRef.current = {};
      setLiveStations(prev => {
        const next = { ...prev };
        let changed = false;
        Object.entries(batch).forEach(([id, update]) => {
          const { pk, data, type, createdAt } = update;
          unprocessedPubkeysRef.current.add(pk);
          const existing = next[id];
          
          if (type === 'playlist') {
            if (existing && createdAt <= (existing as any).playlistLastUpdate) return;
            const room = existing || { id, host: pk, title: data, queue: [], status: 'PAUSED', position: 0, lastUpdate: 0 };
            next[id] = { 
              ...room, 
              queue: data.queue || data, // data is the queue if using old-style, or has queue property
              title: data.title || room.title,
              playlistLastUpdate: createdAt,
              lastUpdate: Math.max(room.lastUpdate, createdAt)
            };
            changed = true;
          } else if (type === 'status') {
            if (existing && createdAt <= (existing as any).stateLastUpdate) return;
            const room = existing || { id, host: pk, title: 'Live Station', queue: [], status: 'PAUSED', position: 0, lastUpdate: 0 };
            next[id] = { 
              ...room, 
              currentTrackId: data.sha256, 
              position: data.position, 
              status: data.status, 
              lastUpdate: Math.max(room.lastUpdate, data.createdAt || createdAt),
              stateLastUpdate: createdAt
            };
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }

    // Process Live Chat
    if (pendingLiveChatRef.current.length > 0) {
      const batch = [...pendingLiveChatRef.current];
      pendingLiveChatRef.current = [];
      setLiveChat(prev => {
        let next = [...prev];
        let changed = false;
        batch.forEach(({ pk, msg }) => {
          unprocessedPubkeysRef.current.add(pk);
          if (next.some(m => m.id === msg.id)) return;

          let requestData: Track | undefined;
          if (msg.content.startsWith('{')) {
            try {
              const parsed = JSON.parse(msg.content);
              if (parsed.type === 'track_request' && parsed.track) {
                requestData = parsed.track;
              }
            } catch (_) {}
          }

          next.push({ 
            id: msg.id, 
            pubkey: pk, 
            content: msg.content, 
            createdAt: msg.createdAt, 
            roomId: msg.roomId,
            request: requestData
          });
          changed = true;
        });
        return changed ? next.slice(-100) : prev;
      });
    }
  }, [isPlaying, userProfile?.pubkey, connectionSettings]);

  const batchTimerRef = useRef<NodeJS.Timeout | null>(null);
  const scheduleBatchUpdate = useCallback(() => {
    if (!batchTimerRef.current) {
      // Dynamic Throttle: 5s during initial sync, 1s otherwise
      const delay = isInitialSync ? 5000 : 1000;
      batchTimerRef.current = setTimeout(() => {
        batchTimerRef.current = null;
        flushBatchUpdates();
      }, delay);
    }
  }, [flushBatchUpdates, isInitialSync]);

  // Initialization & Callbacks
  const isAppDataInitializedRef = useRef(false);
  useEffect(() => {
    if (isAppDataInitializedRef.current) return;
    isAppDataInitializedRef.current = true;

    const initialize = async () => {
      // Version Check
      const lastVersion = localStorage.getItem('gruuv_cache_version');
      if (lastVersion !== CACHE_VERSION.toString()) {
        await clearMetadataCache();
        localStorage.removeItem('gruuv_has_run_before');
        localStorage.removeItem('gruuv_last_sync_timestamp');
        localStorage.setItem('gruuv_cache_version', CACHE_VERSION.toString());
        window.location.reload();
        return;
      }

      // Load DB
      const [cachedTracks, cachedPlaylists, cachedProfiles] = await Promise.all([getAllTracks(), getAllPlaylists(), getAllProfiles()]);
      const activePubkey = userProfile?.pubkey;
      
      // Fast-path for initial load: assumes DB is mostly valid, just needs one pass merge
      let currentTracks = mergeTrackBatches(cachedTracks, [], activePubkey);
      
      if (currentTracks.length > 0) {
        const sorted = currentTracks.sort((a, b) => b.createdAt - a.createdAt);
        setTracksState(sorted);
        tracksRef.current = sorted;
        
        // INITIAL SCAN: Populate presence sets and stats counters from local cache
        const libraryStatsSeen = new Set<string>();
        sorted.forEach(t => {
          if (t.deleted) return;
          const isMine = t.pubkey === activePubkey || (t.seenPubkeys && t.seenPubkeys.includes(activePubkey));
          const key = t.sha256 || t.id;
          
          if (isMine) libraryPresenceRef.current.add(key);
          else communityPresenceRef.current.add(key);

          // CONTENT DEDUPLICATION for statistics
          if (!globalContentSeenRef.current.has(key)) {
            globalContentSeenRef.current.add(key);
            statsCountersRef.current.global.totalDuration += (t.duration || 0);
            statsCountersRef.current.global.totalSize += (t.size || 0);
            if (t.artist) statsCountersRef.current.global.artists.add(t.artist.toLowerCase().trim());
          }

          // Library stats
          if (isMine && !libraryStatsSeen.has(key)) {
            libraryStatsSeen.add(key);
            statsCountersRef.current.library.totalDuration += (t.duration || 0);
            statsCountersRef.current.library.totalSize += (t.size || 0);
            if (t.artist) statsCountersRef.current.library.artists.add(t.artist.toLowerCase().trim());
            statsCountersRef.current.library.count++;
          }
        });

        // Initialize albums and top tracks from cache
        const initialAlbums = groupTracksIntoAlbums(sorted, connectionSettings.audioSettings, activePubkey);
        albumsRef.current = initialAlbums;
        setAlbums(initialAlbums);
        
        const trackGroups = groupTracksByVersion(sorted, connectionSettings.audioSettings, activePubkey);
        trackGroupsRef.current = trackGroups;
        setTopTracks(trackGroups.map(tg => tg.bestVersion).filter(t => !t.deleted).sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1)).slice(0, 50));

        // Push initial presence and stats to state
        setLibraryPresence(new Set(libraryPresenceRef.current));
        setCommunityPresence(new Set(communityPresenceRef.current));
        
        const formatStats = (c: any, count: number) => {
          const hrs = Math.floor(c.totalDuration / 3600);
          const mins = Math.floor((c.totalDuration % 3600) / 60);
          const gb = c.totalSize / (1024 * 1024 * 1024);
          return {
            numTracks: count,
            durationStr: hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`,
            uniqueArtists: c.artists.size,
            sizeStr: gb >= 0.1 ? `${gb.toFixed(2)} GB` : `${(c.totalSize / (1024 * 1024)).toFixed(1)} MB`
          };
        };

        setNetworkStats({ ...formatStats(statsCountersRef.current.global, globalContentSeenRef.current.size), label: 'Network Size' });
        setLibraryStats({ ...formatStats(statsCountersRef.current.library, statsCountersRef.current.library.count), label: 'Library Size' });

        const maxTs = Math.max(...sorted.map(t => t.createdAt));
        if (maxTs > 0) nostrClient.setLastKnownTimestamp(maxTs);
      }
      if (cachedPlaylists.length > 0) setPlaylists(cachedPlaylists);
      if (cachedProfiles.length > 0) {
        const profileMap: Record<string, NostrProfile> = {};
        cachedProfiles.forEach(p => profileMap[p.pubkey] = p);
        setProfiles(prev => ({ ...profileMap, ...prev }));
      }

      // App is now ready for basic interaction (local data loaded)
      setIsAppInitializing(false);

      // Register definitive sync complete callback
      nostrClient.registerSyncCompleteCallback(() => {
        console.log("[Performance] Ininitial relay sync (EOSE) complete. Transitioning to real-time.");
        setIsInitialSync(false);
        // Force a final flush to ensure UI is perfectly in sync
        flushBatchUpdates();
      });

      // Fail-safe: End initial sync mode after 15 seconds if EOSE is slow but we have data
      setTimeout(() => {
        setIsInitialSync(prev => {
          if (prev) {
            console.log("[Performance] Fail-safe sync timeout triggered.");
            // One final flush on exit
            flushBatchUpdates();
          }
          return false;
        });
      }, 15000);

      // Callbacks
      nostrClient.registerCallbacks(
        (t) => { pendingTracksRef.current.push(t); nostrClient.setLastKnownTimestamp(t.createdAt); scheduleBatchUpdate(); },
        (pl) => { pendingPlaylistsRef.current.push(pl); nostrClient.setLastKnownTimestamp(pl.createdAt); scheduleBatchUpdate(); },
        (s) => { pendingStatusesRef.current.push(s); scheduleBatchUpdate(); },
        (pk, queue, title, createdAt, roomId) => {
          const id = roomId || pk;
          pendingLiveStationsRef.current[id] = { pk, data: { queue, title }, type: 'playlist', createdAt, roomId };
          scheduleBatchUpdate();
        },
        (pk, state, createdAt, roomId) => {
          const id = roomId || pk;
          pendingLiveStationsRef.current[id] = { pk, data: state, type: 'status', createdAt, roomId };
          scheduleBatchUpdate();
        },
        (pk, msg) => {
          pendingLiveChatRef.current.push({ pk, msg });
          scheduleBatchUpdate();
        }
      );
      nostrClient.registerCommunityListCallback(setCommunityPubkeys);
      nostrClient.registerMusicalProfileCallback(setMusicalProfile);
      nostrClient.registerGlobalMusicalProfilesCallback(setMusicalProfiles);
      nostrClient.registerGlobalCommunityListCallback((pk, follows) => { pendingGlobalFollowsRef.current[pk] = follows; scheduleBatchUpdate(); });
      nostrClient.registerProfileCallback((u) => { if (u.pubkey) { pendingProfilesRef.current[u.pubkey] = u as NostrProfile; scheduleBatchUpdate(); } });

      nostrClient.connect();

      const feed = nostrClient.getLocalTracksFeed();
      if (feed.length > 0) setTracks(feed);
    };

    initialize();
  }, [userProfile?.pubkey, scheduleBatchUpdate]);

  // Task Management
  const updateTask = useCallback((taskId: string, updates: Partial<ActivityTask>) => {
    setActiveTasks(prev => prev.map(t => t.id === taskId ? { ...t, ...updates } : t));
  }, []);
  const startTask = useCallback((label: string, type: 'import' | 'upload' | 'broadcast' = 'import') => {
    const id = `${type}-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setActiveTasks(prev => [...prev, { id, type, label, progress: 0, status: 'pending' }]);
    return id;
  }, []);
  const completeTask = useCallback((id: string, message?: string) => {
    updateTask(id, { progress: 100, status: 'success', message });
    setTimeout(() => setActiveTasks(prev => prev.filter(t => t.id !== id)), 5000);
  }, [updateTask]);
  const failTask = useCallback((id: string, message?: string) => {
    updateTask(id, { status: 'failed', message });
    setTimeout(() => setActiveTasks(prev => prev.filter(t => t.id !== id)), 10000);
  }, [updateTask]);

  const [libraryMode, setLibraryMode] = useState<'personal' | 'community'>('community');
  const requestedProfilesRef = useRef<Set<string>>(new Set());

  // Inject local user profile into global cache immediately
  useEffect(() => {
    if (userProfile && userProfile.pubkey) {
      setProfiles(prev => {
        const existing = prev[userProfile.pubkey];
        if (!existing || existing.name !== userProfile.name || existing.picture !== userProfile.picture) {
          return { ...prev, [userProfile.pubkey]: userProfile };
        }
        return prev;
      });
    }
  }, [userProfile]);

  // Inject local musical profile into global record immediately
  useEffect(() => {
    if (userProfile?.pubkey && musicalProfile) {
      setMusicalProfiles(prev => {
        if (!prev[userProfile.pubkey]) {
          return { ...prev, [userProfile.pubkey]: musicalProfile };
        }
        return prev;
      });
    }
  }, [userProfile?.pubkey, musicalProfile]);

  // Global Profile Harvester
  useEffect(() => {
    // Perform an initial scan of the DB cache to catch up
    const initTimer = setTimeout(() => {
      tracksRef.current.forEach(t => {
        unprocessedPubkeysRef.current.add(t.pubkey);
        if (t.seenPubkeys) t.seenPubkeys.forEach(pk => unprocessedPubkeysRef.current.add(pk));
      });
    }, 3000);

    const harvestInterval = setInterval(() => {
      if (unprocessedPubkeysRef.current.size === 0) return;
      
      const missingPubkeys: string[] = [];
      const currentProfiles = profilesRef.current;
      
      const now = Date.now();
      const staleTime = 4 * 60 * 60 * 1000; // 4 hours
      unprocessedPubkeysRef.current.forEach(pk => {
        const profile = currentProfiles[pk];
        const isMissing = !profile;
        const isStale = profile && (!profile.lastFetched || (now - profile.lastFetched > staleTime));
        if ((isMissing || isStale) && !requestedProfilesRef.current.has(pk)) {
          missingPubkeys.push(pk);
          requestedProfilesRef.current.add(pk);
        }
      });
      
      unprocessedPubkeysRef.current.clear();

      if (missingPubkeys.length > 0) {
        for (let i = 0; i < missingPubkeys.length; i += 100) {
          nostrClient.fetchUserMetadata(missingPubkeys.slice(i, i + 100));
        }
      }
    }, 10000); // Process queue every 10 seconds

    return () => {
      clearTimeout(initTimer);
      clearInterval(harvestInterval);
    };
  }, []);

  return {
    tracks,
    playlists,
    profiles,
    isScanning,
    communityPubkeys,
    musicalProfile,
    musicalProfiles,
    userStatuses,
    statusHistory,
    albums,
    topTracks,
    activeTasks,
    globalFollows,
    followersCount,
    libraryPresence,
    communityPresence,
    networkStats,
    libraryStats,
    isAppInitializing,
    isInitialSync,
    ingestedCount,
    libraryMode,
    requestedProfilesRef,
    liveStations,
    activeStations,
    liveChat,
    notifications,
    setLiveChat,
    setTracks,
    setPlaylists,
    setProfiles,
    setAlbums,
    setTopTracks,
    setIsScanning,
    setLibraryMode,
    setCommunityPubkeys,
    setActiveTasks,
    addNotification,
    requestNotificationPermission,
    startTask,
    updateTask,
    completeTask,
    failTask
  };
}
