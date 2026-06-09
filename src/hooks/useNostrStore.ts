/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Track, Playlist, NostrProfile, ConnectionSettings, UserStatus, MusicalProfile, AlbumGroup, ActivityTask, LiveRoom, LiveChatMessage } from '../types';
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
  const [liveStations, setLiveStations] = useState<Record<string, LiveRoom>>({});
  const [liveChat, setLiveChat] = useState<LiveChatMessage[]>([]);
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
  
  const mergeWorkerRef = useRef<Worker | null>(null);
  const isWorkerBusyRef = useRef<boolean>(false);
  const pendingWorkerBatchRef = useRef<Track[]>([]);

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
      Object.keys(pendingGlobalFollowsRef.current).length;

    if (pendingCount === 0) return;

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
      if (mergeWorkerRef.current) {
        if (isWorkerBusyRef.current) pendingWorkerBatchRef.current.push(...batch);
        else {
          isWorkerBusyRef.current = true;
          mergeWorkerRef.current.postMessage({
            newTracksBatch: batch,
            existingTracks: tracksRef.current,
            currentPubkey: activePubkey,
            audioSettings: connectionSettings.audioSettings
          });
        }
      } else {
        setTracks(prev => {
        const next = mergeTrackBatches(batch, prev, activePubkey);
        setAlbums(groupTracksIntoAlbums(next, connectionSettings.audioSettings, activePubkey));

        const trackGroups = groupTracksByVersion(next, connectionSettings.audioSettings, activePubkey);
        setTopTracks(trackGroups.map(tg => tg.bestVersion).filter(t => !t.deleted).sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1)).slice(0, 50));

        return next;
        });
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
  }, [isPlaying, userProfile?.pubkey, connectionSettings]);

  const batchTimerRef = useRef<NodeJS.Timeout | null>(null);
  const scheduleBatchUpdate = useCallback(() => {
    if (!batchTimerRef.current) {
      batchTimerRef.current = setTimeout(() => {
        batchTimerRef.current = null;
        flushBatchUpdates();
      }, 1000);
    }
  }, [flushBatchUpdates]);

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
      let currentTracks: Track[] = [];
      for (let i = 0; i < cachedTracks.length; i += 500) {
        currentTracks = mergeTrackBatches(cachedTracks.slice(i, i + 500), currentTracks, activePubkey);
        await new Promise(r => setTimeout(r, 0));
      }
      if (currentTracks.length > 0) {
        const sorted = currentTracks.sort((a, b) => b.createdAt - a.createdAt);
        setTracks(sorted);
        
        // Initialize albums and top tracks from cache
        const initialAlbums = groupTracksIntoAlbums(sorted, connectionSettings.audioSettings, activePubkey);
        setAlbums(initialAlbums);
        
        const trackGroups = groupTracksByVersion(sorted, connectionSettings.audioSettings, activePubkey);
        setTopTracks(trackGroups.map(tg => tg.bestVersion).filter(t => !t.deleted).sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1)).slice(0, 50));

        const maxTs = Math.max(...sorted.map(t => t.createdAt));
        if (maxTs > 0) nostrClient.setLastKnownTimestamp(maxTs);
      }
      if (cachedPlaylists.length > 0) setPlaylists(cachedPlaylists);
      if (cachedProfiles.length > 0) {
        const profileMap: Record<string, NostrProfile> = {};
        cachedProfiles.forEach(p => profileMap[p.pubkey] = p);
        setProfiles(prev => ({ ...profileMap, ...prev }));
      }

      // Callbacks
      nostrClient.registerCallbacks(
        (t) => { pendingTracksRef.current.push(t); nostrClient.setLastKnownTimestamp(t.createdAt); scheduleBatchUpdate(); },
        (pl) => { pendingPlaylistsRef.current.push(pl); nostrClient.setLastKnownTimestamp(pl.createdAt); scheduleBatchUpdate(); },
        (s) => { pendingStatusesRef.current.push(s); scheduleBatchUpdate(); },
        (pk, queue, title, createdAt, roomId) => {
          unprocessedPubkeysRef.current.add(pk);
          const id = roomId || pk;
          setLiveStations(prev => {
            const existing = prev[id];
            if (existing && createdAt <= (existing as any).playlistLastUpdate) {
              return prev;
            }
            const room = existing || { id, host: pk, title, queue: [], status: 'PAUSED', position: 0, lastUpdate: 0 };
            return { 
              ...prev, 
              [id]: { 
                ...room, 
                queue, 
                title, 
                playlistLastUpdate: createdAt,
                lastUpdate: Math.max(room.lastUpdate, createdAt)
              } 
            };
          });
          scheduleBatchUpdate();
        },
        (pk, state, createdAt, roomId) => {
          unprocessedPubkeysRef.current.add(pk);
          const id = roomId || pk;
          setLiveStations(prev => {
            const existing = prev[id];
            if (existing && createdAt <= (existing as any).stateLastUpdate) {
              return prev;
            }
            const room = existing || { id, host: pk, title: 'Live Station', queue: [], status: 'PAUSED', position: 0, lastUpdate: 0 };
            return { 
              ...prev, 
              [id]: { 
                ...room, 
                currentTrackId: state.sha256, 
                position: state.position, 
                status: state.status, 
                lastUpdate: Math.max(room.lastUpdate, state.createdAt || createdAt),
                stateLastUpdate: createdAt
              } 
            };
          });
          scheduleBatchUpdate();
        },
        (pk, msg) => {
          unprocessedPubkeysRef.current.add(pk);
          setLiveChat(prev => {
            const exists = prev.some(m => m.id === msg.id);
            if (exists) return prev;
            return [...prev, { id: msg.id, pubkey: pk, content: msg.content, createdAt: msg.createdAt, roomId: msg.roomId }].slice(-100);
          });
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

  const dripTimerRef = useRef<number | null>(null);
  const targetTracksRef = useRef<Track[]>([]);
  const targetAlbumsRef = useRef<AlbumGroup[]>([]);

  const processDrip = useCallback(() => {
    if (targetTracksRef.current.length === 0 && targetAlbumsRef.current.length === 0) {
      dripTimerRef.current = null;
      return;
    }

    const CHUNK_SIZE = 500;
    
    if (targetTracksRef.current.length > 0) {
      const nextBatch = targetTracksRef.current.slice(0, CHUNK_SIZE);
      targetTracksRef.current = targetTracksRef.current.slice(CHUNK_SIZE);
      
      setTracksState(prev => {
        const next = [...prev, ...nextBatch];
        tracksRef.current = next;
        return next;
      });
    }

    if (targetAlbumsRef.current.length > 0) {
      const nextBatch = targetAlbumsRef.current.slice(0, Math.ceil(CHUNK_SIZE / 5));
      targetAlbumsRef.current = targetAlbumsRef.current.slice(Math.ceil(CHUNK_SIZE / 5));
      
      setAlbums(prev => [...prev, ...nextBatch]);
    }

    if (targetTracksRef.current.length > 0 || targetAlbumsRef.current.length > 0) {
      dripTimerRef.current = window.requestAnimationFrame(processDrip);
    } else {
      dripTimerRef.current = null;
    }
  }, []);

  // Merge Worker
  useEffect(() => {
    const worker = new Worker(new URL('../workers/merge.worker.ts', import.meta.url), { type: 'module' });
    mergeWorkerRef.current = worker;
    worker.onmessage = (e: MessageEvent) => {
      const { type, mergedTracks, albums: ma, topTracks: mtt } = e.data;
      if (type === 'merged') {
        // High priority: Top tracks are small, set them immediately
        if (mtt) setTopTracks(mtt);

        // Low priority: Drip-feed the massive tracks and albums arrays
        if (mergedTracks) {
          // If this is the FIRST batch, set it immediately for perceived speed
          if (tracksRef.current.length === 0) {
            setTracksState(mergedTracks);
            tracksRef.current = mergedTracks;
            if (ma) setAlbums(ma);
          } else {
            // Find what is actually NEW since our current state
            const currentIds = new Set(tracksRef.current.map(t => t.id));
            const newOnly = mergedTracks.filter((t: Track) => !currentIds.has(t.id));
            
            if (newOnly.length > 0) {
              targetTracksRef.current = [...targetTracksRef.current, ...newOnly];
              
              if (ma) {
                const currentAlbumIds = new Set(albums.map(a => a.id));
                const newAlbumsOnly = ma.filter((a: AlbumGroup) => !currentAlbumIds.has(a.id));
                targetAlbumsRef.current = [...targetAlbumsRef.current, ...newAlbumsOnly];
              }

              if (!dripTimerRef.current) {
                dripTimerRef.current = window.requestAnimationFrame(processDrip);
              }
            }
          }
        }

        isWorkerBusyRef.current = false;
        if (pendingWorkerBatchRef.current.length > 0) {
          const next = [...pendingWorkerBatchRef.current];
          pendingWorkerBatchRef.current = [];
          isWorkerBusyRef.current = true;
          worker.postMessage({ newTracksBatch: next, existingTracks: mergedTracks, currentPubkey: userProfile?.pubkey, audioSettings: connectionSettings.audioSettings });
        }
      }
    };
    return () => {
      worker.terminate();
      if (dripTimerRef.current) window.cancelAnimationFrame(dripTimerRef.current);
    };
  }, [userProfile?.pubkey, connectionSettings.audioSettings, processDrip, albums]);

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
    libraryMode,
    requestedProfilesRef,
    liveStations,
    activeStations,
    liveChat,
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
    startTask,
    updateTask,
    completeTask,
    failTask
  };
}
