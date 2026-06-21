/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Track, Playlist, NostrProfile, ConnectionSettings, UserStatus, MusicalProfile, AlbumGroup, TrackGroup, ActivityTask, LiveRoom, LiveChatMessage, AppNotification } from '../types';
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
  const [activeTasks, setActiveTasks] = useState<ActivityTask[]>([]);
  const [isAppInitializing, setIsAppInitializing] = useState(true);
  const [liveStations, setLiveStations] = useState<Record<string, LiveRoom>>({});
  const [liveChat, setLiveChat] = useState<LiveChatMessage[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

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
        
        try {
          new Notification(n.title, {
            body: n.message,
            icon
          });
        } catch (e) {
          console.warn('[Notification] Failed to construct Notification (falling back to ServiceWorker):', e);
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready.then(registration => {
              registration.showNotification(n.title, {
                body: n.message,
                icon
              });
            }).catch(err => {
              console.warn('[Notification] ServiceWorker fallback notification failed:', err);
            });
          }
        }
      }
    }
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if ('Notification' in window && typeof Notification.requestPermission === 'function' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch (err) {
        console.warn('[Notification] Failed to request permission:', err);
      }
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

      // Update albums and trackGroups references to avoid stale track properties in grouped lists
      const trackMap = new Map(next.map(t => [t.id, t]));
      
      const updateTrackArray = (arr: Track[]) => {
        let changed = false;
        const newArr = arr.map(t => {
          const updated = trackMap.get(t.id);
          if (updated && updated !== t) {
            changed = true;
            return updated;
          }
          return t;
        });
        return changed ? newArr : arr;
      };

      let albumsChanged = false;
      const updatedAlbums = albumsRef.current.map(album => {
        const nextTracks = updateTrackArray(album.tracks);
        const nextBestTracks = updateTrackArray(album.bestTracks);
        let nextBestVersion = album.bestVersion;
        if (album.bestVersion) {
          const updatedBV = trackMap.get(album.bestVersion.id);
          if (updatedBV && updatedBV !== album.bestVersion) {
            nextBestVersion = updatedBV;
          }
        }
        
        let versionsChanged = false;
        const nextVersions = album.versions.map(v => {
          const nextVTracks = updateTrackArray(v.tracks);
          if (nextVTracks !== v.tracks) {
            versionsChanged = true;
            return { ...v, tracks: nextVTracks };
          }
          return v;
        });

        if (nextTracks !== album.tracks || nextBestTracks !== album.bestTracks || nextBestVersion !== album.bestVersion || versionsChanged) {
          albumsChanged = true;
          return {
            ...album,
            tracks: nextTracks,
            bestTracks: nextBestTracks,
            bestVersion: nextBestVersion,
            versions: nextVersions
          };
        }
        return album;
      });

      if (albumsChanged) {
        albumsRef.current = updatedAlbums;
        setAlbums(updatedAlbums);
      }

      let groupsChanged = false;
      const updatedGroups = trackGroupsRef.current.map(group => {
        const nextVersions = updateTrackArray(group.versions);
        let nextBestVersion = group.bestVersion;
        const updatedBV = trackMap.get(group.bestVersion.id);
        if (updatedBV && updatedBV !== group.bestVersion) {
          nextBestVersion = updatedBV;
        }
        if (nextVersions !== group.versions || nextBestVersion !== group.bestVersion) {
          groupsChanged = true;
          return {
            ...group,
            versions: nextVersions,
            bestVersion: nextBestVersion
          };
        }
        return group;
      });

      if (groupsChanged) {
        trackGroupsRef.current = updatedGroups;
      }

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
  const isDbLoadedRef = useRef<boolean>(false);
  const lastGroupedPubkeyRef = useRef<string | undefined>(undefined);
  const lastGroupedSettingsRef = useRef<any>(null);

  // Trigger full grouping rebuild when identity or settings change
  useEffect(() => {
    if (!isDbLoadedRef.current) return;
    
    const activePubkey = userProfile?.pubkey;
    const audioSettings = connectionSettings.audioSettings;

    // AVOID DOUBLE WORK: Skip rebuild if settings and identity haven't actually changed from what is currently grouped
    if (
      lastGroupedPubkeyRef.current === activePubkey &&
      JSON.stringify(lastGroupedSettingsRef.current) === JSON.stringify(audioSettings)
    ) {
      return;
    }

    lastGroupedPubkeyRef.current = activePubkey;
    lastGroupedSettingsRef.current = audioSettings;

    const currentTracks = tracksRef.current;
    
    // Re-calculate albums and groups for the new identity/settings context
    const updatedAlbums = groupTracksIntoAlbums(currentTracks, audioSettings, activePubkey);
    const updatedGroups = groupTracksByVersion(currentTracks, audioSettings, activePubkey);
    
    albumsRef.current = updatedAlbums;
    trackGroupsRef.current = updatedGroups;
    
    setTracksState([...currentTracks]); // Force refresh to trigger stats re-calc in App.tsx
    setAlbums(updatedAlbums);
  }, [userProfile?.pubkey, connectionSettings.audioSettings]);

  const flushBatchUpdates = useCallback(() => {
    const isHidden = document.visibilityState === 'hidden';
    const now = Math.floor(Date.now() / 1000);

    // DB LOCK: Prevent relay flushes until local DB is loaded to avoid race conditions or overwriting
    if (!isDbLoadedRef.current) return;

    // Simple 5-second throttle during scan, but bypass for high-volume flushes
    const pendingCount = 
      pendingTracksRef.current.length +
      pendingPlaylistsRef.current.length +
      pendingStatusesRef.current.length +
      Object.keys(pendingProfilesRef.current).length +
      Object.keys(pendingGlobalFollowsRef.current).length +
      Object.keys(pendingLiveStationsRef.current).length +
      pendingLiveChatRef.current.length;

    if (pendingCount === 0) return;

    const isSyncing = nostrClient.activeSyncs > 0;
    const shouldThrottle = isScanning || isSyncing || isPlaying || isHidden;
    if (shouldThrottle && pendingCount < 2000 && !isHidden) return;

    const activePubkey = userProfile?.pubkey;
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

      // Direct state updates (throttled by scheduleBatchUpdate)
      setTracksState(next);
      setAlbums(updatedAlbums);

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
        Object.entries(batch).forEach(([id, update]: [string, any]) => {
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
      // Simple Throttle: 5s during scan/sync, 1s otherwise
      const isSyncing = nostrClient.activeSyncs > 0;
      const delay = (isScanning || isSyncing) ? 5000 : 1000;
      batchTimerRef.current = setTimeout(() => {
        batchTimerRef.current = null;
        flushBatchUpdates();
      }, delay);
    }
  }, [flushBatchUpdates, isScanning]);

  // Initialization & Callbacks
  const isAppDataInitializedRef = useRef(false);
  useEffect(() => {
    if (isAppDataInitializedRef.current) return;
    isAppDataInitializedRef.current = true;

    const initialize = async () => {
      // Version Check & Migration
      const currentCacheVersion = parseInt(localStorage.getItem('gruuv_cache_version') || '0');
      if (currentCacheVersion < CACHE_VERSION) {
        console.log(`[DB] Cache version mismatch (${currentCacheVersion} < ${CACHE_VERSION}). Resetting local cache...`);
        
        // Remove all relay sync status keys
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.startsWith('gruuv_has_run_before') || key.startsWith('gruuv_last_sync_timestamp'))) {
            localStorage.removeItem(key);
            i--; // Adjust index since we removed an item
          }
        }

        try {
          await clearMetadataCache();
        } catch (err) {
          console.error('[DB] Failed to clear IndexedDB cache stores:', err);
        }
        localStorage.setItem('gruuv_cache_version', CACHE_VERSION.toString());
        window.location.reload();
        return;
      }

      // Load DB
      const [cachedTracks, cachedPlaylists, cachedProfiles] = await Promise.all([getAllTracks(), getAllPlaylists(), getAllProfiles()]);
      
      // Yield to allow UI rendering thread to paint initial loading slide
      await new Promise(resolve => setTimeout(resolve, 10));

      const activePubkey = userProfile?.pubkey;
      
      if (cachedTracks.length > 0) {
        // Fast-path for initial load: assumes DB is mostly valid, just needs one pass merge
        const initialMerged = mergeTrackBatches(cachedTracks, [], activePubkey);
        
        // Yield to keep UI thread responsive
        await new Promise(resolve => setTimeout(resolve, 10));

        const sorted = initialMerged.sort((a, b) => b.createdAt - a.createdAt);
        
        // Yield to keep UI thread responsive
        await new Promise(resolve => setTimeout(resolve, 10));

        setTracksState(sorted);
        tracksRef.current = sorted;
        
        // Initialize albums and top tracks from cache
        const initialAlbums = groupTracksIntoAlbums(sorted, connectionSettings.audioSettings, activePubkey);
        
        // Yield to keep UI thread responsive
        await new Promise(resolve => setTimeout(resolve, 10));

        albumsRef.current = initialAlbums;
        setAlbums(initialAlbums);
        
        const trackGroups = groupTracksByVersion(sorted, connectionSettings.audioSettings, activePubkey);
        trackGroupsRef.current = trackGroups;

        // Yield to keep UI thread responsive
        await new Promise(resolve => setTimeout(resolve, 10));

        const maxTs = Math.max(...sorted.map(t => t.createdAt));
        if (maxTs > 0) nostrClient.setLastKnownTimestamp(maxTs);

        // Save active context to avoid duplicate grouping run when settings/profile stabilizes in React effects
        lastGroupedPubkeyRef.current = activePubkey;
        lastGroupedSettingsRef.current = connectionSettings.audioSettings;
      }

      if (cachedPlaylists.length > 0) {
        setPlaylists(cachedPlaylists);
        // Yield to keep UI thread responsive
        await new Promise(resolve => setTimeout(resolve, 10));
      }

      if (cachedProfiles.length > 0) {
        const profileMap: Record<string, NostrProfile> = {};
        cachedProfiles.forEach(p => { if (p.pubkey) profileMap[p.pubkey] = p; });
        setProfiles(prev => ({ ...profileMap, ...prev }));
        // Yield to keep UI thread responsive
        await new Promise(resolve => setTimeout(resolve, 10));
      }

      // Mark DB as loaded to release the flush lock
      isDbLoadedRef.current = true;

      // App is now ready for basic interaction
      setIsAppInitializing(false);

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
    };

    initialize();
  }, []);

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
    activeTasks,
    globalFollows,
    followersCount,
    isAppInitializing,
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
