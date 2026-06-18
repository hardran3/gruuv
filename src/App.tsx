/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Sparkle, Compass, Radio, Library, UploadCloud, Sliders, Search as SearchIcon, Key, RefreshCw, Loader, MessageSquare } from 'lucide-react';
import { Track, Playlist, NostrProfile, UploadQueueItem, AlbumGroup, LiveChatMessage } from './types';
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
import { saveTrack } from './utils/db';
import { 
  mergeTrackBatches,
} from './utils/grouping';
import { useAudioEngine } from './hooks/useAudioEngine';
import { useNostrStore } from './hooks/useNostrStore';
import { useIdentity } from './hooks/useIdentity';
import { useNavigation } from './hooks/useNavigation';
import { useLibraryHandlers } from './hooks/useLibraryHandlers';
import { usePlaylistHandlers } from './hooks/usePlaylistHandlers';
import { useLiveRoomHandlers } from './hooks/useLiveRoomHandlers';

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

  // Modal state
  const [trackMetadataModal, setTrackMetadataModal] = useState<Track | null>(null);
  const [albumMetadataModal, setAlbumMetadataModal] = useState<AlbumGroup | null>(null);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);

  // Upload state (lifted up to persist across tab switches)
  const [, setIsUploading] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uploadGlobalStatus, setUploadGlobalStatus] = useState<'idle' | 'uploading' | 'success' | 'err'>('idle');
  const [uploadSelectedIndex, setUploadSelectedIndex] = useState<number>(-1);

  // Header stats state
  const [headerStats, setHeaderStats] = useState({ label: '', numTracks: 0, durationStr: '0m', uniqueArtists: 0, numAlbums: 0, sizeStr: '0 MB' });
  const lastStatsUpdateRef = useRef<number>(0);

  const allAlbums = albums;

  // Worker setup
  useEffect(() => {
    conversionWorkerRef.current = new Worker(new URL('./workers/upload.worker.ts', import.meta.url));
    return () => { conversionWorkerRef.current?.terminate(); };
  }, []);

  // Sync nostr client profile
  useEffect(() => {
    if (userProfile && userProfile.pubkey) nostrClient.setActiveProfile(userProfile);
  }, [userProfile]);

  // Library handlers (clone, import, remove, broadcast, pin, convert)
  const libraryHandlers = useLibraryHandlers({
    userProfile,
    tracks,
    albums: allAlbums,
    conversionWorkerRef,
    connectionSettings,
    setTracks,
    setShowLoginModal,
    setAlbumMetadataModal,
    setTrackMetadataModal,
    setActiveTasks,
    updateTask,
    completeTask,
    failTask,
    upsertTrack,
  });

  // Playlist handlers
  const {
    handleCreatePlaylist,
    handleSelectPlaylist,
    handleSelectPlaylistFromSidebar,
    handleAddTrackToPlaylist,
    handleRemoveTrackFromPlaylist,
    handleDeletePlaylist,
    handleEditPlaylistSave,
    handlePlayPlaylist,
    handleClonePlaylist,
    handleSaveQueueAsPlaylist,
  } = usePlaylistHandlers({
    userProfile,
    tracks,
    playlists,
    selectedPlaylist,
    setPlaylists,
    setSelectedPlaylist,
    setActiveTab,
    setNavAlbum,
    setNavArtist,
    setNavYear,
    setShowLoginModal,
    setEditingPlaylist,
    completeTask,
    failTask,
    setActiveTasks,
    playCollection,
    queue,
  });

  // Live room handlers
  const {
    activeLiveRoom,
    setActiveLiveRoom,
    showMobileChat,
    setShowMobileChat,
    handledRequests,
    handleJoinRoom,
    handleTrackSelectWrapped,
    handlePlayNextWrapped,
    handleAddToQueueWrapped,
    onApproveRequest,
    onRejectRequest,
    handleSendChatMessage,
    handleLeaveRoom,
    handleCloseSidebar,
    handleToggleLive,
  } = useLiveRoomHandlers({
    userProfile,
    authorityMode,
    liveStations,
    liveChat,
    activeTab,
    isPlaying,
    queue,
    audioRef,
    profiles,
    setAuthorityMode,
    setIsLive,
    setRepeatMode,
    setShuffleMode,
    setLiveChat,
    syncState,
    handleAddToQueue,
    playTrack,
    handlePlayNext,
    addNotification,
  });

  // Sync header stats with tracks, throttled for performance
  useEffect(() => {
    const now = Date.now();
    const isLibrary = activeTab === 'library';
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

    let durationStr = '0m';
    if (totalDuration > 0) {
      const hrs = Math.floor(totalDuration / 3600);
      const mins = Math.floor((totalDuration % 3600) / 60);
      durationStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    }
    let sizeStr = '0 MB';
    if (totalSize > 0) {
      const gb = totalSize / (1024 * 1024 * 1024);
      if (gb >= 0.1) sizeStr = `${gb.toFixed(2)} GB`;
      else sizeStr = `${(totalSize / (1024 * 1024)).toFixed(1)} MB`;
    }

    setHeaderStats({ label: isLibrary ? 'Library Size' : 'Network Size', numTracks, durationStr, uniqueArtists, numAlbums: uniqueAlbums, sizeStr });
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

  const filteredPlaylists = useMemo(() => playlists.filter(p => !p.deleted), [playlists]);

  const handlePlayAlbum = useCallback((albumTracks: Track[]) => {
    if (albumTracks.length === 0) return;
    playCollection(albumTracks, 0);
  }, [playCollection]);

  const handleUploadSuccess = useCallback((newTrack: Track) => {
    setTracks(prev => upsertTrack(newTrack, prev, userProfile?.pubkey));
    saveTrack(newTrack, userProfile?.pubkey).catch(err => console.error('Failed to cache uploaded track:', err));
  }, [userProfile?.pubkey]);

  const handleToggleFollow = useCallback(async (pubkey: string) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    try {
      const newList = await nostrClient.toggleFollowUser(pubkey);
      setCommunityPubkeys(newList);
      nostrClient.fetchUserMetadata([pubkey]);
    } catch (err: any) {
      console.error('Failed to toggle follow user:', err);
    }
  }, [userProfile]);

  const handleUploadDone = useCallback(() => setActiveTab('explore'), []);
  const handleShowLogin = useCallback(() => setShowLoginModal(true), []);

  const handleOpenAlbumLocal = useCallback((album: string, artist: string, year: string | null) => {
    setNavAlbum(album); setNavArtist(artist); setNavYear(year);
  }, []);

  const handleResetLibrary = useCallback(() => {
    setViewingPubkey(null); setActiveTab('library');
    setNavAlbum(null); setNavArtist(null); setNavYear(null);
  }, []);

  const handleNavigateToAlbum = useCallback((album: string, artist: string, year?: string | null) => {
    setNavAlbum(album); setNavArtist(artist); setNavYear(year || null);
  }, []);

  const handleNavigateToArtist = useCallback((artist: string) => {
    setNavAlbum(null); setNavArtist(artist); setNavYear(null);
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
    const profile = profiles[pubkey];
    if (profile && profile.outboxRelays && profile.outboxRelays.length > 0) {
      nostrClient.fetchUserMusic(pubkey, profile.outboxRelays);
    } else {
      nostrClient.fetchUserMusic(pubkey);
    }
  }, [profiles]);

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

  const activeUsersPubkeys = useMemo(() => {
    const pubkeys = new Set<string>();
    if (userProfile?.pubkey) pubkeys.add(userProfile.pubkey);
    if (viewingPubkey) pubkeys.add(viewingPubkey);
    tracks.forEach(t => { if (!t.deleted && t.pubkey && t.pubkey !== 'local-user-pubkey') pubkeys.add(t.pubkey); });
    playlists.forEach(p => { if (p.creator && p.creator !== 'Local User' && p.creator !== 'local-user-pubkey') pubkeys.add(p.creator); });
    Object.keys(globalFollows).forEach(pk => { if (pk && pk !== 'local-user-pubkey') pubkeys.add(pk); });
    Object.values(globalFollows).forEach(followedList => {
      (followedList as string[]).forEach(pk => { if (pk && pk !== 'local-user-pubkey') pubkeys.add(pk); });
    });
    return Array.from(pubkeys);
  }, [tracks, playlists, userProfile?.pubkey, globalFollows]);

  // Fetch metadata for missing or stale profiles
  useEffect(() => {
    const now = Date.now();
    const staleTime = 4 * 60 * 60 * 1000;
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

  // Periodic reset of profile request cache
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const staleTime = 4 * 60 * 60 * 1000;
      const hasMissingOrStale = activeUsersPubkeys.some(pk => {
        const profile = profiles[pk];
        return !profile || !profile.lastFetched || (now - profile.lastFetched > staleTime);
      });
      if (hasMissingOrStale) {
        requestedProfilesRef.current.clear();
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [activeUsersPubkeys, profiles]);

  // Request OS Notification permission on login
  useEffect(() => {
    if (userProfile && !userProfile.isGuest) requestNotificationPermission();
  }, [userProfile, requestNotificationPermission]);

  // Notify on track change
  const lastNotifiedTrackIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (currentTrack && currentTrack.id !== lastNotifiedTrackIdRef.current) {
      lastNotifiedTrackIdRef.current = currentTrack.id;
      addNotification({ type: 'playback', title: 'Now Playing', message: `${currentTrack.title} — ${currentTrack.artist}`, image: currentTrack.image, duration: 3000, silent: true });
    }
  }, [currentTrack, addNotification]);

  // Task success/fail notifications
  const lastProcessedTasksRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    activeTasks.forEach(task => {
      if ((task.status === 'success' || task.status === 'failed') && !lastProcessedTasksRef.current.has(task.id)) {
        lastProcessedTasksRef.current.add(task.id);
        addNotification({ type: task.status === 'success' ? 'task_success' : 'task_failed', title: task.status === 'success' ? 'Task Complete' : 'Task Failed', message: task.message || task.label, duration: 4000 });
      }
    });
  }, [activeTasks, addNotification]);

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

                <button
                  onClick={handleLightScan}
                  disabled={isScanning}
                  className={`ml-1 p-1.5 rounded-lg text-zinc-500 hover:text-orange-500 hover:bg-orange-500/10 transition-all cursor-pointer border-none ${isScanning ? 'animate-spin text-orange-500' : ''}`}
                  title="Light Scan: Refresh music from default relays"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>

                <div className="lg:hidden flex items-center gap-1.5 ml-1">
                  <div className="flex items-center gap-1 px-1.5 py-0.5 bg-white/5 border border-white/5 rounded text-[8px] font-bold text-zinc-400 tracking-tighter" title="Connected Relays count">
                    <span className={`h-1 w-1 rounded-full ${connectionSettings.relays.filter((r: any) => r.status === 'connected').length > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    <span>{connectionSettings.relays.filter((r: any) => r.status === 'connected').length}/{connectionSettings.relays.length}R</span>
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
                  onLike={libraryHandlers.handleLikeTrack}
                  onZapClick={handleTrackSelectWrapped}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={libraryHandlers.handleCloneTrack}
                  onCloneAlbum={libraryHandlers.handleCloneAlbum}
                  onCloneArtist={libraryHandlers.handleCloneArtist}
                  onEditAlbum={libraryHandlers.handleShowAlbumInfo}
                  onConvertFlac={libraryHandlers.handleConvertFlacAlbum}
                  onBroadcastTrack={libraryHandlers.handleBroadcastTrack}
                  onBroadcastAlbum={libraryHandlers.handleBroadcastAlbum}
                  userPubkey={userProfile?.pubkey}
                  audioSettings={connectionSettings.audioSettings}
                  onPinTrack={libraryHandlers.handlePinTrack}
                  onPinAlbum={libraryHandlers.handlePinAlbum}
                  onPinArtist={libraryHandlers.handlePinArtist}
                  onPinPlaylist={libraryHandlers.handlePinPlaylist}
                  onViewMetadata={libraryHandlers.handleShowTrackInfo}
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
                  onLike={libraryHandlers.handleLikeTrack}
                  onZapClick={handleTrackSelectWrapped}
                  onSelectPlaylist={handleSelectPlaylist}
                  playlists={filteredPlaylists}
                  profiles={profiles}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={libraryHandlers.handleCloneTrack}
                  onCloneAlbum={libraryHandlers.handleCloneAlbum}
                  onCloneArtist={libraryHandlers.handleCloneArtist}
                  onEditAlbum={libraryHandlers.handleShowAlbumInfo}
                  onBroadcastTrack={libraryHandlers.handleBroadcastTrack}
                  onBroadcastAlbum={libraryHandlers.handleBroadcastAlbum}
                  onOpenAlbum={handleNavigateToAlbum}
                  onOpenArtist={handleNavigateToArtist}
                  onPlayAlbum={handlePlayAlbum}
                  userPubkey={userProfile?.pubkey}
                  audioSettings={connectionSettings.audioSettings}
                  onPinTrack={libraryHandlers.handlePinTrack}
                  onPinAlbum={libraryHandlers.handlePinAlbum}
                  onPinArtist={libraryHandlers.handlePinArtist}
                  onPinPlaylist={libraryHandlers.handlePinPlaylist}
                  onViewMetadata={libraryHandlers.handleShowTrackInfo}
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
                  onCloneAlbum={libraryHandlers.handleCloneAlbum}
                  onCloneArtist={libraryHandlers.handleCloneArtist}
                  onEditAlbum={libraryHandlers.handleShowAlbumInfo}
                  onBroadcastAlbum={libraryHandlers.handleBroadcastAlbum}
                  onConvertFlacAlbum={libraryHandlers.handleConvertFlacAlbum}
                  onPinAlbum={libraryHandlers.handlePinAlbum}
                  onPinPlaylist={libraryHandlers.handlePinPlaylist}
                  onViewMetadata={libraryHandlers.handleShowTrackInfo}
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
                  onPinTrack={libraryHandlers.handlePinTrack}
                  onPinAlbum={libraryHandlers.handlePinAlbum}
                  onPinArtist={libraryHandlers.handlePinArtist}
                  onPinPlaylist={libraryHandlers.handlePinPlaylist}
                  isOtherUser={!!viewingPubkey}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onTrackSelect={handleTrackSelectWrapped}
                  onPlayNext={handlePlayNextWrapped}
                  onAddToQueue={handleAddToQueueWrapped}
                  onLike={libraryHandlers.handleLikeTrack}
                  onZapClick={handleTrackSelectWrapped}
                  onEditTrack={libraryHandlers.handleShowTrackInfo}
                  onEditAlbum={libraryHandlers.handleShowAlbumInfo}
                  onBroadcastTrack={libraryHandlers.handleBroadcastTrack}
                  onBroadcastAlbum={libraryHandlers.handleBroadcastAlbum}
                  onSelectPlaylist={handleSelectPlaylist}
                  onPlayPlaylist={handlePlayPlaylist}
                  onShowLogin={handleShowLogin}
                  onDeletePlaylist={handleDeletePlaylist}
                  playlists={filteredPlaylists}
                  profiles={profiles}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCloneTrack={libraryHandlers.handleCloneTrack}
                  onCloneAlbum={libraryHandlers.handleCloneAlbum}
                  onCloneArtist={libraryHandlers.handleCloneArtist}
                  onRemoveFromLibrary={libraryHandlers.handleRemoveFromLibrary}
                  onOpenAlbum={handleOpenAlbumLocal}
                  onViewMetadata={libraryHandlers.handleShowTrackInfo}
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
                    onLike={libraryHandlers.handleLikeTrack}
                    onZapClick={handleTrackSelectWrapped}
                    onPlayPlaylist={handlePlayPlaylist}
                    onBackToLibrary={() => setActiveTab('library')}
                    onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                    onEditPlaylist={(p) => setEditingPlaylist(p)}
                    userPubkey={userProfile?.pubkey}
                    playlists={filteredPlaylists}
                    onAddTrackToPlaylist={handleAddTrackToPlaylist}
                    onCloneTrack={libraryHandlers.handleCloneTrack}
                    onCloneAlbum={libraryHandlers.handleCloneAlbum}
                    onCloneArtist={libraryHandlers.handleCloneArtist}
                    onClonePlaylist={handleClonePlaylist}
                    onRemoveFromLibrary={libraryHandlers.handleRemoveFromLibrary}
                    onOpenAlbum={(album, artist, year) => {
                      setNavAlbum(album); setNavArtist(artist); setNavYear(year || null); setActiveTab('library');
                    }}
                    onOpenArtist={(artist) => {
                      setNavAlbum(null); setNavArtist(artist); setNavYear(null); setActiveTab('library');
                    }}
                    onPlayAlbum={handlePlayAlbum}
                    audioSettings={connectionSettings.audioSettings}
                    onPinTrack={libraryHandlers.handlePinTrack}
                    onPinPlaylist={libraryHandlers.handlePinPlaylist}
                    onViewMetadata={libraryHandlers.handleShowTrackInfo}
                    onEditAlbum={libraryHandlers.handleShowAlbumInfo}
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
                  onCloneTrack={libraryHandlers.handleCloneTrack}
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
            {showMobileChat && (
              <div 
                className="fixed inset-0 bg-black/60 z-[55] xl:hidden" 
                onClick={() => setShowMobileChat(false)}
              />
            )}
            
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
                onSendMessage={handleSendChatMessage}
                onClose={handleCloseSidebar}
                onApproveRequest={onApproveRequest}
                onRejectRequest={onRejectRequest}
                handledRequests={handledRequests}
                onLeaveRoom={handleLeaveRoom}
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
        onLike={libraryHandlers.handleLikeTrack}
        playlists={filteredPlaylists}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onZapClick={playTrack}
        onViewMetadata={libraryHandlers.handleShowTrackInfo}
        tracks={tracks}
        queueLength={queue.length}
        userPubkey={userProfile?.pubkey}
        authorityMode={authorityMode}
        isLive={isLive}
        />

      {/* Mobile Bottom Navigation Bar */}
      <div className="lg:hidden min-h-16 pb-[env(safe-area-inset-bottom)] border-t border-white/5 bg-[#16161E] flex items-center justify-around px-2 relative z-50 shrink-0">
        {[
          { tab: 'explore', icon: Compass, label: 'Explore', id: 'mobile-nav-explore' },
          { tab: 'search', icon: SearchIcon, label: 'Search', id: 'mobile-nav-search' },
          { tab: 'discover', icon: Radio, label: 'Feed', id: 'mobile-nav-feed' },
          { tab: 'library', icon: Library, label: 'Library', id: 'mobile-nav-library' },
          { tab: 'upload', icon: UploadCloud, label: 'Upload', id: 'mobile-nav-upload' },
          { tab: 'settings', icon: Sliders, label: 'Config', id: 'mobile-nav-settings' },
        ].map(({ tab, icon: Icon, label, id }) => (
          <button
            key={tab}
            onClick={() => {
              handleSetActiveTab(tab as any);
              setSelectedPlaylist(null);
              setNavAlbum(null); setNavArtist(null); setNavYear(null);
              if (tab !== 'library') setViewingPubkey(null);
            }}
            className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
              activeTab === tab || (tab === 'library' && activeTab === 'playlist-detail')
                ? 'text-orange-400 font-extrabold scale-105' 
                : 'text-zinc-400 hover:text-white'
            }`}
            id={id}
          >
            <Icon className="w-5 h-5 mb-0.5" />
            <span className="text-[9px] font-bold tracking-wide uppercase font-mono">{label}</span>
          </button>
        ))}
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
          onViewMetadata={libraryHandlers.handleShowTrackInfo}
          isLive={isLive}
          onToggleLive={() => handleToggleLive(isLive, setIsLive)}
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
          onClose={() => { setShowLoginModal(false); }}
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
        onDismiss={() => {}} 
      />
    </div>
  );
}
