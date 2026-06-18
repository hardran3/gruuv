/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Sparkle, Compass, Radio, Library, UploadCloud, Sliders, Search as SearchIcon, Key, RefreshCw, Loader, MessageSquare } from 'lucide-react';
import { Track, Playlist, NostrProfile, UploadQueueItem, AlbumGroup, LiveRoom, LiveChatMessage } from './types';
import Sidebar from './components/Sidebar';
import Player from './components/Player';
import Explore from './components/Explore';
import Search from './components/Search';
import SocialFeed from './components/SocialFeed';
import RightSidebar from './components/RightSidebar';
import PlaylistDetails from './components/PlaylistDetails';
import UploadTrack from './components/UploadTrack';
import Settings from './components/Settings';
import QueueDrawer from './components/QueueDrawer';
import LibraryView from './components/Library';
import TrackMetadataModal from './components/TrackMetadataModal';
import AlbumMetadataModal from './components/AlbumMetadataModal';
import PlaylistEditor from './components/PlaylistEditor';
import IdentityModal from './components/IdentityModal';
import OnboardingModal from './components/OnboardingModal';
import WelcomeModal from './components/WelcomeModal';
import NotificationToast from './components/NotificationToast';
import { nostrClient } from './utils/nostr';
import { saveTrack, savePlaylist, getTrackBySHA256AndPubkey } from './utils/db';
import { 
  mergeTrackBatches,
  normalizeFormat
} from './utils/grouping';
import { useAudioEngine } from './hooks/useAudioEngine';
import { useNostrStore } from './hooks/useNostrStore';
import { useIdentity } from './hooks/useIdentity';
import { useNavigation } from './hooks/useNavigation';

const upsertTrack = (newTrack: Track, prevTracks: Track[], currentPubkey: string | undefined) => {
  return mergeTrackBatches([newTrack], prevTracks, currentPubkey);
};

export default function App() {
  const conversionWorkerRef = useRef<Worker | null>(null);

  // Identity Hook
  const {
    userProfile,
    connectionSettings,
    showLoginModal,
    showOnboarding,
    showWelcomeModal,
    setUserProfile,
    setShowLoginModal,
    setShowOnboarding,
    setShowWelcomeModal,
    handleSaveConnectionSettings
  } = useIdentity();

  // Audio Engine Hook
  const {
    currentTrack,
    isPlaying,
    volume,
    isMuted,
    repeatMode,
    shuffleMode,
    queue,
    currentIndex,
    showQueueDrawer,
    authorityMode,
    isLive,
    audioRef,

    setCurrentTrack,
    setRepeatMode,
    setShuffleMode,
    setQueue,
    setCurrentIndex,
    setShowQueueDrawer,
    setAuthorityMode,
    setIsLive,
    
    playTrack,
    playCollection,
    togglePlayPause,
    skipNext,
    skipPrevious,
    handleSeek,
    handleAddToQueue,
    handlePlayNext,
    handleSelectTrackByIndex,
    handleRemoveFromQueue,
    handleReorderQueue,
    handleToggleMute,
    handleToggleRepeat,
    handleToggleShuffle,
    handleToggleQueue,
    handleVolumeChange,
    syncState
  } = useAudioEngine(userProfile);

  // Nostr Store Hook
  const {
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
  } = useNostrStore(userProfile, connectionSettings, isPlaying);

  // Navigation Hook
  const {
    activeTab,
    selectedPlaylist,
    viewingPubkey,
    navAlbum,
    navArtist,
    navYear,
    setActiveTab,
    setSelectedPlaylist,
    setViewingPubkey,
    setNavAlbum,
    setNavArtist,
    setNavYear,
    handleSetActiveTab
  } = useNavigation(playlists);

  // Real-time stats that match the list perfectly
  const [headerStats, setHeaderStats] = useState({ label: '', numTracks: 0, durationStr: '0m', uniqueArtists: 0, numAlbums: 0, sizeStr: '0 MB' });
  const lastStatsUpdateRef = useRef<number>(0);

  // Sync header stats with tracks, throttled for performance
  useEffect(() => {
    const now = Date.now();
    const isLibrary = activeTab === 'library';
    
    // Simple 5-second throttle during scan, but bypass for the very first load
    const throttleTime = isScanning ? 5000 : 1000;
    const isInitialLoad = lastStatsUpdateRef.current === 0 && tracks.length > 0;
    
    if (!isInitialLoad && (now - lastStatsUpdateRef.current < throttleTime)) return;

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

    // Deduplicate tracks by content hash before calculating stats
    const seenContent = new Set<string>();
    const deduplicatedTracks = targetTracks.filter(t => {
      const key = t.sha256 || t.id;
      if (seenContent.has(key)) return false;
      seenContent.add(key);
      return true;
    });

    const numTracks = deduplicatedTracks.length;
    const totalDuration = deduplicatedTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
    const uniqueArtists = new Set(deduplicatedTracks.map(t => t.artist).filter(Boolean)).size;
    const uniqueAlbums = new Set(deduplicatedTracks.map(t => `${t.album}-${t.artist}`).filter(t => !t.startsWith('Single-') && !t.startsWith('undefined-'))).size;
    const totalSize = deduplicatedTracks.reduce((sum, t) => sum + (t.size || 0), 0);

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
      if (gb >= 0.1) sizeStr = `${gb.toFixed(2)} GB`;
      else sizeStr = `${(totalSize / (1024 * 1024)).toFixed(1)} MB`;
    }

    setHeaderStats({
      label: isLibrary ? 'Library Size' : 'Network Size',
      numTracks,
      durationStr,
      uniqueArtists,
      numAlbums: uniqueAlbums,
      sizeStr
    });
    lastStatsUpdateRef.current = now;
  }, [tracks, isScanning, activeTab, viewingPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  const stats = headerStats;

  // High-speed O(1) lookup sets for library and community presence badges
  const presenceSets = useMemo(() => {
    const library = new Set<string>();
    const community = new Set<string>();
    const activePubkey = userProfile?.pubkey;
    const communitySet = new Set(communityPubkeys || []);

    tracks.forEach(t => {
      if (t.deleted) return;
      const key = t.sha256 || t.id;
      if (activePubkey && (t.pubkey === activePubkey || (t.seenPubkeys && t.seenPubkeys.includes(activePubkey)))) {
        library.add(key);
      } else if (communitySet.has(t.pubkey) || (t.seenPubkeys && t.seenPubkeys.some(pk => communitySet.has(pk)))) {
        community.add(key);
      }
    });

    return { library, community };
  }, [tracks, userProfile?.pubkey, communityPubkeys]);

  const libraryPresence = presenceSets.library;
  const communityPresence = presenceSets.community;

  const [, setIsUploading] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uploadGlobalStatus, setUploadGlobalStatus] = useState<'idle' | 'uploading' | 'success' | 'err'>('idle');
  const [uploadSelectedIndex, setUploadSelectedIndex] = useState<number>(-1);

  const allAlbums = albums;

  const [trackMetadataModal, setTrackMetadataModal] = useState<Track | null>(null);
  const [albumMetadataModal, setAlbumMetadataModal] = useState<AlbumGroup | null>(null);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);
  const [activeLiveRoom, setActiveLiveRoom] = useState<LiveRoom | null>(null);
  const [showMobileChat, setShowMobileChat] = useState(false);

  useEffect(() => {
    conversionWorkerRef.current = new Worker(new URL('./workers/upload.worker.ts', import.meta.url));
    return () => {
      conversionWorkerRef.current?.terminate();
    };
  }, []);

  const filteredPlaylists = useMemo(() => {
    return playlists.filter(p => !p.deleted);
  }, [playlists]);

  // Sync active user profile with the Nostr Client connection settings
  useEffect(() => {
    if (userProfile && userProfile.pubkey) {
      nostrClient.setActiveProfile(userProfile);
    }
  }, [userProfile]);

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
        const mp3Versions = versions.filter(v => normalizeFormat(v.format || '').toLowerCase() === 'mp3');
        const flacVersions = versions.filter(v => normalizeFormat(v.format || '').toLowerCase() === 'flac');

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

        const existing = await getTrackBySHA256AndPubkey(track.sha256 || '', userProfile.pubkey);
        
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

          const existing = await getTrackBySHA256AndPubkey(sha256Hex, userProfile.pubkey);
          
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

    playCollection(playlistTracks, 0);
  }, [tracks, playCollection]);

  const handlePlayAlbum = useCallback((albumTracks: Track[]) => {
    if (albumTracks.length === 0) return;
    playCollection(albumTracks, 0);
  }, [playCollection]);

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
    const track = tracks.find(t => t.id === trackId);
    if (!track) return;
    if (track.userLiked) return;

    // 1. Optimistic Update: instantly update React state
    setTracks(prev => prev.map(t => t.id === trackId ? {
      ...t,
      likesCount: t.likesCount + 1,
      userLiked: true
    } : t));

    // 2. Publish and persist asynchronously in the background
    (async () => {
      try {
        const likedCounts = await nostrClient.likeTrack(track);
        
        // Update with finalized count and ID list from relays
        setTracks(prev => {
          const updated = prev.map(t => t.id === trackId ? {
            ...t,
            likesCount: likedCounts,
            userLiked: true,
            likedEventIds: track.likedEventIds || t.likedEventIds
          } : t);
          
          const updatedTrack = updated.find(t => t.id === trackId);
          if (updatedTrack) {
            setTimeout(() => {
              saveTrack(updatedTrack, userProfile.pubkey)
                .catch(err => console.error('Failed to cache liked track:', err));
            }, 0);
          }
          return updated;
        });
      } catch (err) {
        console.error('Failed to publish like to relays:', err);
        // Revert optimistic update
        setTracks(prev => prev.map(t => t.id === trackId ? {
          ...t,
          likesCount: Math.max(0, t.likesCount - 1),
          userLiked: false
        } : t));
      }
    })();
  }, [userProfile, tracks]);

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

  const handleCloneAlbum = useCallback(async (albumTracks: Track[], albumName: string) => {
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
    const clonedBatch: Track[] = [];

    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          await saveTrack(clonedTrack, userProfile.pubkey);
          clonedBatch.push(clonedTrack);
          
          successCount++;
          const progress = ((i + 1) / tracksToClone.length) * 100;
          updateTask(taskId, { progress });

          // Small delay between clones to avoid overwhelming the extension/relays
          await nostrClient.sleep(1500);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }

      // Single batched state update — one re-render instead of N
      if (clonedBatch.length > 0) {
        setTracks(prev => mergeTrackBatches(clonedBatch, prev, userProfile.pubkey));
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
    const clonedBatch: Track[] = [];

    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          await saveTrack(clonedTrack, userProfile.pubkey);
          clonedBatch.push(clonedTrack);
          
          successCount++;
          const progress = ((i + 1) / tracksToClone.length) * 100;
          updateTask(taskId, { progress });

          await nostrClient.sleep(1500);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }

      // Single batched state update — one re-render instead of N
      if (clonedBatch.length > 0) {
        setTracks(prev => mergeTrackBatches(clonedBatch, prev, userProfile.pubkey));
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
      const deletedTrack = await nostrClient.softDeleteTrack(track);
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

  // Fetch metadata for missing or stale profiles only, checking requestedProfilesRef to avoid redundant requests
  useEffect(() => {
    const now = Date.now();
    const staleTime = 4 * 60 * 60 * 1000; // 4 hours
    const missingOrStale = activeUsersPubkeys.filter(pk => {
      const profile = profiles[pk];
      const isMissing = !profile;
      const isStale = profile && (!profile.lastFetched || (now - profile.lastFetched > staleTime));
      return (isMissing || isStale) && !requestedProfilesRef.current.has(pk);
    });
    if (missingOrStale.length > 0) {
      missingOrStale.forEach(pk => requestedProfilesRef.current.add(pk));
      nostrClient.fetchUserMetadata(missingOrStale);
    }
  }, [activeUsersPubkeys, profiles]);

  // Periodic reset of requestedProfilesRef to allow retrying missing or stale profiles
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const staleTime = 4 * 60 * 60 * 1000;
      const hasMissingOrStale = activeUsersPubkeys.some(pk => {
        const profile = profiles[pk];
        return !profile || !profile.lastFetched || (now - profile.lastFetched > staleTime);
      });
      if (hasMissingOrStale) {
        console.log('Resetting requested profiles cache to allow retry of missing or stale metadata.');
        requestedProfilesRef.current.clear();
      }
    }, 5 * 60 * 1000); // 5 minutes
    return () => clearInterval(interval);
  }, [activeUsersPubkeys, profiles]);

  // Sync chat messages to global notifications if they arrive while sidebar is closed
  const lastProcessedChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (liveChat.length > 0) {
      const latest = liveChat[liveChat.length - 1];
      if (latest.id !== lastProcessedChatIdRef.current) {
        lastProcessedChatIdRef.current = latest.id;
        
        // Only notify if not from self and sidebar is closed
        const isSelf = latest.pubkey.toLowerCase() === userProfile?.pubkey?.toLowerCase();
        if (!isSelf && activeTab !== 'live-session') {
          const profile = profiles[latest.pubkey];
          
          // Format message for OS alert (handling requests vs text)
          const displayMessage = latest.request 
            ? `Song Request: ${latest.request.title} - ${latest.request.artist}`
            : latest.content;

          addNotification({
            type: 'chat',
            title: `Message from ${profile?.name || 'Anon'}`,
            message: displayMessage,
            image: profile?.picture,
            data: { roomId: latest.roomId },
            silent: true // Prevents in-app toast, uses OS alert only
          });
        }
      }
    }
  }, [liveChat, activeTab, userProfile?.pubkey, profiles, addNotification]);

  // Request OS Notification permission on login
  useEffect(() => {
    if (userProfile && !userProfile.isGuest) {
      requestNotificationPermission();
    }
  }, [userProfile, requestNotificationPermission]);

  // Notify on track change
  const lastNotifiedTrackIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (currentTrack && currentTrack.id !== lastNotifiedTrackIdRef.current) {
      lastNotifiedTrackIdRef.current = currentTrack.id;
      
      // Only notify if app is hidden or user hasn't interacted for a while
      // Or just always notify for a nice "Now Playing" pop
      addNotification({
        type: 'playback',
        title: 'Now Playing',
        message: `${currentTrack.title} — ${currentTrack.artist}`,
        image: currentTrack.image,
        duration: 3000,
        silent: true
      });
    }
  }, [currentTrack, addNotification]);

  // Task success/fail notifications
  const lastProcessedTasksRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    activeTasks.forEach(task => {
      if ((task.status === 'success' || task.status === 'failed') && !lastProcessedTasksRef.current.has(task.id)) {
        lastProcessedTasksRef.current.add(task.id);
        addNotification({
          type: task.status === 'success' ? 'task_success' : 'task_failed',
          title: task.status === 'success' ? 'Task Complete' : 'Task Failed',
          message: task.message || task.label,
          duration: 4000
        });
      }
    });
  }, [activeTasks, addNotification]);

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
          await nostrClient.sleep(1500);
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

  // Guest Mode Sync: Follow DJ's playback state
  const lastSyncTsRef = useRef<number>(0);
  const lastSyncedTrackIdRef = useRef<string | undefined>(undefined);
  const lastSyncedStatusRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (authorityMode !== 'guest' || !activeLiveRoom) return;

    // Fix: lookup by ID (roomId) instead of host pubkey
    const latestRoomState = liveStations[activeLiveRoom.id];
    if (latestRoomState) {
      // DEDUPLICATION: ignore older events, UNLESS something critical changed (track or status)
      // (This handles the case where multiple events arrive in the same second, e.g. shuffle + skip)
      const isNewer = latestRoomState.lastUpdate > lastSyncTsRef.current;
      const trackChanged = latestRoomState.currentTrackId !== lastSyncedTrackIdRef.current;
      const statusChanged = latestRoomState.status !== lastSyncedStatusRef.current;
      const hasNoQueue = !queue || queue.length === 0;

      if (!isNewer && !trackChanged && !statusChanged && !hasNoQueue) {
        return;
      }
      
      // CRITICAL: Never sync to an empty queue if kind 32401 is still pending
      if (!latestRoomState.queue || latestRoomState.queue.length === 0) {
        return;
      }
      
      lastSyncTsRef.current = latestRoomState.lastUpdate;
      lastSyncedTrackIdRef.current = latestRoomState.currentTrackId;
      lastSyncedStatusRef.current = latestRoomState.status;

      // Calculate corrected position based on time elapsed since the event was created
      const now = Math.floor(Date.now() / 1000);
      const elapsed = Math.max(0, now - latestRoomState.lastUpdate);
      const correctedPosition = latestRoomState.status === 'PLAYING' 
        ? latestRoomState.position + elapsed 
        : latestRoomState.position;

      syncState(
        latestRoomState.queue,
        latestRoomState.currentTrackId,
        correctedPosition,
        latestRoomState.status
      );
    }
  }, [liveStations, authorityMode, activeLiveRoom, syncState, queue.length]);

  const [handledRequests, setHandledRequests] = useState<Set<string>>(new Set());

  const handleSendTrackRequest = useCallback(async (track: Track) => {
    if (authorityMode === 'guest' && activeLiveRoom) {
      const payload = JSON.stringify({
        type: 'track_request',
        track: {
          id: track.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          url: track.url,
          sha256: track.sha256,
          image: track.image,
          duration: track.duration,
          pubkey: track.pubkey
        }
      });
      
      const signed = await nostrClient.publishChatMessage(payload, activeLiveRoom.id);
      
      // Optimistic UI update
      if (signed) {
        setLiveChat(prev => {
          if (prev.some(m => m.id === signed.id)) return prev;
          return [...prev, { 
            id: signed.id, 
            pubkey: signed.pubkey, 
            content: signed.content, 
            createdAt: signed.created_at, 
            roomId: activeLiveRoom.id,
            request: track
          }].slice(-100);
        });
      }

      addNotification({
        id: `req-sent-${Date.now()}`,
        title: 'Request Sent',
        message: `Requested "${track.title}" from the DJ.`,
        type: 'info',
        timestamp: Date.now()
      });
    }
  }, [authorityMode, activeLiveRoom, addNotification, setLiveChat]);

  const handleTrackSelectWrapped = useCallback((track: Track) => {
    if (authorityMode === 'guest') {
      handleSendTrackRequest(track);
    } else {
      playTrack(track);
    }
  }, [authorityMode, handleSendTrackRequest, playTrack]);

  const handlePlayNextWrapped = useCallback((track: Track) => {
    if (authorityMode === 'guest') {
      handleSendTrackRequest(track);
    } else {
      handlePlayNext(track);
    }
  }, [authorityMode, handleSendTrackRequest, handlePlayNext]);

  const handleAddToQueueWrapped = useCallback((trackOrTracks: Track | Track[]) => {
    if (authorityMode === 'guest') {
      if (Array.isArray(trackOrTracks)) {
        trackOrTracks.forEach(t => handleSendTrackRequest(t));
      } else {
        handleSendTrackRequest(trackOrTracks);
      }
    } else {
      handleAddToQueue(trackOrTracks);
    }
  }, [authorityMode, handleSendTrackRequest, handleAddToQueue]);

  const onApproveRequest = useCallback((msg: LiveChatMessage) => {
    if (msg.request) {
      handleAddToQueue(msg.request);
      setHandledRequests(prev => new Set([...prev, msg.id]));
      addNotification({
        id: `req-appr-${Date.now()}`,
        title: 'Request Approved',
        message: `Added "${msg.request.title}" to the queue.`,
        type: 'info',
        timestamp: Date.now()
      });
    }
  }, [handleAddToQueue, addNotification]);

  const onRejectRequest = useCallback((msg: LiveChatMessage) => {
    setHandledRequests(prev => new Set([...prev, msg.id]));
  }, []);

  const handleJoinRoom = useCallback((room: import('./types').LiveRoom) => {
    setActiveLiveRoom(room);
    setAuthorityMode('guest');
    setIsLive(true);
    setRepeatMode('none');
    setShuffleMode(false);
    
    // Set initial sync timestamp to the room's current update time
    lastSyncTsRef.current = room.lastUpdate;

    // Calculate corrected position based on time elapsed since the last heartbeat
    const now = Math.floor(Date.now() / 1000);
    const elapsed = Math.max(0, now - room.lastUpdate);
    const correctedPosition = room.status === 'PLAYING' 
      ? room.position + elapsed 
      : room.position;

    // Immediate sync upon joining
    syncState(
      room.queue,
      room.currentTrackId,
      correctedPosition,
      room.status
    );
  }, [setAuthorityMode, setIsLive, setRepeatMode, setShuffleMode, syncState]);

  // Startup Shield: Suppress heavy UI while initializing data
  if (isAppInitializing) {
    return (
      <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center bg-[#0F0F13] font-sans">
        <div className="relative mb-12">
          <div className="absolute inset-0 bg-orange-500/20 blur-3xl animate-pulse rounded-full" />
          <img src="/gruuv_logo.png" className="w-24 h-24 relative animate-float drop-shadow-[0_0_15px_rgba(249,115,22,0.4)]" alt="Logo" />
        </div>

        <div className="flex flex-col items-center gap-4 animate-fade-in">
          <div className="flex items-center gap-2">
            <Loader className="w-4 h-4 text-orange-500 animate-spin" />
            <h1 className="text-xl font-black text-white uppercase tracking-tighter">Gruuv is waking up...</h1>
          </div>
          <p className="text-zinc-500 text-xs font-bold uppercase tracking-widest animate-pulse text-center max-w-xs px-4">
            Synchronizing your decentralized library
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] bg-[#0F0F13] text-zinc-100 overflow-hidden font-sans antialiased">
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar Layout */}
        <div className="hidden lg:block h-full shrink-0 pb-24">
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

                {/* Mobile indicators (Relay Connectivity & Task Progress) */}
                <div className="lg:hidden flex items-center gap-1.5 ml-1">
                  <div className="flex items-center gap-1 px-1.5 py-0.5 bg-white/5 border border-white/5 rounded text-[8px] font-bold text-zinc-400 tracking-tighter" title="Connected Relays count">
                    <span className={`h-1 w-1 rounded-full ${connectionSettings.relays.filter(r => r.status === 'connected').length > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    <span>{connectionSettings.relays.filter(r => r.status === 'connected').length}/{connectionSettings.relays.length}R</span>
                  </div>

                  {activeTasks.length > 0 && (
                    <div className="flex items-center gap-1 px-1.5 py-0.5 bg-orange-500/10 border border-orange-500/10 text-orange-400 rounded text-[8px] font-bold max-w-[80px] truncate" title={activeTasks[0].label}>
                      <span className="h-1 w-1 rounded-full bg-orange-500 animate-ping" />
                      <span className="truncate">{Math.round(activeTasks[0].progress)}%</span>
                    </div>
                  )}
                </div>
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
                  onAddToQueue={handleAddToQueueWrapped}
                  statusHistory={statusHistory}
                  userStatuses={userStatuses}
                  onPlayAlbum={handlePlayAlbum}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onTrackSelect={handleTrackSelectWrapped}
                  onPlayNext={handlePlayNextWrapped}
                  onLike={handleLikeTrack}
                  onZapClick={handleTrackSelectWrapped}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={handleCloneTrack}
                  onCloneAlbum={handleCloneAlbum}
                  onCloneArtist={handleCloneArtist}
                  onEditAlbum={handleShowAlbumInfo}
                  onConvertFlac={handleConvertFlacAlbum}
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
                  musicalProfiles={musicalProfiles}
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
                  onTrackSelect={handleTrackSelectWrapped}
                  onPlayNext={handlePlayNextWrapped}
                  onAddToQueue={handleAddToQueueWrapped}
                  onLike={handleLikeTrack}
                  onZapClick={handleTrackSelectWrapped}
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
                  userStatuses={userStatuses}
                  statusHistory={statusHistory}
                  currentTrack={currentTrack}
                  onTrackSelect={handleTrackSelectWrapped}
                  profiles={profiles}
                  onViewUserLibrary={handleViewUserLibrary}
                  onOpenAlbum={handleNavigateToAlbum}
                  onOpenArtist={handleNavigateToArtist}
                  onPlayAlbum={handlePlayAlbum}
                  onAddToQueue={handleAddToQueueWrapped}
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
                  activeStations={activeStations}
                  onJoinRoom={handleJoinRoom}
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
                  onTrackSelect={handleTrackSelectWrapped}
                  onPlayNext={handlePlayNextWrapped}
                  onAddToQueue={handleAddToQueueWrapped}
                  onLike={handleLikeTrack}
                  onZapClick={handleTrackSelectWrapped}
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
                  libraryStats={{
                    artists: headerStats.uniqueArtists,
                    albums: headerStats.numAlbums,
                    tracks: headerStats.numTracks
                  }}
                />
              </div>

              <div style={{ display: activeTab === 'playlist-detail' ? 'block' : 'none' }}>
                {selectedPlaylist && (
                  <PlaylistDetails
                    playlist={selectedPlaylist}
                    tracks={tracks}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    onTrackSelect={handleTrackSelectWrapped}
                    onPlayNext={handlePlayNextWrapped}
                    onAddToQueue={handleAddToQueueWrapped}
                    onLike={handleLikeTrack}
                    onZapClick={handleTrackSelectWrapped}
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

        {/* Right Sidebar - Exclusive Chat for Live Rooms */}
        {activeLiveRoom && (
          <>
            {/* Mobile Chat Backdrop */}
            {showMobileChat && (
              <div 
                className="fixed inset-0 bg-black/60 z-[55] xl:hidden" 
                onClick={() => setShowMobileChat(false)}
              />
            )}
            
            {/* FAB for Mobile */}
            <button
              onClick={() => setShowMobileChat(true)}
              className="xl:hidden fixed bottom-32 right-4 z-50 w-14 h-14 bg-orange-500 rounded-full shadow-[0_8px_30px_rgba(249,115,22,0.4)] flex items-center justify-center text-white cursor-pointer"
            >
              <MessageSquare className="w-6 h-6 fill-current" />
            </button>

            <div className={`fixed inset-y-0 right-0 z-[60] xl:relative xl:z-auto w-80 max-w-[90vw] shrink-0 transform transition-transform duration-300 ${showMobileChat ? 'translate-x-0' : 'translate-x-full xl:translate-x-0'} pb-24 xl:pb-24`}>
              <RightSidebar
                room={activeLiveRoom}
                chat={liveChat.filter(m => (m as any).roomId === activeLiveRoom.id)}
                profiles={profiles}
                userProfile={userProfile}
                onSendMessage={async (msg) => {
                  const signed = await nostrClient.publishChatMessage(msg, activeLiveRoom.id);
                  // Optimistic UI update
                  if (signed) {
                    setLiveChat(prev => {
                      if (prev.some(m => m.id === signed.id)) return prev;
                      return [...prev, { 
                        id: signed.id, 
                        pubkey: signed.pubkey, 
                        content: signed.content, 
                        createdAt: signed.created_at, 
                        roomId: activeLiveRoom.id 
                      }].slice(-100);
                    });
                  }
                }}
                onClose={() => {
                  if (showMobileChat) {
                    setShowMobileChat(false);
                  } else {
                    setActiveLiveRoom(null);
                    setAuthorityMode('local');
                    setIsLive(false);
                  }
                }}
                onApproveRequest={onApproveRequest}
                onRejectRequest={onRejectRequest}
                handledRequests={handledRequests}
                onLeaveRoom={() => {
                  setShowMobileChat(false);
                  setActiveLiveRoom(null);
                  setAuthorityMode('local');
                  setIsLive(false);
                }}
              />
            </div>
          </>
        )}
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
        onShowQueue={handleToggleQueue}
        onLike={handleLikeTrack}
        playlists={filteredPlaylists}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onZapClick={playTrack}
        onViewMetadata={handleShowTrackInfo}
        tracks={tracks}
        queueLength={queue.length}
        userPubkey={userProfile?.pubkey}
        authorityMode={authorityMode}
        isLive={isLive}
        />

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
          isLive={isLive}
          onToggleLive={() => {
            const newLive = !isLive;
            setIsLive(newLive);
            if (newLive && userProfile) {
              setActiveLiveRoom({
                id: userProfile.pubkey,
                host: userProfile.pubkey,
                title: `${userProfile.name}'s Station`,
                queue,
                status: isPlaying ? 'PLAYING' : 'PAUSED',
                position: audioRef.current?.currentTime || 0,
                lastUpdate: Math.floor(Date.now() / 1000)
              });
            } else if (!newLive && activeLiveRoom?.host === userProfile?.pubkey) {
              setActiveLiveRoom(null);
            }
          }}
          canGoLive={authorityMode === 'local' && !!userProfile?.pubkey}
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
        <PlaylistEditor
          playlist={editingPlaylist}
          allTracks={tracks}
          userProfile={userProfile as any}
          communityPubkeys={communityPubkeys}
          audioSettings={connectionSettings.audioSettings}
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

      {/* Global Notifications */}
      <NotificationToast 
        notifications={notifications} 
        onDismiss={() => {
          // Manual dismiss (implementation within hook handles auto-dismiss)
        }} 
      />
    </div>
  );
}
