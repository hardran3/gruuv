/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Track, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';

export type AuthorityMode = 'local' | 'guest';

export function useAudioEngine(userProfile: NostrProfile | null) {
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
  const [authorityMode, setAuthorityMode] = useState<AuthorityMode>('local');
  const [isLive, setIsLive] = useState(false);

  // Refs for audio elements and Web Audio
  const audioRef = useRef<HTMLAudioElement>(new Audio());
  const preloadAudioRef = useRef<HTMLAudioElement>(new Audio());
  const blobUrlCacheRef = useRef<string | null>(null);
  const hasPreBufferedRef = useRef<boolean>(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyzerNodeRef = useRef<AnalyserNode | null>(null);

  // Status broadcast refs
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPublishedStatusRef = useRef<string>('');
  const lastPublishedDurationRef = useRef<number>(0);
  const lastPublishedSeekCountRef = useRef<number>(0);
  const hasStartedPlaybackRef = useRef<boolean>(false);

  // Initialize audio settings
  useEffect(() => {
    audioRef.current.crossOrigin = 'anonymous';
    audioRef.current.autoplay = false; // STOPS browser from playing on src change
    preloadAudioRef.current.crossOrigin = 'anonymous';
    preloadAudioRef.current.autoplay = false;

    const handleAudioError = (e: any) => {
      const audio = audioRef.current;
      if (audio && audio.error?.code === 4 && audio.crossOrigin === 'anonymous') {
        console.warn('[Playback] CORS error detected. Retrying without visualizer support...');
        const currentSrc = audio.src;
        const currentTime = audio.currentTime;
        audio.crossOrigin = null; 
        audio.src = currentSrc;
        audio.load();
        audio.currentTime = currentTime;
        audio.play().catch(_ => {});
      }
    };

    const currentAudio = audioRef.current;
    currentAudio.addEventListener('error', handleAudioError);

    return () => {
      currentAudio.removeEventListener('error', handleAudioError);
      currentAudio.pause();
      if (blobUrlCacheRef.current) {
        URL.revokeObjectURL(blobUrlCacheRef.current);
      }
      preloadAudioRef.current.pause();
      preloadAudioRef.current.src = '';
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  // Update volume and mute states
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // Sync MediaSession playback state
  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    }
  }, [isPlaying]);

  // Handle Visibility Change for AudioContext stability
  useEffect(() => {
    const handleVisibilityChange = () => {
      const isHidden = document.visibilityState === 'hidden';
      const ctx = audioContextRef.current;
      if (ctx && !isHidden && isPlaying) {
        ctx.resume();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isPlaying]);

  const loadTrackSource = useCallback(async (track: Track) => {
    if (!audioRef.current) return;

    if (blobUrlCacheRef.current) {
      URL.revokeObjectURL(blobUrlCacheRef.current);
      blobUrlCacheRef.current = null;
    }

    try {
      audioRef.current.src = track.url;
    } catch (e) {
      console.error("Audio source load failed:", e);
      audioRef.current.src = track.url;
    }
  }, []);

  const getNextTrackIndex = useCallback(() => {
    if (queue.length === 0) return -1;
    if (shuffleMode) {
      return Math.floor(Math.random() * queue.length);
    }
    let nextIndex = currentIndex + 1;
    if (nextIndex >= queue.length) {
      return repeatMode === 'all' ? 0 : -1;
    }
    return nextIndex;
  }, [queue, currentIndex, shuffleMode, repeatMode]);

  const preBufferNextTrack = useCallback(async () => {
    if (queue.length === 0 || currentIndex === -1) return;
    const nextIndex = getNextTrackIndex();
    if (nextIndex === -1 || nextIndex === currentIndex) return;

    const nextTrack = queue[nextIndex];
    if (!nextTrack) return;

    try {
      if (preloadAudioRef.current.src !== nextTrack.url) {
        preloadAudioRef.current.src = nextTrack.url;
        preloadAudioRef.current.load();
        console.log(`[Pre-buffer] Prefetching: "${nextTrack.title}"`);
      }
    } catch (e) {
      console.warn('[Pre-buffer] Failed:', e);
    }
  }, [queue, currentIndex, getNextTrackIndex]);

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
    if (authorityMode === 'guest') return;
    if (queue.length === 0) return;

    const nextIndex = getNextTrackIndex();
    if (nextIndex !== -1) {
      const nextTrack = queue[nextIndex];
      setCurrentIndex(nextIndex);
      setCurrentTrack(nextTrack);
      loadAndPlayIndex(nextIndex);
    } else {
      setIsPlaying(false);
      // Automatically end live session if we reach the end of the playlist
      if (isLive) {
        setIsLive(false);
      }
    }
  }, [queue, getNextTrackIndex, loadAndPlayIndex, authorityMode, isLive, setIsLive]);

  const skipPrevious = useCallback(() => {
    if (authorityMode === 'guest') return;
    if (queue.length === 0 || currentIndex === -1) return;

    let prevIndex = currentIndex - 1;
    if (prevIndex < 0) {
      prevIndex = repeatMode === 'all' ? queue.length - 1 : 0;
    }

    const prevTrack = queue[prevIndex];
    if (prevTrack) {
      setCurrentIndex(prevIndex);
      setCurrentTrack(prevTrack);
      loadAndPlayIndex(prevIndex);
    }
  }, [queue, currentIndex, repeatMode, loadAndPlayIndex, authorityMode]);

  const playTrack = useCallback(async (track: Track) => {
    if (authorityMode === 'guest') return;
    if (!audioRef.current) return;

    let newQueue = [...queue];
    let newIndex = newQueue.findIndex(t => t.id === track.id);

    if (newIndex === -1) {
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
      console.warn("Autoplay block or load failure:", err);
    }
  }, [queue, currentIndex, loadTrackSource, authorityMode]);

  const playCollection = useCallback(async (tracks: Track[], startIndex: number = 0) => {
    if (authorityMode === 'guest') return;
    if (tracks.length === 0) return;

    const track = tracks[startIndex];
    setQueue(tracks);
    setCurrentIndex(startIndex);
    setCurrentTrack(track);
    await loadTrackSource(track);
    
    try {
      await audioRef.current.play();
      setIsPlaying(true);
    } catch (err) {
      console.warn("Autoplay block or load failure:", err);
    }
  }, [loadTrackSource, authorityMode]);

  const togglePlayPause = useCallback(() => {
    if (authorityMode === 'guest') return;
    if (!audioRef.current) return;
    
    if (!currentTrack && queue.length > 0) {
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
  }, [isPlaying, currentTrack, queue, authorityMode, playTrack]);

  const handleSeek = useCallback((seconds: number) => {
    if (authorityMode === 'guest') return;
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      setSeekCount(prev => prev + 1);
    }
  }, [authorityMode]);

  // Live Room: Publish Queue (Playlist) when changed
  useEffect(() => {
    if (!isLive || authorityMode !== 'local' || !userProfile?.pubkey) return;
    const roomId = userProfile.pubkey;
    nostrClient.publishStationPlaylist(queue, `${userProfile.name}'s Station`, roomId);
  }, [isLive, authorityMode, userProfile?.pubkey, queue, userProfile?.name]);

  // Live Room: Immediate Broadcast & Heartbeat for Playback State
  useEffect(() => {
    if (!isLive || authorityMode !== 'local' || !userProfile?.pubkey) return;
    const roomId = userProfile.pubkey;

    const broadcastState = () => {
      if (audioRef.current) {
        nostrClient.publishPlaybackState(
          currentTrack,
          audioRef.current.currentTime,
          isPlaying ? 'PLAYING' : 'PAUSED',
          roomId
        );
      }
    };

    // Immediate broadcast on state change
    broadcastState();

    // 30-second heartbeat using current state
    const interval = setInterval(broadcastState, 30000);
    return () => clearInterval(interval);
  }, [isLive, authorityMode, userProfile?.pubkey, currentTrack, isPlaying]);

  useEffect(() => {
    if (!isLive && isLive !== undefined && authorityMode === 'local' && userProfile?.pubkey) {
       // Optional: Notify network that we are no longer live? 
       // For now, let the 180s rule handle it.
    }
  }, [isLive]);

  // NIP-38 Status Broadcasting
  useEffect(() => {
    if (authorityMode === 'guest' || !userProfile?.pubkey || !audioRef.current) return;

    const statusKey = `${isPlaying}-${currentTrack?.id || 'none'}-${playbackSessionId}`;
    const currentDuration = audioRef.current.duration > 0 ? audioRef.current.duration : (currentTrack?.duration || 0);
    const durationSignificantChange = Math.abs(currentDuration - lastPublishedDurationRef.current) > 1;
    const seekOccurred = seekCount !== lastPublishedSeekCountRef.current;

    if (lastPublishedStatusRef.current === statusKey && !durationSignificantChange && !seekOccurred) return;

    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }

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
    }, 2000);

    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, [isPlaying, currentTrack, userProfile?.pubkey, seekCount, playbackSessionId, audioDuration, authorityMode]);

  // Audio element event listeners (Visualizer & Progress)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onPlay = () => {
      if (authorityMode === 'guest' && !isPlaying) {
        // If we are a guest and shouldn't be playing, force pause
        // (Prevents rogue autoplay resumes)
        audio.pause();
        return;
      }
      setIsPlaying(true);
      setPlaybackSessionId(s => s + 1);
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
        if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
          audioContextRef.current.resume();
        }
      } catch (e) {
        console.warn('[Playback] Visualizer failed (CORS):', e);
        analyzerNodeRef.current = null;
      }
    };

    const onPause = () => {
      if (authorityMode === 'local') setIsPlaying(false);
    };
    
    const onLoadedMetadata = () => setAudioDuration(audio.duration || 0);
    
    const onTimeUpdate = () => {
      if (authorityMode === 'guest') return; // Guests don't pre-buffer or trigger logic

      const dur = audio.duration || 0;
      if (dur > 0 && audio.currentTime > dur * 0.5 && !hasPreBufferedRef.current) {
        hasPreBufferedRef.current = true;
        preBufferNextTrack();
      }
    };
    
    const onEnded = () => {
      if (authorityMode === 'guest') {
        setIsPlaying(false);
        return; // Guests wait for the DJ to skip or sync
      }

      if (repeatMode === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        setIsPlaying(true);
      } else {
        skipNext();
      }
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
  }, [repeatMode, skipNext, preBufferNextTrack]);

  // MediaSession synchronization
  useEffect(() => {
    if (authorityMode === 'guest') return; // GUESTS DO NOT USE MEDIASESSION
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

      navigator.mediaSession.setActionHandler('play', () => audioRef.current?.play());
      navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
      navigator.mediaSession.setActionHandler('previoustrack', skipPrevious);
      navigator.mediaSession.setActionHandler('nexttrack', skipNext);
    } catch (e) {
      console.warn('[MediaSession] Error:', e);
    }

    return () => {
      if ('mediaSession' in navigator) {
        ['play', 'pause', 'previoustrack', 'nexttrack'].forEach(h => {
          try { navigator.mediaSession.setActionHandler(h as any, null); } catch (_) {}
        });
      }
    };
  }, [currentTrack, skipNext, skipPrevious]);

  const handleSelectTrackByIndex = useCallback((index: number) => {
    if (index >= 0 && index < queue.length) {
      setCurrentIndex(index);
      setCurrentTrack(queue[index]);
      loadAndPlayIndex(index);
    }
  }, [queue, loadAndPlayIndex]);

  const handleRemoveFromQueue = useCallback((index: number) => {
    const updated = [...queue];
    updated.splice(index, 1);
    setQueue(updated);

    if (index === currentIndex) {
      if (updated.length === 0) {
        setCurrentIndex(-1);
        setCurrentTrack(null);
        audioRef.current?.pause();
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
    if (currentTrack) {
      const newIndex = newQueue.findIndex(t => t.id === currentTrack.id);
      if (newIndex !== -1) setCurrentIndex(newIndex);
    }
    setQueue(newQueue);
  }, [currentTrack]);

  const handleAddToQueue = useCallback((tracks: Track | Track[]) => {
    const toAdd = Array.isArray(tracks) ? tracks : [tracks];
    setQueue(prev => {
      const newTracks = toAdd.filter(t => !prev.some(et => et.id === t.id));
      return newTracks.length === 0 ? prev : [...prev, ...newTracks];
    });
  }, []);

  const handlePlayNext = useCallback((track: Track) => {
    const newQueue = [...queue];
    const existingIdx = newQueue.findIndex(t => t.id === track.id);
    if (existingIdx !== -1) newQueue.splice(existingIdx, 1);
    const insertAt = currentIndex + 1;
    newQueue.splice(insertAt, 0, track);
    setQueue(newQueue);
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
  const handleVolumeChange = useCallback((volValue: number) => {
    setVolume(volValue);
    if (volValue > 0) setIsMuted(false);
  }, []);

  const syncPosition = useCallback((seconds: number, status: 'PLAYING' | 'PAUSED') => {
    if (authorityMode !== 'guest') return;
    if (audioRef.current) {
      const drift = Math.abs(audioRef.current.currentTime - seconds);
      if (drift > 5) {
        audioRef.current.currentTime = seconds;
      }
      if (status === 'PLAYING' && audioRef.current.paused) {
        audioRef.current.play().catch(() => {});
      } else if (status === 'PAUSED' && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    }
  }, [authorityMode]);

  const syncState = useCallback(async (newQueue: Track[], trackId: string | undefined, position: number, status: 'PLAYING' | 'PAUSED') => {
    if (authorityMode !== 'guest') return;
    
    // 1. Sync Queue if changed (deep compare IDs to avoid unnecessary updates)
    const currentQueueIds = queue.map(t => t.id).join(',');
    const newQueueIds = newQueue.map(t => t.id).join(',');
    
    if (newQueueIds !== currentQueueIds) {
      console.log('[Sync] Updating station queue');
      setQueue(newQueue);
    }

    // 2. Identify target track
    const targetTrack = newQueue.find(t => (t.sha256 || t.id) === trackId);
    
    if (targetTrack) {
      const isDifferentTrack = (targetTrack.sha256 || targetTrack.id) !== (currentTrack?.sha256 || currentTrack?.id);
      
      if (isDifferentTrack) {
        const idx = newQueue.findIndex(t => (t.sha256 || t.id) === trackId);
        console.log(`[Sync] Switching to track: "${targetTrack.title}" (Index ${idx})`);
        
        // Update indices immediately
        setCurrentIndex(idx);
        setCurrentTrack(targetTrack);
        
        // Load the source
        await loadTrackSource(targetTrack);
      }
    } else if (trackId && newQueue.length > 0) {
      console.warn(`[Sync] Target track ${trackId} not found in station queue.`);
    }

    // 3. Sync Playhead and Playback Status
    if (audioRef.current) {
      const audio = audioRef.current;
      const drift = Math.abs(audio.currentTime - position);
      
      // Force sync if drift > 5s
      if (drift > 5) {
        audio.currentTime = position;
      }
      
      if (status === 'PLAYING') {
        const attemptPlay = () => {
          audio.play().catch(err => {
            console.warn('[Sync] Playback failed or blocked by browser:', err);
          });
        };

        if (audio.paused) {
          // If we are still loading, wait for metadata before playing at the specific position
          if (audio.readyState < 1) {
            const onMetadata = () => {
              audio.currentTime = position;
              attemptPlay();
            };
            audio.addEventListener('loadedmetadata', onMetadata, { once: true });
          } else {
            attemptPlay();
          }
        }
        setIsPlaying(true);
      } else if (status === 'PAUSED') {
        if (!audio.paused) audio.pause();
        setIsPlaying(false);
      }
    }
  }, [authorityMode, queue, currentTrack, loadTrackSource]);

  return {
    currentTrack,
    isPlaying,
    volume,
    isMuted,
    audioDuration,
    repeatMode,
    shuffleMode,
    queue,
    currentIndex,
    showQueueDrawer,
    authorityMode,
    isLive,
    audioRef,
    analyzerNode: analyzerNodeRef.current,
    audioContext: audioContextRef.current,
    
    setCurrentTrack,
    setIsPlaying,
    setVolume,
    setIsMuted,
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
    syncPosition,
    syncState
  };
}
