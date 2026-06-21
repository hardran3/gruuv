/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Loader, MessageSquare } from 'lucide-react';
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
import NotificationToast from './components/NotificationToast';
import AppHeader from './components/layout/AppHeader';
import MobileNavBar from './components/layout/MobileNavBar';
import AppModals from './components/layout/AppModals';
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
import { useNotificationHandlers } from './hooks/useNotificationHandlers';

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
  const [isUploading, setIsUploading] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uploadGlobalStatus, setUploadGlobalStatus] = useState<'idle' | 'uploading' | 'success' | 'err'>('idle');
  const [uploadSelectedIndex, setUploadSelectedIndex] = useState<number>(-1);

  // Header stats state
  const [headerStats, setHeaderStats] = useState({ label: '', numTracks: 0, durationStr: '0m', uniqueArtists: 0, numAlbums: 0, sizeStr: '0 MB' });
  const lastStatsUpdateRef = useRef<number>(0);

  const allAlbums = albums;

  // Worker setup
  useEffect(() => {
    try {
      conversionWorkerRef.current = new Worker(new URL('./workers/upload.worker.ts', import.meta.url));
    } catch (e) {
      console.warn('Failed to initialize upload worker:', e);
    }
    return () => { conversionWorkerRef.current?.terminate(); };
  }, []);

  // Prevent accidental page refresh/close while playing music or uploading files
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isPlaying || isUploading) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isPlaying, isUploading]);

  // Auto-reconnect broken/inactive relays when page becomes visible or connectivity is restored
  useEffect(() => {
    const handleReconnectionCheck = () => {
      if (document.visibilityState === 'visible') {
        console.log('App visibility restored. Checking and reconnecting active relays...');
        nostrClient.reconnectDisconnected();
      }
    };
    
    const handleOnline = () => {
      console.log('Internet connection restored. Checking and reconnecting active relays...');
      nostrClient.reconnectDisconnected();
    };

    document.addEventListener('visibilitychange', handleReconnectionCheck);
    window.addEventListener('online', handleOnline);
    
    return () => {
      document.removeEventListener('visibilitychange', handleReconnectionCheck);
      window.removeEventListener('online', handleOnline);
    };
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

  // Notification & Task Watcher Handler Hook
  useNotificationHandlers({
    userProfile,
    currentTrack,
    activeTasks,
    addNotification,
    requestNotificationPermission,
  });

  // Startup Shield: Suppress heavy UI while initializing data
  if (isAppInitializing) {
    return (
      <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center bg-[#0F0F13] font-sans">
        <div className="relative mb-12 flex items-center gap-4 animate-float select-none">
          <div className="absolute inset-0 bg-orange-500/20 blur-3xl animate-pulse rounded-full" />
          <div className="w-16 h-16 bg-gradient-to-br from-orange-400 to-rose-500 rounded-2xl flex items-center justify-center shrink-0 relative z-10 shadow-[0_0_20px_rgba(249,115,22,0.3)]">
            <div className="w-8 h-8 bg-white rounded-full"></div>
          </div>
          <div className="relative z-10">
            <h1 className="font-display font-black text-5xl tracking-tighter text-white uppercase leading-none">
              gruu<span className="text-orange-400">v</span>
            </h1>
          </div>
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
            <AppHeader
              stats={stats}
              isScanning={isScanning}
              activeTasks={activeTasks}
              connectionSettings={connectionSettings}
              handleLightScan={handleLightScan}
              userProfile={userProfile}
              setShowOnboarding={setShowOnboarding}
              setShowLoginModal={setShowLoginModal}
            />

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
                  userProfile={userProfile}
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
              className="hidden lg:flex xl:hidden fixed bottom-32 right-4 z-50 w-14 h-14 bg-orange-500 rounded-full shadow-[0_8px_30px_rgba(249,115,22,0.4)] items-center justify-center text-white cursor-pointer"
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
        activeLiveRoom={activeLiveRoom}
        chat={activeLiveRoom ? liveChat.filter(m => (m as any).roomId === activeLiveRoom.id) : []}
        profiles={profiles}
        userProfile={userProfile}
        onSendMessage={handleSendChatMessage}
        onApproveRequest={onApproveRequest}
        onRejectRequest={onRejectRequest}
        handledRequests={handledRequests}
        onToggleMobileChat={setShowMobileChat}
        showMobileChat={showMobileChat}
      />

      {/* Mobile Bottom Navigation Bar */}
      <MobileNavBar
        activeTab={activeTab}
        handleSetActiveTab={handleSetActiveTab}
        setSelectedPlaylist={setSelectedPlaylist}
        setNavAlbum={setNavAlbum}
        setNavArtist={setNavArtist}
        setNavYear={setNavYear}
        setViewingPubkey={setViewingPubkey}
      />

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

      {/* Global Modals */}
      <AppModals
        showLoginModal={showLoginModal}
        userProfile={userProfile}
        setUserProfile={setUserProfile}
        setProfiles={setProfiles}
        connectionSettings={connectionSettings}
        handleSaveConnectionSettings={handleSaveConnectionSettings}
        setShowOnboarding={setShowOnboarding}
        setShowLoginModal={setShowLoginModal}
        trackMetadataModal={trackMetadataModal}
        setTrackMetadataModal={setTrackMetadataModal}
        tracks={tracks}
        profiles={profiles}
        setTracks={setTracks}
        upsertTrack={upsertTrack}
        albumMetadataModal={albumMetadataModal}
        setAlbumMetadataModal={setAlbumMetadataModal}
        allAlbums={allAlbums}
        mergeTrackBatches={mergeTrackBatches}
        editingPlaylist={editingPlaylist}
        setEditingPlaylist={setEditingPlaylist}
        communityPubkeys={communityPubkeys}
        handleEditPlaylistSave={handleEditPlaylistSave}
        showOnboarding={showOnboarding}
        handleOnboardingComplete={handleOnboardingComplete}
        showWelcomeModal={showWelcomeModal}
        handleCloseWelcomeModal={handleCloseWelcomeModal}
      />

      {/* Global Notifications */}
      <NotificationToast 
        notifications={notifications} 
        onDismiss={() => {}} 
      />
    </div>
  );
}
