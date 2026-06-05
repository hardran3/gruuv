/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from 'react';
import { Layers, Volume2, Globe, Heart, Award, Key, RefreshCw, Sparkle, Compass, Radio, Library, UploadCloud, Sliders, Search as SearchIcon } from 'lucide-react';
import { Track, Playlist, NostrProfile, ConnectionSettings, Comment, Zap, UserStatus, UploadQueueItem, MusicalProfile, AlbumGroup } from './types';
import * as nip19 from 'nostr-tools/nip19';
import Sidebar from './components/Sidebar';
import Player from './components/Player';
import Explore from './components/Explore';
import Search from './components/Search';
import SocialFeed from './components/SocialFeed';
import RightSidebar from './components/RightSidebar';
import PlaylistDetails from './components/PlaylistDetails';
import UploadTrack from './components/UploadTrack';
import Settings from './components/Settings';
import Visualizer from './components/Visualizer';
import QueueDrawer from './components/QueueDrawer';
import TrackList from './components/TrackList';
import LibraryView from './components/Library';
import TrackMetadataModal from './components/TrackMetadataModal';
import AlbumMetadataModal from './components/AlbumMetadataModal';
import EditPlaylistModal from './components/EditPlaylistModal';
import IdentityModal from './components/IdentityModal';
import OnboardingModal from './components/OnboardingModal';
import WelcomeModal from './components/WelcomeModal';
import { nostrClient } from './utils/nostr';
import { saveTrack, savePlaylist, deletePlaylist, getAllTracks, getAllPlaylists, saveProfile, saveProfilesBatch, getAllProfiles, saveTracksBatch, savePlaylistsBatch } from './utils/db';
import { 
  groupTracksIntoAlbums, 
  normalizeFormat, 
  mergeTrackBatches, 
  mergePlaylistBatches 
} from './utils/grouping';

const upsertTrack = (newTrack: Track, prevTracks: Track[], currentPubkey: string | undefined) => {
  return mergeTrackBatches([newTrack], prevTracks, currentPubkey);
};

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('explore');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [showVisualizer, setShowVisualizer] = useState(false);

  // Connection settings
  const [connectionSettings, setConnectionSettings] = useState<ConnectionSettings>(nostrClient.getSettings());
  
  // Nostr User state
  const [userProfile, setUserProfile] = useState<NostrProfile | null>(null);
  const [profiles, setProfiles] = useState<Record<string, NostrProfile>>({});
  const [viewingPubkey, setViewingPubkey] = useState<string | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [communityPubkeys, setCommunityPubkeys] = useState<string[]>([]);
  const [musicalProfile, setMusicalProfile] = useState<MusicalProfile | null>(null);
  const [musicalProfiles, setMusicalProfiles] = useState<Record<string, MusicalProfile>>({});
  const [libraryMode, setLibraryMode] = useState<'personal' | 'community'>('personal');
  const [activeTasks, setActiveTasks] = useState<import('./types').ActivityTask[]>([]);
  const conversionWorkerRef = useRef<Worker | null>(null);

  const [tracks, setTracksState] = useState<Track[]>([]);
  const tracksRef = useRef<Track[]>([]);

  // High-speed O(1) lookup sets for library and community presence badges
  const presenceSets = useMemo(() => {
    const library = new Set<string>();
    const community = new Set<string>();
    
    const myPubkey = userProfile?.pubkey;
    const communitySet = new Set(communityPubkeys);

    tracks.forEach(t => {
      // Personal Library check
      const isMine = myPubkey && (t.pubkey === myPubkey || (t.seenPubkeys && t.seenPubkeys.includes(myPubkey)));
      if (isMine) {
        if (t.sha256) library.add(t.sha256);
        if (t.dTag && t.pubkey) library.add(`36787:${t.pubkey}:${t.dTag}`);
      } else if (communityPubkeys.length > 0) {
        // Community Library check (only if not already in personal)
        const isCommunity = communitySet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => communitySet.has(pk)));
        if (isCommunity) {
          if (t.sha256) community.add(t.sha256);
          if (t.dTag && t.pubkey) community.add(`36787:${t.pubkey}:${t.dTag}`);
        }
      }
    });

    return { library, community };
  }, [tracks, userProfile?.pubkey, communityPubkeys]);

  const libraryPresence = presenceSets.library;
  const communityPresence = presenceSets.community;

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

  // Track feeds
  const [userStatuses, setUserStatuses] = useState<Record<string, UserStatus>>({});
  const [statusHistory, setStatusHistory] = useState<UserStatus[]>([]);
  const [albums, setAlbums] = useState<AlbumGroup[]>([]);
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  
  const setTracks = useCallback((newTracks: Track[] | ((prev: Track[]) => Track[])) => {
    setTracksState(prev => {
      const next = typeof newTracks === 'function' ? newTracks(prev) : newTracks;
      tracksRef.current = next;
      return next;
    });
  }, []);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);

  // Centralized grouping logic: offloaded to worker
  const allAlbums = albums;

  const [trackMetadataModal, setTrackMetadataModal] = useState<Track | null>(null);
  const [albumMetadataModal, setAlbumMetadataModal] = useState<AlbumGroup | null>(null);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);

  const [navAlbum, setNavAlbum] = useState<string | null>(null);
  const [navArtist, setNavArtist] = useState<string | null>(null);
  const [navYear, setNavYear] = useState<string | null>(null);

  // Audio state
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [seekCount, setSeekCount] = useState(0);
  const [playbackSessionId, setPlaybackSessionId] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<'none' | 'one' | 'all'>('none');
  const [shuffleMode, setShuffleMode] = useState(false);
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uploadGlobalStatus, setUploadGlobalStatus] = useState<'idle' | 'uploading' | 'success' | 'err'>('idle');
  const [uploadSelectedIndex, setUploadSelectedIndex] = useState<number>(-1);
  const isIdentityInitializedRef = useRef(false);

  // Check for first-time welcome slideshow
  useEffect(() => {
    const welcomeSeen = localStorage.getItem('gruuv_welcome_seen');
    if (!welcomeSeen) {
      setShowWelcomeModal(true);
    }
  }, []);

  useEffect(() => {
    conversionWorkerRef.current = new Worker(new URL('./workers/upload.worker.ts', import.meta.url));
    return () => {
      conversionWorkerRef.current?.terminate();
    };
  }, []);

  // One-time Identity Initialization on Startup
  useEffect(() => {
    if (isIdentityInitializedRef.current) return;
    isIdentityInitializedRef.current = true;

    // Load saved profile or check for extension / generate guest profile
    let activeProfile = nostrClient.getSavedProfile();
    if (!activeProfile) {
      const checkExtensionAndInit = async () => {
        // If a profile was set while we were waiting (e.g. via Restore modal), don't overwrite it
        if (tracksRef.current.length > 0 && !activeProfile) {
          // Re-check saved profile in case it was written during the wait
          activeProfile = nostrClient.getSavedProfile();
          if (activeProfile) {
            setUserProfile(activeProfile);
            setProfiles(prev => ({ ...prev, [activeProfile!.pubkey]: activeProfile! }));
            return;
          }
        }

        let extFound = false;
        if ((window as any).nostr) {
          extFound = true;
        } else {
          let attempts = 0;
          await new Promise<void>((resolve) => {
            const interval = setInterval(() => {
              attempts++;
              if ((window as any).nostr) {
                extFound = true;
                clearInterval(interval);
                resolve();
              } else if (attempts >= 5) { // 500ms
                clearInterval(interval);
                resolve();
              }
            }, 100);
          });
        }

        if (extFound) {
          setShowLoginModal(true);
        } else {
          console.log('No saved profile and no extension found. Generating guest identity...');
          activeProfile = nostrClient.generateNewProfile(true);
          setUserProfile(activeProfile);
          nostrClient.setActiveProfile(activeProfile);
          setProfiles(prev => ({
            ...prev,
            [activeProfile!.pubkey]: activeProfile!
          }));
        }
      };
      checkExtensionAndInit();
    } else {
      setUserProfile(activeProfile);
      nostrClient.setActiveProfile(activeProfile);
      setProfiles(prev => ({
        ...prev,
        [activeProfile!.pubkey]: activeProfile!
      }));
    }
  }, []);

  const filteredPlaylists = useMemo(() => {
    return playlists.filter(p => !p.deleted);
  }, [playlists]);

  // HTML Audio instances
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlCacheRef = useRef<string | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const hasPreBufferedRef = useRef<boolean>(false);
  const pendingTracksRef = useRef<Track[]>([]);
  const pendingPlaylistsRef = useRef<Playlist[]>([]);
  const pendingStatusesRef = useRef<UserStatus[]>([]);
  const pendingGlobalFollowsRef = useRef<Record<string, string[]>>({});
  const pendingProfilesRef = useRef<Record<string, NostrProfile>>({});
  const isSavingTracksRef = useRef<boolean>(false);
  const requestedProfilesRef = useRef<Set<string>>(new Set());
  const requestedFollowsRef = useRef<Set<string>>(new Set());

  // Web Audio Context for visualizer
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyzerNodeRef = useRef<AnalyserNode | null>(null);

  // Web Worker for track merging
  const mergeWorkerRef = useRef<Worker | null>(null);
  const isWorkerBusyRef = useRef<boolean>(false);
  const pendingWorkerBatchRef = useRef<Track[]>([]);
  
  const hasStartedPlaybackRef = useRef<boolean>(false);
  const lastPublishedStatusRef = useRef<string>('');
  const lastPublishedDurationRef = useRef<number>(0);
  const lastPublishedSeekCountRef = useRef<number>(0);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isPlaying || isUploading) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isPlaying, isUploading]);

  // Navigation & URL Synchronization
  const isPopStateRef = useRef(false);

  useEffect(() => {
    // Initial URL Parsing
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const pubkey = params.get('pubkey');
    const album = params.get('album');
    const artist = params.get('artist');
    const year = params.get('year');

    if (tab) {
      isPopStateRef.current = true;
      setActiveTab(tab);
      if (pubkey) setViewingPubkey(pubkey);
      if (album) setNavAlbum(album);
      if (artist) setNavArtist(artist);
      if (year) setNavYear(year);
    }
  }, []);

  useEffect(() => {
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }

    const params = new URLSearchParams();
    params.set('tab', activeTab);
    if (viewingPubkey) params.set('pubkey', viewingPubkey);
    if (selectedPlaylist) params.set('playlist', selectedPlaylist.id);
    if (navAlbum) params.set('album', navAlbum);
    if (navArtist) params.set('artist', navArtist);
    if (navYear) params.set('year', navYear);

    const searchStr = params.toString();
    if (window.location.search !== `?${searchStr}`) {
      window.history.pushState({}, '', `?${searchStr}`);
    }
  }, [activeTab, viewingPubkey, selectedPlaylist, navAlbum, navArtist, navYear]);

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      isPopStateRef.current = true;

      const tab = params.get('tab') || 'explore';
      setActiveTab(tab);
      setViewingPubkey(params.get('pubkey'));
      setNavAlbum(params.get('album'));
      setNavArtist(params.get('artist'));
      setNavYear(params.get('year'));

      const plId = params.get('playlist');
      if (plId) {
        const pl = playlists.find(p => p.id === plId);
        if (pl) setSelectedPlaylist(pl);
      } else {
        setSelectedPlaylist(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [playlists]);

  // Ensure playlist is selected if we load directly to playlist-detail
  useEffect(() => {
    if (playlists.length > 0 && activeTab === 'playlist-detail' && !selectedPlaylist) {
      const params = new URLSearchParams(window.location.search);
      const plId = params.get('playlist');
      if (plId) {
        const pl = playlists.find(p => p.id === plId);
        if (pl) setSelectedPlaylist(pl);
      }
    }
  }, [playlists, activeTab, selectedPlaylist]);

  // Real-time stats that match the list perfectly
  const [headerStats, setHeaderStats] = useState({ label: '', numTracks: 0, durationStr: '0m', uniqueArtists: 0, sizeStr: '0 MB' });
  const lastStatsUpdateRef = useRef<number>(0);

  // Sync header stats with tracks, throttled during scans for performance
  useEffect(() => {
    const now = Date.now();
    const isLibrary = activeTab === 'library';
    
    // CRITICAL: Strict throttling during active scans to prevent UI freeze
    // 2s during scan, 500ms otherwise
    const throttleTime = isScanning ? 2000 : 500;
    
    if (now - lastStatsUpdateRef.current < throttleTime) return;

    const pubkey = viewingPubkey || userProfile?.pubkey;
    
    let targetTracks: Track[] = [];
    if (isLibrary) {
      let targetPubkeys: string[] = [];
      if (viewingPubkey) {
        targetPubkeys = [viewingPubkey];
      } else {
        if (libraryMode === 'personal') {
          targetPubkeys = pubkey ? [pubkey] : [];
        } else {
          targetPubkeys = pubkey ? [pubkey, ...(communityPubkeys || [])] : [];
        }
      }
      
      const targetSet = new Set(targetPubkeys);
      targetTracks = targetPubkeys.length > 0
        ? tracks.filter(t => !t.deleted && (targetSet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => targetSet.has(pk)))))
        : [];
    } else {
      targetTracks = tracks.filter(t => !t.deleted);
    }

      const numTracks = targetTracks.length;
      const totalDuration = targetTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
      const uniqueArtists = new Set(targetTracks.map(t => t.artist).filter(Boolean)).size;
      const totalSize = targetTracks.reduce((sum, t) => sum + (t.size || 0), 0);

      // Format duration
      let durationStr = '0m';
      if (totalDuration > 0) {
        const hrs = Math.floor(totalDuration / 3600);
        const mins = Math.floor((totalDuration % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
      }

      // Format size
      let sizeStr = '0 MB';
    if (totalSize > 0) {
      const gb = totalSize / (1024 * 1024 * 1024);
      if (gb >= 0.1) {
        sizeStr = `${gb.toFixed(2)} GB`;
      } else {
        const mb = totalSize / (1024 * 1024);
        sizeStr = `${mb.toFixed(1)} MB`;
      }
    }

    setHeaderStats({
      label: isLibrary ? 'Library Size' : 'Network Size',
      numTracks,
      durationStr,
      uniqueArtists,
      sizeStr
    });
    lastStatsUpdateRef.current = now;
  }, [tracks, isScanning, activeTab, viewingPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  // Use headerStats instead of useMemo to avoid blocking the render loop
  const stats = headerStats;

  // Initialize and connect to relays
  useEffect(() => {
    // 0. Load cached data from IndexedDB
    const loadCache = async () => {
      try {
        const cachedTracks = await getAllTracks();
        const cachedPlaylists = await getAllPlaylists();
        const cachedProfiles = await getAllProfiles();
        
        // Re-run deduplication on load to ensure DB migration/sync issues are cleaned up in memory
        const activePubkey = nostrClient.getActivePubkey || undefined;
        
        // Use batch merging to avoid O(N^2) behavior on startup
        // Processing in chunks of 500 to yield to the main thread
        let currentTracks: Track[] = [];
        const CHUNK_SIZE = 500;
        for (let i = 0; i < cachedTracks.length; i += CHUNK_SIZE) {
          const chunk = cachedTracks.slice(i, i + CHUNK_SIZE);
          currentTracks = mergeTrackBatches(chunk, currentTracks, activePubkey);
          // Yield to UI between chunks
          await new Promise(r => setTimeout(r, 0));
        }

        if (currentTracks.length > 0) {
          const sorted = currentTracks.sort((a, b) => b.createdAt - a.createdAt);
          setTracks(sorted);

          // Populate maxTs
          let maxTs = 0;
          sorted.forEach((t) => {
            if (t.createdAt > maxTs) maxTs = t.createdAt;
          });
          
          // FULFILLMENT: Stay up to date by syncing only new events
          if (maxTs > 0) {
            nostrClient.setLastKnownTimestamp(maxTs);
            nostrClient.deltaSync(maxTs);
          }
        }
        if (cachedPlaylists.length > 0) {
          setPlaylists(cachedPlaylists);
        }
        if (cachedProfiles.length > 0) {
          const profileMap: Record<string, NostrProfile> = {};
          cachedProfiles.forEach(p => {
            profileMap[p.pubkey] = p;
          });
          setProfiles(prev => ({ ...profileMap, ...prev }));
        }
        console.log(`Loaded ${currentTracks.length} tracks, ${cachedPlaylists.length} playlists, and ${cachedProfiles.length} profiles from local cache.`);
      } catch (e) {
        console.warn('Failed to load local metadata cache:', e);
      }
    };
    loadCache();

    // Register callbacks to buffer incoming events for batch processing
    nostrClient.registerCallbacks(
      (newTrack) => {
        pendingTracksRef.current.push(newTrack);
        nostrClient.setLastKnownTimestamp(newTrack.createdAt);
        scheduleBatchUpdate();
      },
      (newPlaylist) => {
        pendingPlaylistsRef.current.push(newPlaylist);
        nostrClient.setLastKnownTimestamp(newPlaylist.createdAt);
        scheduleBatchUpdate();
      },
      (newStatus) => {
        pendingStatusesRef.current.push(newStatus);
        scheduleBatchUpdate();
      }
    );

    nostrClient.registerSettingsCallback((newSettings) => {
      setConnectionSettings({ ...newSettings });
    });

    nostrClient.registerCommunityListCallback((pubkeys) => {
      setCommunityPubkeys(pubkeys);
      if (pubkeys.length > 0) {
        nostrClient.fetchUserMetadata(pubkeys);
      }
    });

    nostrClient.registerMusicalProfileCallback((profile) => {
      setMusicalProfile(profile);
    });

    nostrClient.registerGlobalMusicalProfilesCallback((profiles) => {
      setMusicalProfiles(profiles);
    });

    nostrClient.registerGlobalCommunityListCallback((pubkey, followedPubkeys) => {
      pendingGlobalFollowsRef.current[pubkey] = followedPubkeys;
      scheduleBatchUpdate();
    });

    // When a Kind 0 event arrives, merge the real profile data into state
    nostrClient.registerProfileCallback((update) => {
      if (update.pubkey) {
        const existing = pendingProfilesRef.current[update.pubkey];
        if (!existing || update.createdAt >= existing.createdAt) {
          pendingProfilesRef.current[update.pubkey] = update as NostrProfile;
          scheduleBatchUpdate();
        }
        
        // If it's the active user, also update userProfile
        const activePubkey = nostrClient.getActivePubkey;
        if (activePubkey && update.pubkey === activePubkey) {
          setUserProfile(prev => prev ? { ...prev, ...update } : prev);
        }
      } else {
        // Fallback for when pubkey is missing
        setUserProfile(prev => prev ? { ...prev, ...update } : prev);
      }
    });

    // Connect Nostr WS Streams
    nostrClient.connect();

    // Initial Scan trigger for first run (background)
    const hasRunBefore = localStorage.getItem('gruuv_has_run_before');
    if (!hasRunBefore) {
      const triggerScan = async () => {
        // Wait briefly (3s) before starting background scan to ensure initial UI loads smoothly
        await new Promise(r => setTimeout(r, 3000));
        try {
          // Run exhaustive light scan in background for first run to populate library
          console.log('Starting initial background light scan...');
          await nostrClient.lightScan();
          localStorage.setItem('gruuv_has_run_before', 'true');
          console.log('Initial light scan complete.');
        } catch (e) {
          console.error('Initial light scan failed:', e);
        }
      };
      triggerScan();
    }

    // Load initial seeds
    setTracks(nostrClient.getLocalTracksFeed());
    setPlaylists(nostrClient.getLocalPlaylistsFeed());

    // Deep-linking check
    const params = new URLSearchParams(window.location.search);
    const naddr = params.get('naddr');
    if (naddr) {
      try {
        const decoded = nip19.decode(naddr);
        if (decoded.type === 'naddr') {
          const { identifier, pubkey, kind } = decoded.data;

          // Small delay to allow initial fetch/load to populate the state
          setTimeout(() => {
            if (kind === 36787) {
              setTracks(currentTracks => {
                const linkedTrack = currentTracks.find(t => 
                  t.dTag === identifier && t.pubkey === pubkey
                );
                if (linkedTrack) {
                  playTrack(linkedTrack);
                }
                return currentTracks;
              });
            } else if (kind === 34139) {
              setPlaylists(currentPlaylists => {
                const linkedPlaylist = currentPlaylists.find(p => 
                  p.dTag === identifier && p.creator === pubkey
                );
                if (linkedPlaylist) {
                  handleSelectPlaylist(linkedPlaylist);
                }
                return currentPlaylists;
              });
            }
          }, 1500);
        }
      } catch (err) {
        console.warn('Failed to decode naddr from URL:', err);
      }
    }

    // Instantiate native browser helper
    const audio = new Audio();
    audioRef.current = audio;
    return () => {
      audio.pause();
      if (blobUrlCacheRef.current) {
        URL.revokeObjectURL(blobUrlCacheRef.current);
      }
      if (preloadAudioRef.current) {
        preloadAudioRef.current.pause();
        preloadAudioRef.current.src = '';
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  const getNextTrackIndex = () => {
    if (queue.length === 0) return -1;
    if (shuffleMode) {
      return Math.floor(Math.random() * queue.length);
    }
    let nextIndex = currentIndex + 1;
    if (nextIndex >= queue.length) {
      if (repeatMode === 'all') {
        return 0;
      }
      return -1;
    }
    return nextIndex;
  };

  const preBufferNextTrack = async () => {
    if (queue.length === 0 || currentIndex === -1) return;
    const nextIndex = getNextTrackIndex();
    if (nextIndex === -1 || nextIndex === currentIndex) return;

    const nextTrack = queue[nextIndex];
    if (!nextTrack) return;

    try {
      const nextUrl = nextTrack.url;

      if (!preloadAudioRef.current) {
        preloadAudioRef.current = new Audio();
      }

      if (preloadAudioRef.current.src !== nextUrl) {
        preloadAudioRef.current.src = nextUrl;
        preloadAudioRef.current.load();
        console.log(`[Pre-buffer] Prefetching next track: "${nextTrack.title}"`);
      }
    } catch (e) {
      console.warn('[Pre-buffer] Failed to prebuffer next track:', e);
    }
  };

  // Reset pre-buffer flag when track changes
  useEffect(() => {
    hasPreBufferedRef.current = false;
  }, [currentTrack?.id]);

  // Initialize Web Worker for background track merging
  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/merge.worker.ts', import.meta.url),
      { type: 'module' }
    );
    mergeWorkerRef.current = worker;

    worker.onmessage = (event: MessageEvent) => {
      const { type, mergedTracks, albums: mergedAlbums, topTracks: mergedTopTracks } = event.data;
      if (type === 'merged') {
        setTracks(mergedTracks);
        if (mergedAlbums) setAlbums(mergedAlbums);
        if (mergedTopTracks) setTopTracks(mergedTopTracks);
        isWorkerBusyRef.current = false;

        if (pendingWorkerBatchRef.current.length > 0) {
          const nextBatch = [...pendingWorkerBatchRef.current];
          pendingWorkerBatchRef.current = [];
          
          isWorkerBusyRef.current = true;
          const activePubkey = nostrClient.getActivePubkey || undefined;
          const settings = nostrClient.getSettings();
          worker.postMessage({
            newTracksBatch: nextBatch,
            existingTracks: mergedTracks,
            currentPubkey: activePubkey,
            audioSettings: settings.audioSettings
          });
        }
      }
    };

    return () => {
      worker.terminate();
    };
  }, []);

  // Flush incoming buffered batches to states/IndexedDB
  const flushBatchUpdates = useCallback(() => {
    // Mandate: If playing OR hidden, throttle processing to avoid CPU spikes that cause audio crackling.
    const isHidden = document.visibilityState === 'hidden';
    const shouldThrottle = isPlaying || isHidden;
    const now = Math.floor(Date.now() / 1000);

    // 1. Periodically clean up expired statuses from the UI state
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

    const hasFollows = Object.keys(pendingGlobalFollowsRef.current).length > 0;
    const hasProfiles = Object.keys(pendingProfilesRef.current).length > 0;
    
    // Total pending count for throttling logic
    const pendingCount = 
      pendingTracksRef.current.length +
      pendingPlaylistsRef.current.length +
      pendingStatusesRef.current.length +
      Object.keys(pendingProfilesRef.current).length +
      Object.keys(pendingGlobalFollowsRef.current).length;

    if (pendingCount === 0) return;

    // If we should throttle, only process if the buffer is getting dangerously large (> 2000 items)
    if (shouldThrottle && pendingCount < 2000 && !isHidden) {
      // Small yield delay if playing to keep UI responsive
      return; 
    }

    const activePubkey = nostrClient.getActivePubkey || undefined;
    const settings = nostrClient.getSettings();
    const mode = settings.cacheMode || 'all';

    if (hasFollows) {
      const batch = { ...pendingGlobalFollowsRef.current };
      pendingGlobalFollowsRef.current = {};
      let updatedFollows: Record<string, string[]> | null = null;
      setGlobalFollows(prev => {
        const merged = { ...prev };
        let changed = false;
        (Object.entries(batch) as [string, string[]][]).forEach(([pubkey, followedPubkeys]) => {
          const existing = merged[pubkey];
          if (!existing || existing.length !== followedPubkeys.length || !existing.every((v, i) => v === followedPubkeys[i])) {
            merged[pubkey] = followedPubkeys;
            globalFollowsTimestampsRef.current[pubkey] = now;
            changed = true;
          }
        });
        if (changed) {
          updatedFollows = merged;
          return merged;
        }
        return prev;
      });

      if (updatedFollows) {
        try {
          localStorage.setItem('gruuv_global_follows_cache', JSON.stringify(updatedFollows));
          localStorage.setItem('gruuv_global_follows_timestamps', JSON.stringify(globalFollowsTimestampsRef.current));
        } catch (e) {
          console.warn('Failed to save global follows cache to localStorage:', e);
        }
      }
    }

    if (hasProfiles) {
      const batch = { ...pendingProfilesRef.current };
      pendingProfilesRef.current = {};
      const profilesToSave: NostrProfile[] = [];
      setProfiles(prev => {
        const merged = { ...prev };
        let changed = false;
        (Object.entries(batch) as [string, NostrProfile][]).forEach(([pubkey, update]) => {
          const existing = merged[pubkey] || {};
          if (!existing.createdAt || update.createdAt >= existing.createdAt) {
            const updatedProfile = { ...existing, ...update } as NostrProfile;
            merged[pubkey] = updatedProfile;
            profilesToSave.push(updatedProfile);
            changed = true;
          }
        });
        return changed ? merged : prev;
      });

      if (profilesToSave.length > 0) {
        saveProfilesBatch(profilesToSave).catch(err => console.error('Failed to save profiles batch:', err));
      }
    }

    if (pendingStatusesRef.current.length > 0) {
      const batch = [...pendingStatusesRef.current];
      pendingStatusesRef.current = [];

      setUserStatuses(prev => {
        const updated = { ...prev };
        batch.forEach(status => {
          const existing = updated[status.pubkey];
          if (!existing || status.createdAt >= existing.createdAt) {
            const isExpired = (status.expiration && status.expiration < now) || 
                              (!status.expiration && (now - status.createdAt) > 1800);
            const isCleared = status.content.trim() === '';
            if (isExpired || isCleared) {
              delete updated[status.pubkey];
            } else {
              updated[status.pubkey] = status;
            }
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
            const exists = updated.some(s => 
              s.pubkey === status.pubkey && 
              s.content === status.content && 
              Math.abs(s.createdAt - status.createdAt) < 300
            );
            if (!exists) updated.unshift(status);
          }
        });
        return updated.slice(0, 100);
      });
    }

    if (pendingTracksRef.current.length > 0) {
      const batch = [...pendingTracksRef.current];
      pendingTracksRef.current = [];
      
      if (mergeWorkerRef.current) {
        if (isWorkerBusyRef.current) {
          pendingWorkerBatchRef.current.push(...batch);
        } else {
          isWorkerBusyRef.current = true;
          const settings = nostrClient.getSettings();
          mergeWorkerRef.current.postMessage({
            newTracksBatch: batch,
            existingTracks: tracksRef.current,
            currentPubkey: activePubkey,
            audioSettings: settings.audioSettings
          });
        }
      } else {
        setTracks(prev => {
          const next = mergeTrackBatches(batch, prev, activePubkey);
          const settings = nostrClient.getSettings();
          setAlbums(groupTracksIntoAlbums(next, settings.audioSettings, activePubkey));
          setTopTracks([...next]
            .filter(t => !t.deleted)
            .sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1))
            .slice(0, 50));
          return next;
        });
      }
      
      const toCache = mode === 'all' 
        ? batch 
        : (mode === 'library' && activePubkey 
            ? batch.filter(t => t.pubkey === activePubkey || (t.seenPubkeys && t.seenPubkeys.includes(activePubkey))) 
            : []);
      
      if (toCache.length > 0) {
        saveTracksBatch(toCache, activePubkey || undefined)
          .catch(err => console.error('Failed to cache track batch:', err));
      }
    }

    if (pendingPlaylistsRef.current.length > 0) {
      const batch = [...pendingPlaylistsRef.current];
      pendingPlaylistsRef.current = [];

      setPlaylists(prev => mergePlaylistBatches(batch, prev));

      const toCache = mode === 'all' 
        ? batch 
        : (mode === 'library' && activePubkey 
            ? batch.filter(p => p.creator === activePubkey) 
            : []);

      if (toCache.length > 0) {
        savePlaylistsBatch(toCache).catch(err => console.error('Failed to cache playlist batch:', err));
      }
    }
  }, []);

  const batchTimerRef = useRef<NodeJS.Timeout | null>(null);

  const scheduleBatchUpdate = useCallback(() => {
    const pendingCount = 
      pendingTracksRef.current.length +
      pendingPlaylistsRef.current.length +
      pendingStatusesRef.current.length +
      Object.keys(pendingProfilesRef.current).length +
      Object.keys(pendingGlobalFollowsRef.current).length;

    if (pendingCount >= 500) {
      if (batchTimerRef.current) {
        clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      flushBatchUpdates();
    } else if (!batchTimerRef.current) {
      batchTimerRef.current = setTimeout(() => {
        batchTimerRef.current = null;
        flushBatchUpdates();
      }, 500);
    }
  }, [flushBatchUpdates]);

  // Periodic/fallback status expiration cleanup & flush
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        flushBatchUpdates();
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [flushBatchUpdates]);

  // Separate Effect for Audio Listeners to avoid stale closures
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onPlay = () => {
      setIsPlaying(true);
      setPlaybackSessionId(s => s + 1);

      // Initialize Web Audio Context
      try {
        if (!audioContextRef.current) {
          audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
          const source = audioContextRef.current.createMediaElementSource(audio);
          const analyzer = audioContextRef.current.createAnalyser();
          analyzer.fftSize = 256;
          source.connect(analyzer);
          analyzer.connect(audioContextRef.current.destination);
          analyzerNodeRef.current = analyzer;
        }
        
        // OPTIMIZATION: Only resume AudioContext if the tab is visible OR the visualizer is open.
        // This creates a "Clean Audio Path" for background playback on mobile/desktop.
        if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
          const shouldRunVisualizer = document.visibilityState === 'visible' || showVisualizer;
          if (shouldRunVisualizer) {
            audioContextRef.current.resume();
          }
        }
      } catch (e) {
        // This happens if the server doesn't support CORS. 
        // We catch it so the music still plays, even if the visualizer is flat.
        console.warn('[Playback] Visualizer failed to connect due to CORS restrictions. Audio will still play.');
        analyzerNodeRef.current = null;
      }
    };
    const onPause = () => setIsPlaying(false);
    const onLoadedMetadata = () => {
      setAudioDuration(audio.duration || 0);
    };
    const onTimeUpdate = () => {
      // Start pre-buffering next track when current track is past 50% progress
      const dur = audio.duration || 0;
      if (dur > 0 && audio.currentTime > dur * 0.5 && !hasPreBufferedRef.current) {
        hasPreBufferedRef.current = true;
        preBufferNextTrack();
      }
    };
    const onEnded = () => {
      setIsPlaying(false);
      handleTrackEnded();
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
    };
  }, [queue, currentIndex, repeatMode, shuffleMode, currentTrack, showVisualizer]); 

  // Sync MediaSession playback state
  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    }
  }, [isPlaying]);

  // Cross-Platform Visibility Management
  useEffect(() => {
    const handleVisibilityChange = () => {
      const isHidden = document.visibilityState === 'hidden';
      const ctx = audioContextRef.current;
      
      if (ctx) {
        if (isHidden && !showVisualizer) {
          // Suspend visualizer engine in background to preserve CPU for audio thread
          ctx.suspend();
          console.log('[Stability] Suspended AudioContext (tab hidden)');
        } else if (!isHidden && isPlaying) {
          // Restore visualizer when tab returns to focus
          ctx.resume();
          console.log('[Stability] Resumed AudioContext (tab visible)');
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isPlaying, showVisualizer]);

  // Broadcast NIP-38 User Status (Kind 30315) based on playback state
  // Debounced to prevent transient pause events during track switches from
  // sending a CLEAR that races with and overwrites the subsequent SET.
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!userProfile?.pubkey || !audioRef.current) return;

    const statusKey = `${isPlaying}-${currentTrack?.id || 'none'}-${playbackSessionId}`;
    const currentDuration = audioRef.current.duration > 0 ? audioRef.current.duration : (currentTrack?.duration || 0);
    const durationSignificantChange = Math.abs(currentDuration - lastPublishedDurationRef.current) > 1;
    const seekOccurred = seekCount !== lastPublishedSeekCountRef.current;

    if (lastPublishedStatusRef.current === statusKey && !durationSignificantChange && !seekOccurred) return;

    // Cancel any pending broadcast — the state is still settling
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }

    // Capture values for the closure
    const capturedIsPlaying = isPlaying;
    const capturedTrack = currentTrack;
    const capturedDuration = currentDuration;
    const capturedSeekCount = seekCount;
    const capturedAudio = audioRef.current;

    statusTimerRef.current = setTimeout(() => {
      statusTimerRef.current = null;
      if (capturedIsPlaying && capturedTrack) {
        hasStartedPlaybackRef.current = true;
        lastPublishedStatusRef.current = statusKey;
        lastPublishedDurationRef.current = capturedDuration;
        lastPublishedSeekCountRef.current = capturedSeekCount;

        // Calculate expiration: Now + remaining duration of track
        const now = Math.floor(Date.now() / 1000);
        const safeDuration = capturedDuration > 0 ? capturedDuration : 240;
        const remaining = Math.max(0, safeDuration - capturedAudio.currentTime);
        const expiration = now + Math.round(remaining) + 300;
        
        nostrClient.publishUserStatus(capturedTrack, expiration);
      } else if (hasStartedPlaybackRef.current) {
        lastPublishedStatusRef.current = statusKey;
        lastPublishedDurationRef.current = 0;
        lastPublishedSeekCountRef.current = capturedSeekCount;
        nostrClient.publishUserStatus(null);
      }
    }, 2000); // Increased from 600ms to 2000ms to bridge track changes

    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
    };
  }, [isPlaying, currentTrack?.id, userProfile?.pubkey, seekCount, playbackSessionId, audioDuration]);

  // Check for onboarding requirement
  useEffect(() => {
    // ONLY trigger onboarding for locally-managed identities (those with a private key)
    // Extension users should NEVER see onboarding as they already have a network identity.
    // Skip automatic onboarding for guests to allow "instant-on" experience.
    if (userProfile && userProfile.pubkey && userProfile.privkey && !userProfile.isGuest) {
      const hasCompletedOnboarding = localStorage.getItem(`gruuv_onboarding_done_${userProfile.pubkey}`);
      if (!hasCompletedOnboarding) {
        // Simple heuristic for "new" or "default" profile
        const isDefaultName = ['New Artist', 'Anon Gruuv\'r', 'New Groover'].includes(userProfile.name) || userProfile.name.startsWith('npub1');
        const isDefaultPicture = !userProfile.picture || userProfile.picture.includes('dicebear.com');
        
        if (isDefaultName || isDefaultPicture) {
          setShowOnboarding(true);
        }
      }
    }
  }, [userProfile?.pubkey, userProfile?.privkey, userProfile?.isGuest]);

  // Sync active user profile with the Nostr Client connection settings
  useEffect(() => {
    if (userProfile && userProfile.pubkey) {
      nostrClient.setActiveProfile(userProfile);
    }
  }, [userProfile]);

  // Update volume and mute states
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // Load track and media sources dynamically
  const loadTrackSource = useCallback(async (track: Track) => {
    if (!audioRef.current) return;

    // Clean old transient Blobs if cached
    if (blobUrlCacheRef.current) {
      URL.revokeObjectURL(blobUrlCacheRef.current);
      blobUrlCacheRef.current = null;
    }

    try {
      audioRef.current.src = track.url;
    } catch (e) {
      console.error("Audio block retrieval failed, falling back to static stream URL.", e);
      audioRef.current.src = track.url;
    }
  }, []);

  const playTrack = useCallback(async (track: Track) => {
    if (!audioRef.current) return;

    let newQueue = [...queue];
    let newIndex = newQueue.findIndex(t => t.id === track.id);

    if (newIndex === -1) {
      // If track is not in queue, insert it after current index
      const insertAt = currentIndex + 1;
      newQueue.splice(insertAt, 0, track);
      newIndex = insertAt;
      setQueue(newQueue);
    }

    setCurrentIndex(newIndex);
    setCurrentTrack(track);
    await loadTrackSource(track);
    
    try {
      await audioRef.current.play();
      setIsPlaying(true);
    } catch (err) {
      console.warn("Autoplay block triggered or format load failure.", err);
    }
  }, [queue, currentIndex, loadTrackSource]);

  const handlePlayNext = useCallback((track: Track) => {
    const newQueue = [...queue];
    const existingIdx = newQueue.findIndex(t => t.id === track.id);
    
    if (existingIdx !== -1) {
      // Remove if already exists, then re-insert at next pos
      newQueue.splice(existingIdx, 1);
    }
    
    const insertAt = currentIndex + 1;
    newQueue.splice(insertAt, 0, track);
    setQueue(newQueue);
    
    // Adjust currentIndex if we removed something before it
    if (existingIdx !== -1 && existingIdx < currentIndex) {
      setCurrentIndex(currentIndex - 1);
    }
  }, [queue, currentIndex]);

  const handleToggleMute = useCallback(() => setIsMuted(prev => !prev), []);
  const handleToggleRepeat = useCallback(() => {
    setRepeatMode(prev => prev === 'none' ? 'all' : prev === 'all' ? 'one' : 'none');
  }, []);
  const handleToggleShuffle = useCallback(() => setShuffleMode(prev => !prev), []);
  const handleToggleQueue = useCallback(() => setShowQueueDrawer(prev => !prev), []);

  const handleAddToQueue = useCallback((tracks: Track | Track[]) => {
    const toAdd = Array.isArray(tracks) ? tracks : [tracks];
    setQueue(prev => {
      // Filter out duplicates that are already in queue if we want to avoid them, 
      // or just append. Let's append but maybe filter out if they are EXACTLY the same instance?
      // User said "add to queue", usually implies appending.
      const newTracks = toAdd.filter(t => !prev.some(et => et.id === t.id));
      if (newTracks.length === 0) return prev;
      return [...prev, ...newTracks];
    });
  }, []);

  const handleSaveQueueAsPlaylist = () => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    if (queue.length === 0) return;

    const title = prompt('Enter a title for this playlist from queue:', `Queue ${new Date().toLocaleDateString()}`);
    if (!title) return;

    const newPlaylist: Playlist = {
      id: `local-plist-${Math.random().toString(36).substr(2, 9)}`,
      title: title,
      description: 'Saved from play queue',
      trackIds: queue.map(t => (t.pubkey && t.dTag) ? `36787:${t.pubkey}:${t.dTag}` : t.id),
      creator: userProfile.pubkey,
      creatorName: userProfile.name,
      createdAt: Math.floor(Date.now() / 1000),
      isPublic: false
    };

    nostrClient.publishPlaylist(newPlaylist).then((savedPlaylist) => {
      setPlaylists(prev => [...prev, savedPlaylist]);
      alert(`Queue saved as playlist "${title}"!`);
    });
  };

  const loadAndPlayIndex = useCallback(async (index: number) => {
    if (!audioRef.current || index < 0 || index >= queue.length) return;
    
    const track = queue[index];
    await loadTrackSource(track);
    try {
      await audioRef.current.play();
      setIsPlaying(true);
    } catch (_) {}
  }, [queue, loadTrackSource]);

  const skipNext = useCallback(() => {
    if (queue.length === 0) return;

    let nextIndex = currentIndex + 1;
    if (shuffleMode) {
      nextIndex = Math.floor(Math.random() * queue.length);
    } else if (nextIndex >= queue.length) {
      if (repeatMode === 'all') {
        nextIndex = 0;
      } else {
        setIsPlaying(false);
        return; // arrived at end of playlist with no repeat
      }
    }

    const nextTrack = queue[nextIndex];
    if (nextTrack) {
      setCurrentIndex(nextIndex);
      setCurrentTrack(nextTrack);
      loadAndPlayIndex(nextIndex);
    }
  }, [queue, currentIndex, shuffleMode, repeatMode, loadAndPlayIndex]);

  const handleTrackEnded = useCallback(() => {
    if (repeatMode === 'one') {
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
        setIsPlaying(true);
      }
    } else {
      skipNext();
    }
  }, [repeatMode, skipNext]);

  const handleSeek = useCallback((seconds: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      setSeekCount(prev => prev + 1);
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    if (!audioRef.current) return;
    
    if (!currentTrack && queue.length > 0) {
      // If no track selected but queue exists, play the first one
      playTrack(queue[0]);
      return;
    }

    if (!currentTrack) return;

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  }, [isPlaying, currentTrack, queue, playTrack]);

  const skipPrevious = useCallback(() => {
    if (queue.length === 0 || currentIndex === -1) return;

    let prevIndex = currentIndex - 1;
    if (prevIndex < 0) {
      if (repeatMode === 'all') {
        prevIndex = queue.length - 1;
      } else {
        prevIndex = 0; // lock to start of song
      }
    }

    const prevTrack = queue[prevIndex];
    if (prevTrack) {
      setCurrentIndex(prevIndex);
      setCurrentTrack(prevTrack);
      loadAndPlayIndex(prevIndex);
    }
  }, [queue, currentIndex, repeatMode, loadAndPlayIndex]);

  // Media Session API Implementation
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'Gruuv',
        artwork: [
          { src: currentTrack.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300', sizes: '300x300', type: 'image/jpeg' },
          { src: currentTrack.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500', sizes: '500x500', type: 'image/jpeg' }
        ]
      });

      // Register OS-level playback handlers
      navigator.mediaSession.setActionHandler('play', () => {
        if (audioRef.current) audioRef.current.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (audioRef.current) audioRef.current.pause();
      });
      navigator.mediaSession.setActionHandler('previoustrack', skipPrevious);
      navigator.mediaSession.setActionHandler('nexttrack', skipNext);
      
      // Optional seeking
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        if (audioRef.current) audioRef.current.currentTime = Math.max(audioRef.current.currentTime - (details.seekOffset || 10), 0);
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        if (audioRef.current) audioRef.current.currentTime = Math.min(audioRef.current.currentTime + (details.seekOffset || 10), audioRef.current.duration);
      });

    } catch (e) {
      console.warn('[MediaSession] Failed to set metadata or handlers:', e);
    }

    return () => {
      // Clear handlers on cleanup
      if ('mediaSession' in navigator) {
        ['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward'].forEach(h => {
          try { navigator.mediaSession.setActionHandler(h as any, null); } catch (_) {}
        });
      }
    };
  }, [currentTrack, skipNext, skipPrevious]);

  const handleVolumeChange = useCallback((volValue: number) => {
    setVolume(volValue);
    if (volValue > 0) setIsMuted(false);
  }, []);

  const handleSetActiveTab = useCallback((tab: string) => {
    setActiveTab(tab);
    setNavAlbum(null);
    setNavArtist(null);
    setNavYear(null);
    setViewingPubkey(null);
  }, []);

  const handleLoginSuccess = useCallback((profile: NostrProfile) => {
    setUserProfile(profile);
    setShowLoginModal(false);
  }, []);

  const updateTask = useCallback((taskId: string, updates: Partial<import('./types').ActivityTask>) => {
    setActiveTasks(prev => {
      const existing = prev.find(t => t.id === taskId);
      if (!existing) return prev;
      return prev.map(t => t.id === taskId ? { ...t, ...updates } : t);
    });
  }, []);

  const startTask = useCallback((label: string, type: 'import' | 'upload' | 'broadcast' = 'import') => {
    const taskId = `${type}-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type,
      label,
      progress: 0,
      status: 'pending'
    }]);
    return taskId;
  }, []);

  const completeTask = useCallback((taskId: string, message?: string) => {
    updateTask(taskId, { progress: 100, status: 'success', message });
    setTimeout(() => {
      setActiveTasks(prev => prev.filter(t => t.id !== taskId));
    }, 5000);
  }, [updateTask]);

  const failTask = useCallback((taskId: string, message?: string) => {
    updateTask(taskId, { status: 'failed', message });
    setTimeout(() => {
      setActiveTasks(prev => prev.filter(t => t.id !== taskId));
    }, 10000);
  }, [updateTask]);

  const handleConvertFlacAlbum = useCallback(async (album: import('./utils/grouping').AlbumGroup) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }

    const taskId = `convert-${album.id}-${Date.now()}`;
    const bitrate = connectionSettings.audioSettings?.autoMp3Bitrate !== 'off' 
      ? Number(connectionSettings.audioSettings?.autoMp3Bitrate || 256) 
      : 256;

    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'upload',
      label: `Enhancing "${album.name}" to MP3`,
      progress: 0,
      status: 'pending'
    }]);

    try {
      // Group tracks by logical song (title) to determine what needs converting vs cloning
      const tracksByTitle = new Map<string, Track[]>();
      album.tracks.forEach(t => {
        const titleKey = (t.title || '').toLowerCase().trim();
        if (!tracksByTitle.has(titleKey)) tracksByTitle.set(titleKey, []);
        tracksByTitle.get(titleKey)!.push(t);
      });

      const toConvert: Track[] = [];
      const toClone: Track[] = [];

      for (const versions of Array.from(tracksByTitle.values())) {
        const mp3Versions = versions.filter(v => (v.format || '').toLowerCase() === 'mp3');
        const flacVersions = versions.filter(v => (v.format || '').toLowerCase() === 'flac');

        if (mp3Versions.length > 0) {
          // Song already has an MP3 version. Pick the best one and clone to library.
          const bestMp3 = [...mp3Versions].sort((a, b) => (parseInt(b.bitrate || '0') - parseInt(a.bitrate || '0')))[0];
          toClone.push(bestMp3);
        } else if (flacVersions.length > 0) {
          // Missing MP3. We'll convert the FLAC.
          toConvert.push(flacVersions[0]);
        }
      }

      const total = toConvert.length + toClone.length;
      let completed = 0;

      // 1. First, process already existing MP3s (clone them to user's library)
      for (const track of toClone) {
        updateTask(taskId, { 
          progress: Math.round((completed / total) * 100),
          message: `Adding existing MP3: "${track.title}"...`
        });

        const allLocalTracks = await getAllTracks();
        const existing = allLocalTracks.find(t => t.sha256 === track.sha256 && t.pubkey === userProfile.pubkey);
        
        if (!existing) {
          await nostrClient.cloneTrackToLibrary(track, userProfile);
        }
        completed++;
      }

      // 2. Second, process conversions for missing tracks
      if (toConvert.length > 0) {
        // Ensure worker is ready before starting the batch
        const checkWorkerReady = async (attempts = 0): Promise<void> => {
          if (attempts > 50) throw new Error('Conversion engine failed to initialize (timeout)');
          
          const isReady = await new Promise<boolean>((resolve) => {
            const worker = conversionWorkerRef.current;
            if (!worker) return resolve(false);
            
            const id = `ready-check-${Date.now()}`;
            const handler = (e: MessageEvent) => {
              const { type, data } = e.data;
              if (type === 'encodeMp3Error' && data.id === id && data.error === 'lamejs not loaded') {
                worker.removeEventListener('message', handler);
                resolve(false);
              } else if (type === 'ready-confirmed' || (type === 'encodeMp3Error' && data.id === id)) {
                worker.removeEventListener('message', handler);
                resolve(true);
              }
            };
            worker.addEventListener('message', handler);
            worker.postMessage({ type: 'check-ready', data: { id } });
            setTimeout(() => {
              worker.removeEventListener('message', handler);
              resolve(false);
            }, 100);
          });

          if (!isReady) {
            await new Promise(r => setTimeout(r, 100));
            return checkWorkerReady(attempts + 1);
          }
        };

        await checkWorkerReady();

        for (const track of toConvert) {
          updateTask(taskId, { 
            progress: Math.round((completed / total) * 100),
            message: `Converting "${track.title}"...`
          });

          // 1. Fetch FLAC blob
          const res = await fetch(track.url);
          const flacBlob = await res.blob();

          // 2. Decode FLAC
          const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
          const arrayBuffer = await flacBlob.arrayBuffer();
          const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
          
          const sampleRate = audioBuffer.sampleRate;
          const leftChannel = audioBuffer.getChannelData(0);
          const rightChannel = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : new Float32Array(leftChannel.length);

          // 3. Encode to MP3 using persistent worker
          const mp3Buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
            const worker = conversionWorkerRef.current;
            if (!worker) {
              reject(new Error('Conversion worker not initialized'));
              return;
            }

            const id = `convert-${track.id}`;
            
            const handleMessage = (e: MessageEvent) => {
              const { type, data } = e.data;
              if (type === 'encodeMp3Result' && data.id === id) {
                worker.removeEventListener('message', handleMessage);
                resolve(data.buffer);
              } else if (type === 'encodeMp3Error' && data.id === id) {
                worker.removeEventListener('message', handleMessage);
                reject(new Error(data.error));
              }
            };

            worker.addEventListener('message', handleMessage);

            const lBuffer = leftChannel.buffer.slice(0);
            const rBuffer = rightChannel.buffer.slice(0);
            
            worker.postMessage({
              type: 'encodeMp3',
              data: {
                id,
                leftChannel: new Float32Array(lBuffer),
                rightChannel: new Float32Array(rBuffer),
                sampleRate,
                bitrate
              }
            }, [lBuffer, rBuffer]);
          });

          const mp3Blob = new Blob([mp3Buffer], { type: 'audio/mpeg' });
          const mp3File = new File([mp3Blob], `${track.title}.mp3`, { type: 'audio/mpeg' });

          // 4. Calculate hash
          const sha256Hex = await (async (blob: Blob): Promise<string> => {
            const ab = await blob.arrayBuffer();
            const hashBuffer = await crypto.subtle.digest('SHA-256', ab);
            return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
          })(mp3File);

          // 5. Check Blossom and Upload (Dynamic Failover)
          const candidates = nostrClient.getAllBlossomServers();
          let uploadReport: import('./types').UploadReport | undefined;
          let cdnUrl = '';

          const tryUpload = async (server: string) => {
            const cleanUrl = server.replace(/\/+$/, '');
            const fileUrl = `${cleanUrl}/${sha256Hex}`;
            
            try {
              const checkRes = await fetch(fileUrl, { method: 'HEAD' });
              if (checkRes.ok) {
                return { url: fileUrl, server: cleanUrl, sha256: sha256Hex };
              }
            } catch (_) {}

            return await nostrClient.uploadToBlossom(mp3File, sha256Hex, undefined, undefined, server);
          };

          for (const server of candidates) {
            try {
              const result = await tryUpload(server);
              uploadReport = result;
              cdnUrl = result.url;
              break;
            } catch (err) {
              console.warn(`Blossom candidate ${server} failed during conversion:`, err);
            }
          }

          if (!uploadReport) {
            throw new Error('All Blossom servers failed during conversion.');
          }

          // 6. Background Mirroring
          nostrClient.mirrorToAllBlossomServers(cdnUrl, sha256Hex, undefined, mp3File.size);

          // 7. Check Local DB and Publish
          const allLocalTracks = await getAllTracks();
          const existing = allLocalTracks.find(t => t.sha256 === sha256Hex && t.pubkey === userProfile.pubkey);
          
          if (!existing) {
            const trackData: any = {
              ...track,
              url: cdnUrl,
              size: mp3File.size,
              bitrate: `${bitrate}kbps`,
              sha256: sha256Hex,
              format: 'mp3',
              mime: 'audio/mpeg'
            };

            // CRITICAL: Delete identity and cache state so it publishes as a distinct, new event.
            // This prevents it from overwriting the source FLAC version.
            delete trackData.id;
            delete trackData.dTag;
            delete trackData.createdAt;
            delete trackData.seenEventIds;
            delete trackData.seenPubkeys;
            delete trackData.deleted;
            delete trackData.lastPublishReport;
            delete trackData.lastUploadReport;
            
            await nostrClient.publishTrack(trackData, userProfile, uploadReport);
          }

          completed++;
        }
      }

      completeTask(taskId, `Upgraded "${album.name}" to MP3!`);
    } catch (err: any) {
      console.error('FLAC conversion failed:', err);
      failTask(taskId, err?.message || 'Enhancement failed');
    }
  }, [userProfile, connectionSettings, updateTask, completeTask, failTask]);


  const handleEditPlaylistSave = useCallback((updatedPlaylist: Playlist) => {
    setPlaylists(prev => prev.map(p => p.id === updatedPlaylist.id ? updatedPlaylist : p));
    if (selectedPlaylist?.id === updatedPlaylist.id) {
      setSelectedPlaylist(updatedPlaylist);
    }
    setEditingPlaylist(null);
  }, [selectedPlaylist?.id]);

  const handleOnboardingComplete = useCallback((updated: NostrProfile) => {
    setUserProfile(updated);
    nostrClient.setActiveProfile(updated);
    localStorage.setItem(`gruuv_onboarding_done_${updated.pubkey}`, 'true');
    setShowOnboarding(false);
  }, []);

  const handleCloseWelcomeModal = useCallback(() => {
    localStorage.setItem('gruuv_welcome_seen', 'true');
    setShowWelcomeModal(false);
  }, []);

  const handleSelectPlaylistFromSidebar = useCallback((playlist: Playlist) => {
    setSelectedPlaylist(playlist);
    setActiveTab('playlist-detail');
    setNavAlbum(null);
    setNavArtist(null);
    setNavYear(null);
  }, []);

  const handleSelectPlaylist = useCallback((playlist: Playlist) => {
    setSelectedPlaylist(playlist);
    setActiveTab('playlist-detail');
  }, []);

  const handleShowTrackInfo = useCallback((track: Track) => {
    setTrackMetadataModal(track);
  }, []);

  const handleShowAlbumInfo = useCallback((name: string, artist: string, exactTracks?: Track[]) => {
    const album = allAlbums.find(g => g.name === name && g.artist === artist);
    if (album) {
      setAlbumMetadataModal(album);
    } else if (exactTracks && exactTracks.length > 0) {
      // Fallback: create a temporary AlbumGroup if not in allAlbums yet
      const tempGroup: AlbumGroup = {
        id: `temp-${name}-${artist}`,
        name,
        artist,
        tracks: exactTracks,
        bestTracks: exactTracks,
        count: exactTracks.length,
        bestVersion: exactTracks[0],
        versions: [],
        availableFormats: [],
        pubkeys: Array.from(new Set(exactTracks.map(t => t.pubkey))),
        lastUpdated: Math.max(...exactTracks.map(t => t.createdAt)),
        pubkeyLastUpdated: {}
      };
      setAlbumMetadataModal(tempGroup);
    }
  }, [allAlbums]);

  const handleShowLogin = useCallback(() => setShowLoginModal(true), []);
  const handleShowOnboarding = useCallback(() => setShowOnboarding(true), []);
  const handleOpenAlbumLocal = useCallback((album: string, artist: string, year: string | null) => {
    setNavAlbum(album);
    setNavArtist(artist);
    setNavYear(year);
  }, []);

  const handleCreatePlaylist = () => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const defaultName = `Playlist #${playlists.length + 1}`;
    const title = prompt('Enter a title for your curated playlist:', defaultName);
    if (!title) return;

    const desc = prompt('Enter a short description summarizing the mood:', 'Standard Decentralized Playlist Draft');
    const newPlaylist: Playlist = {
      id: `local-plist-${Math.random().toString(36).substr(2, 9)}`,
      title: title,
      description: desc || '',
      trackIds: [],
      creator: userProfile.pubkey,
      creatorName: userProfile.name,
      createdAt: Math.floor(Date.now() / 1000),
      isPublic: false
    };

    nostrClient.publishPlaylist(newPlaylist).then((savedPlaylist) => {
      setPlaylists(prev => [...prev, savedPlaylist]);
      setSelectedPlaylist(savedPlaylist);
      setActiveTab('playlist-detail');
    });
  };

  const handleAddTrackToPlaylist = (trackId: string, playlistId: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;

    const track = tracks.find(t => t.id === trackId);
    const identifier = (track?.pubkey && track?.dTag) ? `36787:${track.pubkey}:${track.dTag}` : (track?.sha256 || trackId);

    if (pl.trackIds.includes(identifier)) {
      alert('Track already exists in this playlist!');
      return;
    }

    const updatedPl = {
      ...pl,
      trackIds: [...pl.trackIds, identifier]
    };

    nostrClient.publishPlaylist(updatedPl, tracks).then((savedPlaylist) => {
      setPlaylists(prev => prev.map(p => p.id === playlistId ? savedPlaylist : p));
      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist(savedPlaylist);
      }
      alert(`Song curation completed for "${pl.title}"!`);
    });
  };

  const handleRemoveTrackFromPlaylist = (trackId: string, playlistId: string) => {
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;

    const track = tracks.find(t => t.id === trackId);
    const identifier = (track?.pubkey && track?.dTag) ? `36787:${track.pubkey}:${track.dTag}` : (track?.sha256 || trackId);

    const updatedPl = {
      ...pl,
      trackIds: pl.trackIds.filter(id => id !== identifier && id !== trackId && id !== track?.sha256)
    };

    nostrClient.publishPlaylist(updatedPl, tracks).then((savedPlaylist) => {
      setPlaylists(prev => prev.map(p => p.id === playlistId ? savedPlaylist : p));
      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist(savedPlaylist);
      }
    });
  };

  const handleDeletePlaylist = useCallback(async (playlistId: string) => {
    // 1. Find the playlist to get its event ID (which is currently stored in dTag for replaceable events)
    // In our implementation, we use the d-tag as the primary identifier.
    // However, Kind 5 (deletion) usually targets the event ID.
    // For replaceable events (34139), we should ideally find the original event ID.
    // Since we don't store the raw event ID separately from the dTag right now, 
    // we'll use the dTag if it's a Nostr event.
    
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;

    try {
      // Save a "tombstone" to the local DB to keep it gone across refreshes
      const tombstone = {
        ...pl,
        deleted: true,
        createdAt: Math.floor(Date.now() / 1000)
      };

      // If it's a Nostr event, perform a network soft-delete
      if (pl.dTag) {
        await nostrClient.deletePlaylist(tombstone);
      }
      
      await savePlaylist(tombstone);
      
      // Update local state
      setPlaylists(prev => {
        const idx = prev.findIndex(p => p.id === playlistId);
        if (idx === -1) return prev;
        const copy = [...prev];
        copy[idx] = tombstone;
        return copy;
      });

      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist(null);
        setActiveTab('library');
      }
    } catch (err) {
      console.error('Failed to delete playlist:', err);
      alert('Failed to delete playlist from the network.');
    }
  }, [playlists, selectedPlaylist?.id]);

  const handlePlayPlaylist = useCallback((playlist: Playlist) => {
    const playlistTracks = playlist.trackIds
      .map(id => {
        if (id.startsWith('36787:')) {
          const parts = id.split(':');
          return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
        }
        const found = tracks.find(t => t.sha256 === id && !t.deleted);
        if (found) return found;
        return tracks.find(t => t.id === id && !t.deleted);
      })
      .filter((t): t is Track => !!t);

    if (playlistTracks.length === 0) return;

    setQueue(playlistTracks);
    setCurrentIndex(0);
    setCurrentTrack(playlistTracks[0]);

    // Play first track directly using the local array since React state updates asynchronously
    const playFirst = async () => {
      await loadTrackSource(playlistTracks[0]);
      if (audioRef.current) {
        try {
          await audioRef.current.play();
          setIsPlaying(true);
        } catch (_) {}
      }
    };
    playFirst();
  }, [tracks, loadTrackSource]);

  const handlePlayAlbum = useCallback((albumTracks: Track[]) => {
    if (albumTracks.length === 0) return;

    setQueue(albumTracks);
    setCurrentIndex(0);
    setCurrentTrack(albumTracks[0]);

    const playFirst = async () => {
      await loadTrackSource(albumTracks[0]);
      if (audioRef.current) {
        try {
          await audioRef.current.play();
          setIsPlaying(true);
        } catch (_) {}
      }
    };
    playFirst();
  }, [loadTrackSource]);

  // Broadcast creations and list hooks
  const handleUploadSuccess = useCallback((newTrack: Track) => {
    setTracks(prev => {
      return upsertTrack(newTrack, prev, userProfile?.pubkey);
    });
    saveTrack(newTrack, userProfile?.pubkey).catch(err => console.error('Failed to cache uploaded track:', err));
  }, [userProfile?.pubkey]);

  const handleToggleFollow = useCallback(async (pubkey: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    try {
      const newList = await nostrClient.toggleFollowUser(pubkey);
      setCommunityPubkeys(newList);
      nostrClient.fetchUserMetadata([pubkey]);
    } catch (err: any) {
      console.error('Failed to toggle follow user:', err);
    }
  }, [userProfile]);

  const handleUploadDone = useCallback(() => setActiveTab('explore'), []);

  const handleLikeTrack = useCallback(async (trackId: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const likedCounts = await nostrClient.likeTrack(trackId, userProfile);
    setTracks(prev => {
      const updated = prev.map(t => t.id === trackId ? { ...t, likesCount: likedCounts } : t);
      const track = updated.find(t => t.id === trackId);
      if (track) saveTrack(track, userProfile.pubkey).catch(err => console.error('Failed to cache liked track:', err));
      return updated;
    });
  }, [userProfile]);

  const handleZapArtist = useCallback(async (trackId: string, amount: number, comment: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    await nostrClient.zapArtist(trackId, amount, comment, userProfile);
    // Refresh track stats
    setTracks(prev => {
      const updated = prev.map(t => {
        if (t.id === trackId) {
          return { ...t, zapsCount: t.zapsCount + amount };
        }
        return t;
      });
      const track = updated.find(t => t.id === trackId);
      if (track) saveTrack(track, userProfile.pubkey).catch(err => console.error('Failed to cache zapped track:', err));
      return updated;
    });
    alert(`Success! Broadcasted Zap Event of ${amount} Sats to creator.`);
  }, [userProfile]);

  const handlePostReview = useCallback((trackId: string, content: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    nostrClient.addComment(trackId, content, userProfile).then(() => {
      setTracks(prev => {
        const updated = prev.map(t => {
          if (t.id === trackId) {
            return { ...t, commentsCount: t.commentsCount + 1 };
          }
          return t;
        });
        const track = updated.find(t => t.id === trackId);
        if (track) saveTrack(track, userProfile.pubkey).catch(err => console.error('Failed to cache commented track:', err));
        return updated;
      });
    });
  }, [userProfile]);

  const handleSelectTrackByIndex = useCallback((index: number) => {
    if (index >= 0 && index < queue.length) {
      setCurrentIndex(index);
      setCurrentTrack(queue[index]);
      loadAndPlayIndex(index);
    }
  }, [queue, loadAndPlayIndex]);

  const handlePinTrack = useCallback((track: Track) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const trackId = track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id;
    const isPinned = current.pinnedTracks.includes(trackId);
    
    const newProfile = {
      ...current,
      pinnedTracks: isPinned ? current.pinnedTracks.filter(id => id !== trackId) : [...current.pinnedTracks, trackId]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile]);

  const handlePinAlbum = useCallback((title: string, artist: string) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const isPinned = current.pinnedAlbums.some(a => a.title === title && a.artist === artist);
    
    const newProfile = {
      ...current,
      pinnedAlbums: isPinned 
        ? current.pinnedAlbums.filter(a => !(a.title === title && a.artist === artist))
        : [...current.pinnedAlbums, { title, artist }]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile]);

  const handlePinArtist = useCallback((artist: string) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const isPinned = current.pinnedArtists.includes(artist);
    
    const newProfile = {
      ...current,
      pinnedArtists: isPinned 
        ? current.pinnedArtists.filter(a => a !== artist)
        : [...current.pinnedArtists, artist]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile]);

  const handlePinPlaylist = useCallback((dTag: string) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const isPinned = current.pinnedPlaylists.includes(dTag);
    
    const newProfile = {
      ...current,
      pinnedPlaylists: isPinned 
        ? current.pinnedPlaylists.filter(id => id !== dTag)
        : [...current.pinnedPlaylists, dTag]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile]);

  const handleCloneTrack = useCallback(async (track: Track) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const taskId = `import-track-${track.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing "${track.title}"`,
      progress: 10,
      status: 'working'
    }]);

    try {
      const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
      setTracks(prev => {
        return upsertTrack(clonedTrack, prev, userProfile.pubkey);
      });
      saveTrack(clonedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache cloned track:', err));
      completeTask(taskId, `Imported "${track.title}"`);
    } catch (err) {
      console.error("Failed to clone track", err);
      failTask(taskId, `Failed to import "${track.title}"`);
    }
  }, [userProfile, completeTask, failTask]);

  const handleCloneAlbum = useCallback(async (albumTracks: Track[], albumName: string, albumArtist: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }

    // Only clone tracks that we don't already own (check by pubkey)
    const tracksToClone = albumTracks.filter(t => t.pubkey !== userProfile.pubkey);
    
    if (tracksToClone.length === 0) {
      return;
    }

    const taskId = `import-album-${albumName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing Album: ${albumName}`,
      progress: 0,
      status: 'working'
    }]);

    let successCount = 0;
    let failCount = 0;

    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          
          setTracks(prev => {
            const updated = upsertTrack(clonedTrack, prev, userProfile.pubkey);
            // Cache to local DB
            saveTrack(clonedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache cloned album track:', err));
            return updated;
          });
          
          successCount++;
          const progress = ((i + 1) / tracksToClone.length) * 100;
          updateTask(taskId, { progress });

          // Small delay between clones to avoid overwhelming the extension/relays
          await nostrClient.sleep(350);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }

      if (failCount === 0) {
        completeTask(taskId, `Imported Album "${albumName}" (${successCount} tracks)`);
      } else {
        completeTask(taskId, `Partial Import: ${successCount} tracks of "${albumName}" added.`);
      }
    } catch (err) {
      console.error("Failed to clone album", err);
      failTask(taskId, `Failed to import album "${albumName}"`);
    }
  }, [userProfile, updateTask, completeTask, failTask]);

  const handleCloneArtist = useCallback(async (artistTracks: Track[], artistName: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }

    // Only clone tracks that we don't already own (check by pubkey)
    const tracksToClone = artistTracks.filter(t => t.pubkey !== userProfile.pubkey);
    
    if (tracksToClone.length === 0) {
      return;
    }

    const taskId = `import-artist-${artistName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing Artist: ${artistName}`,
      progress: 0,
      status: 'working'
    }]);

    let successCount = 0;
    let failCount = 0;

    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          setTracks(prev => {
            const updated = upsertTrack(clonedTrack, prev, userProfile.pubkey);
            // Cache to local DB
            saveTrack(clonedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache cloned artist track:', err));
            return updated;
          });
          
          successCount++;
          const progress = ((i + 1) / tracksToClone.length) * 100;
          updateTask(taskId, { progress });

          await nostrClient.sleep(350);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }

      if (failCount === 0) {
        completeTask(taskId, `Imported all tracks by "${artistName}" (${successCount})`);
      } else {
        completeTask(taskId, `Partial Import: ${successCount} tracks by "${artistName}" added.`);
      }
    } catch (err) {
      console.error("Failed to clone artist", err);
      failTask(taskId, `Failed to import artist "${artistName}"`);
    }
  }, [userProfile, updateTask, completeTask, failTask]);

  const handleClonePlaylist = useCallback(async (playlist: Playlist) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const taskId = `import-playlist-${playlist.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing Playlist: ${playlist.title}`,
      progress: 10,
      status: 'working'
    }]);

    try {
      const clonedPlaylist = await nostrClient.clonePlaylistToLibrary(playlist, tracks, userProfile);
      setPlaylists(prev => [...prev, clonedPlaylist]);
      savePlaylist(clonedPlaylist).catch(err => console.error('Failed to cache cloned playlist:', err));
      completeTask(taskId, `Imported Playlist "${playlist.title}"`);
    } catch (err) {
      console.error("Failed to clone playlist", err);
      failTask(taskId, `Failed to import playlist "${playlist.title}"`);
    }
  }, [userProfile, tracks, completeTask, failTask]);

  const handleRemoveFromLibrary = useCallback(async (track: Track) => {
    if (!userProfile) return;
    try {
      const deletedTrack = await nostrClient.softDeleteTrack(track, userProfile);
      setTracks(prev => {
        return upsertTrack(deletedTrack, prev, userProfile.pubkey);
      });
      saveTrack(deletedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache deleted track tombstone:', err));
    } catch (err) {
      console.error('Failed to remove track from library:', err);
      alert('Failed to remove track from library.');
    }
  }, [userProfile]);

  const handleResetLibrary = useCallback(() => {
    setViewingPubkey(null);
    setActiveTab('library');
    setNavAlbum(null);
    setNavArtist(null);
    setNavYear(null);
  }, []);

  const handleSaveConnectionSettings = useCallback((s: ConnectionSettings) => {
    nostrClient.saveSettings(s);
    setConnectionSettings(s);
  }, []);

  const handleNavigateToAlbum = useCallback((album: string, artist: string, year?: string | null) => {
    setNavAlbum(album);
    setNavArtist(artist);
    setNavYear(year || null);
  }, []);

  const handleNavigateToArtist = useCallback((artist: string) => {
    setNavAlbum(null);
    setNavArtist(artist);
    setNavYear(null);
  }, []);

  const handleLightScan = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    await nostrClient.lightScan();
    setIsScanning(false);
  }, [isScanning]);

  const handleViewUserLibrary = useCallback(async (pubkey: string) => {
    setViewingPubkey(pubkey);
    setActiveTab('library');

    // Query their outbox relays for music
    const profile = profiles[pubkey];
    if (profile && profile.outboxRelays && profile.outboxRelays.length > 0) {
      nostrClient.fetchUserMusic(pubkey, profile.outboxRelays);
    } else {
      nostrClient.fetchUserMusic(pubkey);
    }
  }, [profiles]);

  const activeUsersPubkeys = useMemo(() => {
    const pubkeys = new Set<string>();
    // Include current user in the community list so they can see their own status
    if (userProfile?.pubkey) pubkeys.add(userProfile.pubkey);
    // CRITICAL: Include the user currently being viewed to ensure their metadata is prioritized
    if (viewingPubkey) pubkeys.add(viewingPubkey);

    tracks.forEach(t => {
      if (!t.deleted && t.pubkey && t.pubkey !== 'local-user-pubkey') pubkeys.add(t.pubkey);
    });
    playlists.forEach(p => {
      if (p.creator && p.creator !== 'Local User' && p.creator !== 'local-user-pubkey') pubkeys.add(p.creator);
    });

    // Include all users discovered via global community lists (the follower graph)
    Object.keys(globalFollows).forEach(pk => {
      if (pk && pk !== 'local-user-pubkey') pubkeys.add(pk);
    });
    Object.values(globalFollows).forEach(followedList => {
      (followedList as string[]).forEach(pk => {
        if (pk && pk !== 'local-user-pubkey') pubkeys.add(pk);
      });
    });

    return Array.from(pubkeys);
  }, [tracks, playlists, userProfile?.pubkey, globalFollows]);

  // Fetch metadata for missing profiles only, checking requestedProfilesRef to avoid redundant requests
  useEffect(() => {
    const missing = activeUsersPubkeys.filter(pk => !profiles[pk] && !requestedProfilesRef.current.has(pk));
    if (missing.length > 0) {
      missing.forEach(pk => requestedProfilesRef.current.add(pk));
      nostrClient.fetchUserMetadata(missing);
    }
  }, [activeUsersPubkeys, profiles]);

  // Periodic reset of requestedProfilesRef to allow retrying missing profiles
  useEffect(() => {
    const interval = setInterval(() => {
      // Only clear if there are still missing profiles to avoid unnecessary network noise
      const hasMissing = activeUsersPubkeys.some(pk => !profiles[pk]);
      if (hasMissing) {
        console.log('Resetting requested profiles cache to allow retry of missing metadata.');
        requestedProfilesRef.current.clear();
      }
    }, 5 * 60 * 1000); // 5 minutes
    return () => clearInterval(interval);
  }, [activeUsersPubkeys, profiles]);

  // Refresh statuses for active users: throttled to at most once every 30 seconds to prevent relay flooding
  const lastStatusFetchRef = useRef<number>(0);
  useEffect(() => {
    if (activeUsersPubkeys.length === 0) return;
    const now = Date.now();
    if (now - lastStatusFetchRef.current > 30000) {
      lastStatusFetchRef.current = now;
      nostrClient.fetchUserStatuses(activeUsersPubkeys);
    }
  }, [activeUsersPubkeys]);

  const handleRemoveFromQueue = useCallback((index: number) => {
    const updated = [...queue];
    updated.splice(index, 1);
    setQueue(updated);

    if (index === currentIndex) {
      if (updated.length === 0) {
        setCurrentIndex(-1);
        setCurrentTrack(null);
        if (audioRef.current) audioRef.current.pause();
      } else {
        const nextIdx = index >= updated.length ? updated.length - 1 : index;
        setCurrentIndex(nextIdx);
        setCurrentTrack(updated[nextIdx]);
        loadAndPlayIndex(nextIdx);
      }
    } else if (index < currentIndex) {
      setCurrentIndex(currentIndex - 1);
    }
  }, [queue, currentIndex, loadAndPlayIndex]);

  const handleReorderQueue = useCallback((newQueue: Track[]) => {
    // If current track is in the new queue, update its index
    if (currentTrack) {
      const newIndex = newQueue.findIndex(t => t.id === currentTrack.id);
      if (newIndex !== -1) {
        setCurrentIndex(newIndex);
      }
    }
    setQueue(newQueue);
  }, [currentTrack]);

  const handleBroadcastTrack = async (track: Track) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const taskId = `broadcast-track-${track.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'broadcast',
      label: `Broadcasting: ${track.title}`,
      progress: 20,
      status: 'working'
    }]);

    try {
      const report = await nostrClient.broadcastExistingTrack(track, userProfile);
      if (report) {
        const successCount = report.results.filter(r => r.status === 'ok').length;
        // Update local state to include the new report
        setTracks(prev => prev.map(t => t.id === track.id ? { ...t, lastPublishReport: report } : t));
        completeTask(taskId, `Broadcast complete! (${successCount} relays)`);
      } else {
        failTask(taskId, `Relays rejected broadcast for "${track.title}"`);
      }
    } catch (err) {
      console.error('Failed to broadcast track:', err);
      failTask(taskId, `Failed to broadcast track to network.`);
    }
  };

  const handleBroadcastAlbum = async (albumName: string, albumArtist: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const albumTracks = tracks.filter(t => !t.deleted && t.album === albumName && t.artist === albumArtist && t.pubkey === userProfile.pubkey);
    if (albumTracks.length === 0) return;

    const taskId = `broadcast-album-${albumName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'broadcast',
      label: `Broadcasting Album: ${albumName}`,
      progress: 0,
      status: 'working'
    }]);

    let successCount = 0;
    try {
      for (let i = 0; i < albumTracks.length; i++) {
        const track = albumTracks[i];
        try {
          const report = await nostrClient.broadcastExistingTrack(track, userProfile);
          if (report && report.results.some(r => r.status === 'ok')) {
            successCount++;
          }
          
          const progress = ((i + 1) / albumTracks.length) * 100;
          updateTask(taskId, { progress });

          // Small delay to prevent extension rate limiting
          await nostrClient.sleep(300);
        } catch (e) {
          console.warn(`Failed to broadcast track ${track.title}`, e);
        }
      }
      completeTask(taskId, `Broadcast finished. Propagated ${successCount} of ${albumTracks.length} tracks.`);
    } catch (err) {
      console.error("Failed to broadcast album", err);
      failTask(taskId, `Failed to broadcast album "${albumName}"`);
    }
  };

  return (
    <div className="flex flex-col h-[100dvh] bg-[#0F0F13] text-zinc-100 overflow-hidden font-sans antialiased">
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar Layout */}
        <div className="hidden lg:block h-full shrink-0">
          <Sidebar
            activeTab={activeTab}
            setActiveTab={handleSetActiveTab}
            onResetLibrary={handleResetLibrary}
            playlists={filteredPlaylists}
            onSelectPlaylist={handleSelectPlaylistFromSidebar}
            onCreatePlaylist={handleCreatePlaylist}
            relays={connectionSettings.relays}
            activePlaylistId={selectedPlaylist?.id || null}
            userPubkey={userProfile?.pubkey}
            activeTasks={activeTasks}
            statusHistory={statusHistory}
            profiles={profiles}
            tracks={tracks}
          />
        </div>

        {/* Core Content Layout Area */}
        <div className="flex-1 flex min-w-0 bg-[#0F0F13] overflow-hidden">
          
          <div className="flex-1 flex flex-col min-w-0">
            {/* Top Header Controls */}
            <header className="h-16 border-b border-white/5 px-4 sm:px-8 bg-[#16161E] flex items-center justify-between shrink-0">
              {/* Header statistics relative to current view/tab */}
              <div className="flex items-center gap-2 sm:gap-3 text-[10px] sm:text-xs text-zinc-400 font-mono select-none">
                <span className="text-[9px] sm:text-[10px] font-black text-orange-500 tracking-wider uppercase bg-orange-500/10 px-2 py-0.5 rounded border border-orange-500/15 shrink-0">
                  {stats.label}
                </span>
                <div className="hidden sm:flex items-center gap-1.5 font-bold truncate">
                  <span>{stats.numTracks} {stats.numTracks === 1 ? 'track' : 'tracks'}</span>
                  <span className="text-zinc-700">•</span>
                  <span>{stats.durationStr}</span>
                  <span className="text-zinc-700">•</span>
                  <span>{stats.uniqueArtists} {stats.uniqueArtists === 1 ? 'artist' : 'artists'}</span>
                  <span className="text-zinc-700">•</span>
                  <span className="text-zinc-300 font-black">{stats.sizeStr}</span>
                </div>
                <div className="flex sm:hidden items-center gap-1 font-bold text-[9px] truncate">
                  <span>{stats.numTracks}t</span>
                  <span className="text-zinc-700">•</span>
                  <span>{stats.durationStr}</span>
                  <span className="text-zinc-700">•</span>
                  <span className="text-zinc-300 font-black shrink-0">{stats.sizeStr}</span>
                </div>

                {/* Light Scan Refresh Button */}
                <button
                  onClick={handleLightScan}
                  disabled={isScanning}
                  className={`ml-1 p-1.5 rounded-lg text-zinc-500 hover:text-orange-500 hover:bg-orange-500/10 transition-all cursor-pointer border-none ${isScanning ? 'animate-spin text-orange-500' : ''}`}
                  title="Light Scan: Refresh music from default relays"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-3">
                {userProfile && userProfile.isGuest && (
                  <button
                    onClick={() => setShowOnboarding(true)}
                    className="hidden md:flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-orange-500 to-rose-600 hover:from-orange-600 hover:to-rose-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"
                  >
                    <Sparkle className="w-3.5 h-3.5 fill-current" />
                    Complete Profile
                  </button>
                )}

                {userProfile ? (
                  <button
                    onClick={() => setShowLoginModal(true)}
                    className="flex items-center gap-2.5 pl-1 pr-4 py-1 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-orange-500/40 rounded-full transition-all cursor-pointer group"
                    title="Account Settings"
                  >
                    <img
                      src={userProfile.picture || 'https://api.dicebear.com/7.x/bottts/svg?seed=identity'}
                      alt={userProfile.name}
                      className="w-7 h-7 rounded-full bg-[#20202A] border border-white/15 group-hover:border-orange-500/60 transition-all shrink-0"
                      referrerPolicy="no-referrer"
                    />
                    <div className="text-left hidden sm:block">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-white leading-none">{userProfile.name}</p>
                        {userProfile.isGuest && (
                          <span className="text-[8px] font-black text-orange-400 bg-orange-400/10 px-1.5 py-0.5 rounded border border-orange-400/20 uppercase tracking-tighter">Guest</span>
                        )}
                      </div>
                      <p className="text-[10px] text-zinc-500 mt-0.5 font-mono">{userProfile.pubkey.slice(0, 8)}...</p>
                    </div>
                  </button>
                ) : (
                  <button
                    onClick={() => setShowLoginModal(true)}
                    className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"
                  >
                    <Key className="w-3.5 h-3.5" />
                    LOG IN
                  </button>
                )}
              </div>
            </header>

            {/* Main central panel */}
            <main className="flex-1 overflow-y-auto px-4 sm:px-8 pt-4 pb-[calc(10rem+env(safe-area-inset-bottom))] sm:pt-6 sm:pb-32 lg:pb-32">
            <div className="max-w-7xl mx-auto">
              
              <div style={{ display: activeTab === 'explore' ? 'block' : 'none' }}>
                <Explore
                  isActive={activeTab === 'explore'}
                  tracks={tracks}
                  albums={allAlbums}
                  playlists={filteredPlaylists}
                  profiles={profiles}
                  onSelectPlaylist={handleSelectPlaylist}
                  onOpenAlbum={handleNavigateToAlbum}
                  onOpenArtist={handleNavigateToArtist}
                  onAddToQueue={handleAddToQueue}
                  statusHistory={statusHistory}
                  userStatuses={userStatuses}
                  onPlayAlbum={handlePlayAlbum}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onTrackSelect={playTrack}
                  onPlayNext={handlePlayNext}
                  onLike={handleLikeTrack}
                  onZapClick={playTrack}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={handleCloneTrack}
                  onCloneAlbum={handleCloneAlbum}
                  onCloneArtist={handleCloneArtist}
                  onEditAlbum={handleShowAlbumInfo}
                  onBroadcastTrack={handleBroadcastTrack}
                  onBroadcastAlbum={handleBroadcastAlbum}
                  userPubkey={userProfile?.pubkey}
                  audioSettings={connectionSettings.audioSettings}
                  onPinTrack={handlePinTrack}
                  onPinAlbum={handlePinAlbum}
                  onPinArtist={handlePinArtist}
                  onPinPlaylist={handlePinPlaylist}
                  onViewMetadata={handleShowTrackInfo}
                  musicalProfile={musicalProfile}
                  libraryPresence={libraryPresence}
                  communityPresence={communityPresence}
                />
              </div>

              <div style={{ display: activeTab === 'search' ? 'block' : 'none' }}>
                <Search
                  isActive={activeTab === 'search'}
                  tracks={tracks}
                  albums={allAlbums}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onTrackSelect={playTrack}
                  onPlayNext={handlePlayNext}
                  onAddToQueue={handleAddToQueue}
                  onLike={handleLikeTrack}
                  onZapClick={playTrack}
                  onSelectPlaylist={handleSelectPlaylist}
                  playlists={filteredPlaylists}
                  profiles={profiles}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={handleCloneTrack}
                  onCloneAlbum={handleCloneAlbum}
                  onCloneArtist={handleCloneArtist}
                  onEditAlbum={handleShowAlbumInfo}
                  onBroadcastTrack={handleBroadcastTrack}
                  onBroadcastAlbum={handleBroadcastAlbum}
                  onOpenAlbum={handleNavigateToAlbum}
                  onOpenArtist={handleNavigateToArtist}
                  onPlayAlbum={handlePlayAlbum}
                  userPubkey={userProfile?.pubkey}
                  audioSettings={connectionSettings.audioSettings}
                  onPinTrack={handlePinTrack}
                  onPinAlbum={handlePinAlbum}
                  onPinArtist={handlePinArtist}
                  onPinPlaylist={handlePinPlaylist}
                  onViewMetadata={handleShowTrackInfo}
                  musicalProfile={musicalProfile}
                  libraryPresence={libraryPresence}
                  communityPresence={communityPresence}
                />
              </div>

              <div style={{ display: activeTab === 'discover' ? 'block' : 'none' }}>
                <SocialFeed
                  isActive={activeTab === 'discover'}
                  tracks={tracks}
                  topTracks={topTracks}
                  userStatuses={userStatuses}
                  statusHistory={statusHistory}
                  currentTrack={currentTrack}
                  onTrackSelect={playTrack}
                  profiles={profiles}
                  onViewUserLibrary={handleViewUserLibrary}
                  onOpenAlbum={handleNavigateToAlbum}
                  onOpenArtist={handleNavigateToArtist}
                  onPlayAlbum={handlePlayAlbum}
                  onAddToQueue={handleAddToQueue}
                  onCloneAlbum={handleCloneAlbum}
                  onCloneArtist={handleCloneArtist}
                  onEditAlbum={handleShowAlbumInfo}
                  onBroadcastAlbum={handleBroadcastAlbum}
                  onConvertFlacAlbum={handleConvertFlacAlbum}
                  onPinAlbum={handlePinAlbum}
                  onPinPlaylist={handlePinPlaylist}
                  onViewMetadata={handleShowTrackInfo}
                  musicalProfile={musicalProfile}
                  activeUsersPubkeys={activeUsersPubkeys}
                  followersCount={followersCount}
                  onToggleFollow={handleToggleFollow}
                  communityPubkeys={communityPubkeys}
                  userPubkey={userProfile?.pubkey}
                  libraryPresence={libraryPresence}
                  communityPresence={communityPresence}
                />
              </div>

              <div style={{ display: activeTab === 'library' ? 'block' : 'none' }}>
                <LibraryView
                  isActive={activeTab === 'library'}
                  tracks={tracks}
                  albums={allAlbums}
                  userProfile={viewingPubkey ? profiles[viewingPubkey] : userProfile}
                  activeUserPubkey={viewingPubkey || userProfile?.pubkey}
                  userPubkey={userProfile?.pubkey}
                  communityPubkeys={communityPubkeys}
                  onToggleFollow={handleToggleFollow}
                  onViewUserLibrary={handleViewUserLibrary}
                  libraryMode={libraryMode}
                  onLibraryModeChange={setLibraryMode}
                  musicalProfile={viewingPubkey ? (musicalProfiles[viewingPubkey] || null) : musicalProfile}
                  localMusicalProfile={musicalProfile}
                  onPinTrack={handlePinTrack}
                  onPinAlbum={handlePinAlbum}
                  onPinArtist={handlePinArtist}
                  onPinPlaylist={handlePinPlaylist}
                  isOtherUser={!!viewingPubkey}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onTrackSelect={playTrack}
                  onPlayAlbum={handlePlayAlbum}
                  onPlayNext={handlePlayNext}
                  onAddToQueue={handleAddToQueue}
                  onLike={handleLikeTrack}
                  onZapClick={playTrack}
                  onEditTrack={handleShowTrackInfo}
                  onEditAlbum={handleShowAlbumInfo}
                  onBroadcastTrack={handleBroadcastTrack}
                  onBroadcastAlbum={handleBroadcastAlbum}
                  onSelectPlaylist={handleSelectPlaylist}
                  onPlayPlaylist={handlePlayPlaylist}
                  onShowLogin={handleShowLogin}
                  onDeletePlaylist={handleDeletePlaylist}
                  playlists={filteredPlaylists}
                  profiles={profiles}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={handleCloneTrack}
                  onCloneAlbum={handleCloneAlbum}
                  onCloneArtist={handleCloneArtist}
                  onRemoveFromLibrary={handleRemoveFromLibrary}
                  onOpenAlbum={handleOpenAlbumLocal}
                  onViewMetadata={handleShowTrackInfo}
                  initialAlbum={navAlbum}
                  initialArtist={navArtist}
                  initialYear={navYear}
                  libraryPresence={libraryPresence}
                  communityPresence={communityPresence}
                />
              </div>

              <div style={{ display: activeTab === 'playlist-detail' ? 'block' : 'none' }}>
                {selectedPlaylist && (
                  <PlaylistDetails
                    playlist={selectedPlaylist}
                    tracks={tracks}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    onTrackSelect={playTrack}
                    onPlayNext={handlePlayNext}
                    onAddToQueue={handleAddToQueue}
                    onLike={handleLikeTrack}
                    onZapClick={playTrack}
                    onPlayPlaylist={handlePlayPlaylist}
                    onBackToLibrary={() => setActiveTab('library')}
                    onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                    onEditPlaylist={(p) => setEditingPlaylist(p)}
                    userPubkey={userProfile?.pubkey}
                    playlists={filteredPlaylists}
                    onAddTrackToPlaylist={handleAddTrackToPlaylist}
                    onCloneTrack={handleCloneTrack}
                    onCloneAlbum={handleCloneAlbum}
                    onCloneArtist={handleCloneArtist}
                    onClonePlaylist={handleClonePlaylist}
                    onRemoveFromLibrary={handleRemoveFromLibrary}
                    onOpenAlbum={(album, artist, year) => {
                      setNavAlbum(album);
                      setNavArtist(artist);
                      setNavYear(year || null);
                      setActiveTab('library');
                    }}
                    onOpenArtist={(artist) => {
                      setNavAlbum(null);
                      setNavArtist(artist);
                      setNavYear(null);
                      setActiveTab('library');
                    }}
                    onPlayAlbum={handlePlayAlbum}
                    audioSettings={connectionSettings.audioSettings}
                    onPinTrack={handlePinTrack}
                    onPinPlaylist={handlePinPlaylist}
                    onViewMetadata={handleShowTrackInfo}
                    onEditAlbum={handleShowAlbumInfo}
                    musicalProfile={musicalProfile}
                    libraryPresence={libraryPresence}
                    />

                )}
              </div>

              <div style={{ display: activeTab === 'upload' ? 'block' : 'none' }}>
                <UploadTrack
                  userProfile={userProfile}
                  onUploadSuccess={handleUploadSuccess}
                  onDone={handleUploadDone}
                  onShowLogin={handleShowLogin}
                  onUploadStatusChange={setIsUploading}
                  onTaskStart={(label) => startTask(label, 'upload')}
                  onTaskUpdate={(id, p, msg) => updateTask(id, { progress: p, message: msg })}
                  onTaskComplete={completeTask}
                  onTaskFail={failTask}
                  queue={uploadQueue}
                  setQueue={setUploadQueue}
                  globalStatus={uploadGlobalStatus}
                  setGlobalStatus={setUploadGlobalStatus}
                  selectedIndex={uploadSelectedIndex}
                  setSelectedIndex={setUploadSelectedIndex}
                  tracks={tracks}
                  onCloneTrack={handleCloneTrack}
                  onPlayTrack={playTrack}
                />
              </div>

              <div style={{ display: activeTab === 'settings' ? 'block' : 'none' }}>
                <Settings
                  connectionSettings={connectionSettings}
                  onSaveConnectionSettings={handleSaveConnectionSettings}
                  onResetLibrary={handleResetLibrary}
                  tracks={tracks}
                  profiles={profiles}
                />
              </div>
            </div>
          </main>
        </div>

        {/* Right Sidebar - Discovery & Community */}
        <div className="hidden xl:block h-full shrink-0">
          <RightSidebar
            tracks={tracks}
            profiles={profiles}
            userStatuses={userStatuses}
            onViewUserLibrary={handleViewUserLibrary}
            activeUsersPubkeys={activeUsersPubkeys}
            followersCount={followersCount}
          />
        </div>
      </div>
    </div>

      {/* Bottom Player controls bar */}
      <Player
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        audioRef={audioRef}
        volume={volume}
        isMuted={isMuted}
        repeatMode={repeatMode}
        shuffleMode={shuffleMode}
        onTogglePlay={togglePlayPause}
        onPrevious={skipPrevious}
        onNext={skipNext}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        onToggleRepeat={handleToggleRepeat}
        onToggleShuffle={handleToggleShuffle}
        onToggleVisualizer={() => setShowVisualizer(true)}
        onShowQueue={handleToggleQueue}
        onLike={handleLikeTrack}
        playlists={filteredPlaylists}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onZapClick={playTrack}
        onViewMetadata={handleShowTrackInfo}
        tracks={tracks}
        queueLength={queue.length}
        userPubkey={userProfile?.pubkey}
        />


      {/* Visualizer Overlay */}
      {showVisualizer && (
        <Visualizer
          analyzerNode={analyzerNodeRef.current}
          audioContext={audioContextRef.current}
          currentTrack={currentTrack}
          onClose={() => setShowVisualizer(false)}
          isPlaying={isPlaying}
        />
      )}

      {/* Mobile Bottom Navigation Bar */}
      <div className="lg:hidden min-h-16 pb-[env(safe-area-inset-bottom)] border-t border-white/5 bg-[#16161E] flex items-center justify-around px-2 relative z-50 shrink-0">
        <button
          onClick={() => {
            setActiveTab('explore');
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
            setViewingPubkey(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === 'explore' ? 'text-orange-400 font-extrabold scale-105' : 'text-zinc-400 hover:text-white'
          }`}
          id="mobile-nav-explore"
        >
          <Compass className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">Explore</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('search');
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
            setViewingPubkey(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === 'search' ? 'text-orange-400 font-extrabold scale-105' : 'text-zinc-400 hover:text-white'
          }`}
          id="mobile-nav-search"
        >
          <SearchIcon className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">Search</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('discover');
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
            setViewingPubkey(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === 'discover' ? 'text-orange-400 font-extrabold scale-105' : 'text-zinc-400 hover:text-white'
          }`}
          id="mobile-nav-feed"
        >
          <Radio className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">Feed</span>
        </button>

        <button
          onClick={() => {
            setViewingPubkey(null);
            setActiveTab('library');
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === 'library' || activeTab === 'playlist-detail' ? 'text-orange-400 font-extrabold scale-105' : 'text-zinc-400 hover:text-white'
          }`}
          id="mobile-nav-library"
        >
          <Library className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">Library</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('upload');
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
            setViewingPubkey(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === 'upload' ? 'text-orange-400 font-extrabold scale-105' : 'text-zinc-400 hover:text-white'
          }`}
          id="mobile-nav-upload"
        >
          <UploadCloud className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">Upload</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('settings');
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
            setViewingPubkey(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === 'settings' ? 'text-orange-400 font-extrabold scale-105' : 'text-zinc-400 hover:text-white'
          }`}
          id="mobile-nav-settings"
        >
          <Sliders className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">Config</span>
        </button>
      </div>

      {/* Slide Up Queue Panel Drawer */}
      {showQueueDrawer && (
        <QueueDrawer
          queue={queue}
          currentIndex={currentIndex}
          onTrackSelectByIndex={handleSelectTrackByIndex}
          onRemoveFromQueue={handleRemoveFromQueue}
          onReorderQueue={handleReorderQueue}
          onClearQueue={() => {
            setQueue([]);
            setCurrentIndex(-1);
            setCurrentTrack(null);
            if (audioRef.current) audioRef.current.pause();
          }}
          onSaveQueueAsPlaylist={handleSaveQueueAsPlaylist}
          onClose={() => setShowQueueDrawer(false)}
          onViewMetadata={handleShowTrackInfo}
          isPlaying={isPlaying}
        />
      )}

      {/* Identity Modal */}
      {showLoginModal && (
        <IdentityModal
          userProfile={userProfile}
          setUserProfile={(profile) => {
            setUserProfile(profile);
            if (profile) {
              setProfiles(prev => ({
                ...prev,
                [profile.pubkey]: profile
              }));
            }
          }}
          connectionSettings={connectionSettings}
          onSaveConnectionSettings={handleSaveConnectionSettings}
          onShowOnboarding={() => setShowOnboarding(true)}
          onClose={() => {
            setShowLoginModal(false);
          }}
        />
      )}

      {/* Track Information Hub */}
      {trackMetadataModal && (
        <TrackMetadataModal
          track={trackMetadataModal}
          isEditable={trackMetadataModal.pubkey === userProfile?.pubkey}
          userProfile={userProfile}
          allTracks={tracks}
          profiles={profiles}
          onSave={(updated) => {
            setTracks(prev => upsertTrack(updated, prev, userProfile?.pubkey));
            setTrackMetadataModal(null);
          }}
          onClose={() => setTrackMetadataModal(null)}
        />
      )}

      {/* Album Information Hub */}
      {albumMetadataModal && (
        <AlbumMetadataModal
          album={albumMetadataModal}
          isEditable={albumMetadataModal.tracks.some(t => t.pubkey === userProfile?.pubkey)}
          userProfile={userProfile}
          allAlbums={allAlbums}
          profiles={profiles}
          onSave={(updatedTracks) => {
            setTracks(prev => mergeTrackBatches(updatedTracks, prev, userProfile?.pubkey));
            setAlbumMetadataModal(null);
          }}
          onClose={() => setAlbumMetadataModal(null)}
        />
      )}

      {/* Edit Playlist Modal */}
      {editingPlaylist && userProfile && (
        <EditPlaylistModal
          playlist={editingPlaylist}
          allTracks={tracks}
          userProfile={userProfile}
          onSave={handleEditPlaylistSave}
          onClose={() => setEditingPlaylist(null)}
        />
      )}

      {/* Onboarding Modal */}
      {showOnboarding && userProfile && (
        <OnboardingModal
          userProfile={userProfile}
          onComplete={handleOnboardingComplete}
          onClose={() => setShowOnboarding(false)}
        />
      )}

      {/* Welcome Slideshow Modal */}
      {showWelcomeModal && (
        <WelcomeModal
          onClose={handleCloseWelcomeModal}
        />
      )}
    </div>
  );
}
