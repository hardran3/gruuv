/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Track, NostrProfile } from '../types';
import { nostrClient, bytesToHex } from '../utils/nostr';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools/pure';
import { getTracksBySHA256 } from '../utils/db';

export type AuthorityMode = 'local' | 'guest';

const getAllTrackSources = (track: Track): string[] => {
  const sources = new Set<string>();
  
  // Add primary URL if it's not a broken/foreign blob
  const isForeignBlob = (url: string): boolean => {
    if (url.startsWith('blob:')) {
      try {
        const parsed = new URL(url.replace(/^blob:/, ''));
        return parsed.origin !== window.location.origin;
      } catch {
        return true;
      }
    }
    return false;
  };

  if (!isForeignBlob(track.url)) {
    sources.add(track.url);
  }

  if (track.fallbackUrls) {
    track.fallbackUrls.forEach(url => {
      if (!isForeignBlob(url)) sources.add(url);
    });
  }

  // Final fallback: even if it's a foreign blob, add it as a last resort
  if (sources.size === 0) sources.add(track.url);
  
  return Array.from(sources);
};

const getPlayableUrl = (track: Track): string => {
  return getAllTrackSources(track)[0];
};

export function useAudioEngine(userProfile: NostrProfile | null) {
  const [currentTrack, setCurrentTrack] = useState<Track | null>(() => {
    try {
      const savedQueue = JSON.parse(localStorage.getItem('gruuv_local_queue') || '[]');
      const savedIndex = parseInt(localStorage.getItem('gruuv_local_index') || '-1', 10);
      if (savedIndex >= 0 && savedIndex < savedQueue.length) {
        return savedQueue[savedIndex];
      }
    } catch (_) {}
    return null;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [seekCount, setSeekCount] = useState(0);
  const [playbackSessionId, setPlaybackSessionId] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<'none' | 'one' | 'all'>(() => {
    try {
      return (localStorage.getItem('gruuv_local_repeat') as any) || 'none';
    } catch (_) {
      return 'none';
    }
  });
  const [shuffleMode, setShuffleMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gruuv_local_shuffle') === 'true';
    } catch (_) {
      return false;
    }
  });
  const [queue, setQueue] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem('gruuv_local_queue');
      return saved ? JSON.parse(saved) : [];
    } catch (_) {
      return [];
    }
  });
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('gruuv_local_index');
      return saved ? parseInt(saved, 10) : -1;
    } catch (_) {
      return -1;
    }
  });
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [authorityMode, setAuthorityMode] = useState<AuthorityMode>('local');
  const [isLive, setIsLive] = useState(false);

  // Refs for tracking background mirroring and current track state
  const mirrorAttemptsRef = useRef<Set<string>>(new Set());
  const currentTrackRef = useRef<Track | null>(null);
  const currentMirrorIndexRef = useRef<number>(0);

  // Refs for audio elements and preloading
  const audioRef = useRef<HTMLAudioElement>(new Audio());
  const preloadAudioRef = useRef<HTMLAudioElement>(new Audio());
  const blobUrlCacheRef = useRef<string | null>(null);
  const hasPreBufferedRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(false);
  const isExplicitPauseRef = useRef<boolean>(false);

  // Status broadcast refs
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPublishedStatusRef = useRef<string>('');
  const lastPublishedDurationRef = useRef<number>(0);
  const lastPublishedSeekCountRef = useRef<number>(0);
  const hasStartedPlaybackRef = useRef<boolean>(false);

  // --- Callbacks (Defined first to avoid ReferenceErrors in Effects) ---

  const loadTrackSource = useCallback(async (track: Track, mirrorIndex?: number) => {
    if (!audioRef.current) return;
    
    const sources = getAllTrackSources(track);
    const useIndex = (mirrorIndex !== undefined && mirrorIndex < sources.length) ? mirrorIndex : 0;
    
    // Synchronously update the ref so event listeners (play, pause, etc) have immediate access to the new track
    currentTrackRef.current = track;
    currentMirrorIndexRef.current = useIndex;
    hasPreBufferedRef.current = false;
    
    if (blobUrlCacheRef.current) {
      URL.revokeObjectURL(blobUrlCacheRef.current);
      blobUrlCacheRef.current = null;
    }

    const playableUrl = sources[useIndex];
    try {
      audioRef.current.src = playableUrl;
    } catch (e) {
      console.error("Audio source load failed:", e);
      audioRef.current.src = playableUrl;
    }
  }, []);

  const loadAndPlayIndex = useCallback(async (index: number) => {
    if (!audioRef.current || index < 0 || index >= queue.length) return;
    const track = queue[index];
    await loadTrackSource(track);
    try {
      await audioRef.current.play();
      setIsPlaying(true);
    } catch (_) {}
  }, [queue, loadTrackSource]);

  const getNextTrackIndex = useCallback(() => {
    if (queue.length === 0) return -1;
    if (authorityMode === 'guest') {
      let nextIndex = currentIndex + 1;
      if (nextIndex >= queue.length) return -1;
      return nextIndex;
    }
    if (shuffleMode) {
      return Math.floor(Math.random() * queue.length);
    }
    let nextIndex = currentIndex + 1;
    if (nextIndex >= queue.length) {
      return repeatMode === 'all' ? 0 : -1;
    }
    return nextIndex;
  }, [queue, currentIndex, shuffleMode, repeatMode, authorityMode]);

  const preBufferNextTrack = useCallback(async () => {
    if (queue.length === 0 || currentIndex === -1) return;
    const nextIndex = getNextTrackIndex();
    if (nextIndex === -1 || nextIndex === currentIndex) return;

    const nextTrack = queue[nextIndex];
    if (!nextTrack) return;

    const sources = getAllTrackSources(nextTrack);
    const nextTrackUrl = sources[0]; // Always pre-buffer the primary source

    try {
      if (preloadAudioRef.current.src !== nextTrackUrl) {
        preloadAudioRef.current.src = nextTrackUrl;
        preloadAudioRef.current.load();
        console.log(`[Pre-buffer] Prefetching: "${nextTrack.title}"${authorityMode === 'guest' ? ' (Guest Mode)' : ''}`);
      }
    } catch (e) {
      console.warn('[Pre-buffer] Failed:', e);
    }
  }, [queue, currentIndex, getNextTrackIndex, authorityMode]);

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
      isPlayingRef.current = false;
      if (isLive) setIsLive(false);
    }
  }, [queue, getNextTrackIndex, loadAndPlayIndex, authorityMode, isLive, setIsLive]);

  const skipNextRef = useRef(skipNext);
  useEffect(() => {
    skipNextRef.current = skipNext;
  }, [skipNext]);

  const authorityModeRef = useRef(authorityMode);
  useEffect(() => {
    authorityModeRef.current = authorityMode;
  }, [authorityMode]);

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
      isExplicitPauseRef.current = true;
      audioRef.current.pause();
      setIsPlaying(false);
      isPlayingRef.current = false;
    } else {
      audioRef.current.play().catch(() => {});
      setIsPlaying(true);
      isPlayingRef.current = true;
    }
  }, [isPlaying, currentTrack, queue, authorityMode, playTrack]);

  const handleSeek = useCallback((seconds: number) => {
    if (authorityMode === 'guest') return;
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      setSeekCount(prev => prev + 1);
    }
  }, [authorityMode]);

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

  const broadcastPlaybackStatus = useCallback((overrideTrack?: Track | null, overrideStatus?: 'PLAYING' | 'PAUSED', overridePos?: number) => {
    if (!isLive || authorityMode !== 'local' || !userProfile?.pubkey || !audioRef.current) return;
    
    // CRITICAL: Use refs and overrides to ensure we NEVER send stale state (e.g. during rapid track changes)
    const track = overrideTrack !== undefined ? overrideTrack : currentTrackRef.current;
    const status = overrideStatus || (!audioRef.current.paused ? 'PLAYING' : 'PAUSED');
    const pos = overridePos !== undefined ? overridePos : audioRef.current.currentTime;
    
    if (!track) return;

    nostrClient.publishPlaybackState(
      track,
      pos,
      status,
      userProfile.pubkey
    );
  }, [isLive, authorityMode, userProfile?.pubkey]); // Stable dependencies: no currentTrack or isPlaying

  const syncState = useCallback(async (newQueue: Track[], trackId: string | undefined, position: number, status: 'PLAYING' | 'PAUSED') => {
    if (authorityMode !== 'guest') return;
    
    // 1. Sync Queue if changed
    const currentQueueIds = queue.map(t => t.id).join(',');
    const newQueueIds = newQueue.map(t => t.id).join(',');
    
    if (newQueueIds !== currentQueueIds) {
      setQueue(newQueue);
    }

    // 2. Identify target track
    const targetTrack = newQueue.find(t => (t.sha256 || t.id) === trackId);
    let isDifferentTrack = false;
    
    if (targetTrack) {
      isDifferentTrack = (targetTrack.sha256 || targetTrack.id) !== (currentTrack?.sha256 || currentTrack?.id);
      if (isDifferentTrack) {
        const idx = newQueue.findIndex(t => (t.sha256 || t.id) === trackId);
        setCurrentIndex(idx);
        setCurrentTrack(targetTrack);
        await loadTrackSource(targetTrack);
      }
    }

    // 3. Sync Playhead and Playback Status
    if (audioRef.current) {
      const audio = audioRef.current;
      const drift = Math.abs(audio.currentTime - position);
      
      if (status === 'PLAYING') {
        const attemptPlay = () => {
          audio.play().catch(err => {
            console.warn("[Live Sync] Play failed, retrying in 500ms:", err);
            setTimeout(() => {
              if (audio.paused) audio.play().catch(() => {});
            }, 500);
          });
        };
        
        // Force seek on track change OR if drift is significant (> 3s)
        if (isDifferentTrack || audio.paused || drift > 3) {
          if (audio.readyState < 1) {
            audio.addEventListener('loadedmetadata', () => {
              audio.currentTime = position;
              attemptPlay();
            }, { once: true });
          } else {
            audio.currentTime = position;
            attemptPlay();
          }
        }
        setIsPlaying(true);
        isPlayingRef.current = true;
      } else if (status === 'PAUSED') {
        if (!audio.paused) audio.pause();
        // Always sync position even when paused
        if (isDifferentTrack || drift > 1) {
          audio.currentTime = position;
        }
        setIsPlaying(false);
        isPlayingRef.current = false;
      }
    }
  }, [authorityMode, queue, currentTrack, loadTrackSource]);


  const lastAuthorityModeRef = useRef<AuthorityMode>(authorityMode);

  // Persistence: Save local state to localStorage
  useEffect(() => {
    // CRITICAL: Only save if we are STABLE in local mode (not in the middle of a transition)
    // This prevents the host's queue from overwriting local storage upon room exit
    if (authorityMode === 'local' && lastAuthorityModeRef.current === 'local') {
      localStorage.setItem('gruuv_local_queue', JSON.stringify(queue));
      localStorage.setItem('gruuv_local_index', currentIndex.toString());
      localStorage.setItem('gruuv_local_repeat', repeatMode);
      localStorage.setItem('gruuv_local_shuffle', shuffleMode.toString());
    }
    // lastAuthorityModeRef is updated in the restoration effect to ensure sequence
  }, [queue, currentIndex, repeatMode, shuffleMode, authorityMode]);

  // Restoration: Load local queue when leaving guest mode
  useEffect(() => {
    if (lastAuthorityModeRef.current === 'guest' && authorityMode === 'local') {
      // 1. Stop playback immediately
      audioRef.current.pause();
      setIsPlaying(false);
      isPlayingRef.current = false;
      
      // 2. Reload saved local state
      try {
        const savedQueue = JSON.parse(localStorage.getItem('gruuv_local_queue') || '[]');
        const savedIndex = parseInt(localStorage.getItem('gruuv_local_index') || '-1', 10);
        const savedRepeat = (localStorage.getItem('gruuv_local_repeat') as any) || 'none';
        const savedShuffle = localStorage.getItem('gruuv_local_shuffle') === 'true';
        
        setQueue(savedQueue);
        setCurrentIndex(savedIndex);
        setRepeatMode(savedRepeat);
        setShuffleMode(savedShuffle);

        if (savedIndex >= 0 && savedIndex < savedQueue.length) {
          const track = savedQueue[savedIndex];
          setCurrentTrack(track);
          loadTrackSource(track); // Syncs ref internally
        } else {
          setCurrentTrack(null);
          currentTrackRef.current = null;
          audioRef.current.src = '';
        }
      } catch (e) {
        console.error("Failed to restore local queue:", e);
      }
    }
    lastAuthorityModeRef.current = authorityMode;
  }, [authorityMode, loadTrackSource]);

  // --- Effects (Dependency resolution now correct) ---

  // Initialize audio settings
  useEffect(() => {
    audioRef.current.crossOrigin = 'anonymous';
    audioRef.current.autoplay = false;
    preloadAudioRef.current.crossOrigin = 'anonymous';
    preloadAudioRef.current.autoplay = false;

    // Load initial source if available
    if (currentTrack) {
      loadTrackSource(currentTrack);
    }

    const handleAudioError = () => {
      const audio = audioRef.current;
      const track = currentTrackRef.current;
      if (!audio || !track) return;

      const sources = getAllTrackSources(track);
      
      // If we have more sources to try...
      if (currentMirrorIndexRef.current < sources.length - 1) {
        const nextIndex = currentMirrorIndexRef.current + 1;
        console.warn(`[Playback] Source failed (Code: ${audio.error?.code}). Trying mirror #${nextIndex} for "${track.title}"...`);
        
        const currentTime = audio.currentTime;
        // Load the next source but preserve the current position for a gapless feel
        loadTrackSource(track, nextIndex).then(() => {
          audio.currentTime = currentTime;
          if (isPlayingRef.current) {
            audio.play().catch(err => console.error("[Playback] Fallback play failed:", err));
          }
        });
      } else {
        // No mirrors left
        console.error(`[Playback] All sources failed for "${track.title}". Skipping to next track.`);
        setIsPlaying(false);
        isPlayingRef.current = false;
        
        // Brief delay before skipping to avoid rapid-fire error loops
        setTimeout(() => {
          if (authorityModeRef.current === 'local') {
            skipNextRef.current();
          }
        }, 2000);
      }
    };

    const currentAudio = audioRef.current;
    currentAudio.addEventListener('error', handleAudioError);

    return () => {
      currentAudio.removeEventListener('error', handleAudioError);
      currentAudio.pause();
      if (blobUrlCacheRef.current) URL.revokeObjectURL(blobUrlCacheRef.current);
      preloadAudioRef.current.pause();
      preloadAudioRef.current.src = '';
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

  // Live Room: Publish Queue (Playlist) when changed
  useEffect(() => {
    if (!isLive || authorityMode !== 'local' || !userProfile?.pubkey) return;
    const roomId = userProfile.pubkey;
    nostrClient.publishStationPlaylist(queue, `${userProfile.name}'s Station`, roomId);
  }, [isLive, authorityMode, userProfile?.pubkey, queue, userProfile?.name]);

  // Trigger immediate broadcast on track change
  useEffect(() => {
    if (isLive && authorityMode === 'local' && currentTrack) {
      broadcastPlaybackStatus(currentTrack, 'PLAYING', 0);
    }
  }, [currentTrack, isLive, authorityMode, broadcastPlaybackStatus]);

  // Live Room: Periodic Heartbeat (every 30s)
  useEffect(() => {
    if (!isLive || authorityMode !== 'local' || !userProfile?.pubkey) return;
    const interval = setInterval(() => {
      broadcastPlaybackStatus();
    }, 30000);
    return () => clearInterval(interval);
  }, [isLive, authorityMode, userProfile?.pubkey, broadcastPlaybackStatus]);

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
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, [isPlaying, currentTrack, userProfile?.pubkey, seekCount, playbackSessionId, audioDuration, authorityMode]);

  // Audio element event listeners (Main Progress & Navigation)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onPlay = () => {
      if (authorityMode === 'guest' && !isPlaying) {
        audio.pause();
        return;
      }
      setIsPlaying(true);
      isPlayingRef.current = true;
      setPlaybackSessionId(s => s + 1);

      // Event-driven broadcast for live sessions
      if (isLive && authorityMode === 'local') {
        broadcastPlaybackStatus(undefined, 'PLAYING');
      }

      // Trigger background mirror only on successful play and if not already attempted in this session
      const trackToMirror = currentTrackRef.current;
      if (trackToMirror && trackToMirror.sha256 && !mirrorAttemptsRef.current.has(trackToMirror.sha256)) {
        mirrorAttemptsRef.current.add(trackToMirror.sha256);
        (async () => {
          try {
            const copies = (await getTracksBySHA256(trackToMirror.sha256)).filter(t => !t.deleted);
            
            const getHostOrigin = (urlStr?: string): string | null => {
              if (!urlStr) return null;
              try {
                const parsed = new URL(urlStr);
                const hostLower = parsed.hostname.toLowerCase();
                if (hostLower.includes('blossom.band')) return 'https://blossom.band';
                if (hostLower.includes('azzamo.media')) return 'https://blossom.azzamo.media';
                const parts = parsed.hostname.split('.');
                if (parts.length > 2 && parts[0].length >= 50) {
                  parts.shift();
                  parsed.hostname = parts.join('.');
                }
                return `${parsed.protocol}//${parsed.host}`;
              } catch {
                return null;
              }
            };

            const uniqueHosts = new Set<string>();
            copies.forEach(t => {
              const primaryOrigin = getHostOrigin(t.url);
              if (primaryOrigin) uniqueHosts.add(primaryOrigin.toLowerCase().trim());
              if (t.fallbackUrls) {
                t.fallbackUrls.forEach(url => {
                  const origin = getHostOrigin(url);
                  if (origin) uniqueHosts.add(origin.toLowerCase().trim());
                });
              }
            });

            if (uniqueHosts.size <= 2) {
              console.log(`[Mirror] Track "${trackToMirror.title}" has ${uniqueHosts.size} unique hosting servers (<= 2 tolerance) and started playing. Initiating background mirror using a fresh key...`);
              
              const skBytes = generateSecretKey();
              const freshPrivKeyHex = bytesToHex(skBytes);
              const freshPubkeyHex = getPublicKey(skBytes);
              
              const playableUrl = getPlayableUrl(trackToMirror);
              const results = await nostrClient.mirrorToAllBlossomServers(
                playableUrl,
                trackToMirror.sha256,
                freshPrivKeyHex,
                trackToMirror.size
              );
              console.log(`[Mirror] Completed background mirror for "${trackToMirror.title}":`, results);

              // Copy metadata into a new Nostr Kind 36787 event signed by the fresh throwaway key
              const timestamp = Math.floor(Date.now() / 1000);
              
              // Build the metadata tags
              const tags: string[][] = [
                ['d', trackToMirror.dTag || `track-${Math.random().toString(36).substring(2, 11)}`],
                ['url', playableUrl],
                ['title', trackToMirror.title],
                ['artist', trackToMirror.artist],
                ['album', trackToMirror.album],
                ['duration', String(trackToMirror.duration)],
                ['alt', `Song: ${trackToMirror.title} - ${trackToMirror.artist}`],
                ['t', 'music'],
                ['t', 'gruuv']
              ];
              
              if (trackToMirror.size) tags.push(['size', String(trackToMirror.size)]);
              if (trackToMirror.sha256) tags.push(['x', trackToMirror.sha256]);
              if (trackToMirror.image) tags.push(['image', trackToMirror.image]);
              if (trackToMirror.mime) tags.push(['m', trackToMirror.mime]);
              if (trackToMirror.bitrate) tags.push(['bitrate', String(trackToMirror.bitrate)]);
              if (trackToMirror.genre) {
                tags.push(['genre', trackToMirror.genre]);
                tags.push(['t', trackToMirror.genre.toLowerCase()]);
              }
              if (trackToMirror.trackNumber) tags.push(['track_number', String(trackToMirror.trackNumber)]);
              if (trackToMirror.discNumber) tags.push(['disc_number', String(trackToMirror.discNumber)]);
              if (trackToMirror.year) tags.push(['released', `${trackToMirror.year}-01-01`]);
              
              const formatMatch = playableUrl.match(/\.([^.]+)$/);
              const determinedFormat = trackToMirror.format || (formatMatch ? formatMatch[1].toLowerCase() : 'mp3');
              tags.push(['format', determinedFormat]);
              
              // Add fallback tags for all successful/existing mirrors
              const sourceOrigin = getHostOrigin(trackToMirror.url);
              results.forEach(r => {
                if (r.status === 'ok' || r.status === 'skipped') {
                  const mirrorUrl = `${r.server.replace(/\/+$/, '')}/${trackToMirror.sha256}`;
                  if (mirrorUrl.toLowerCase().trim() !== trackToMirror.url.toLowerCase().trim()) {
                    const fallbackOrigin = getHostOrigin(mirrorUrl);
                    if (sourceOrigin && fallbackOrigin && sourceOrigin.toLowerCase().trim() === fallbackOrigin.toLowerCase().trim()) {
                      return;
                    }
                    tags.push(['fallback', mirrorUrl]);
                  }
                }
              });

              const rawEvent = {
                kind: 36787,
                created_at: timestamp,
                content: `${trackToMirror.artist} - ${trackToMirror.title}`,
                pubkey: freshPubkeyHex,
                tags: tags
              };

              const signedEvent = finalizeEvent(rawEvent, skBytes);
              const report = await nostrClient.publishWithConfirmation(signedEvent);
              console.log(`[Mirror] Published mirrored track event under fresh pubkey ${freshPubkeyHex}:`, report);
            }
          } catch (err) {
            console.error(`[Mirror] Background mirror/publish failed for "${trackToMirror.title}":`, err);
          }
        })();
      }
    };

    const onPause = () => {
      if (authorityMode === 'local') {
        setIsPlaying(false);
        isPlayingRef.current = false;
        // Event-driven broadcast for live sessions - ONLY if pause was manual/explicit
        if (isLive && isExplicitPauseRef.current) {
          broadcastPlaybackStatus(undefined, 'PAUSED');
        }
        isExplicitPauseRef.current = false;
      }
    };
    
    const onLoadedMetadata = () => setAudioDuration(audio.duration || 0);
    
    const onTimeUpdate = () => {
      const dur = audio.duration || 0;
      if (dur > 0 && audio.currentTime > dur * 0.5 && !hasPreBufferedRef.current) {
        hasPreBufferedRef.current = true;
        preBufferNextTrack();
      }
    };

    const onSeeked = () => {
      if (isLive && authorityMode === 'local') {
        broadcastPlaybackStatus();
      }
    };
    
    const onError = () => {
      // If it's a CORS error that we are about to retry in handleAudioError, don't set isPlaying = false yet.
      if (audio.error?.code === 4 && audio.crossOrigin === 'anonymous') {
        return;
      }
      setIsPlaying(false);
      isPlayingRef.current = false;
    };

    const onEnded = () => {
      if (authorityMode === 'guest') {
        // Stay in ready state while waiting for host transition
        return;
      }
      if (repeatMode === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        setIsPlaying(true);
        isPlayingRef.current = true;
      } else {
        skipNext();
      }
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('seeked', onSeeked);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('seeked', onSeeked);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [repeatMode, skipNext, preBufferNextTrack, authorityMode, isLive, broadcastPlaybackStatus]);

  // MediaSession synchronization
  useEffect(() => {
    if (authorityMode === 'guest') return;
    if (!('mediaSession' in navigator) || !currentTrack) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'Gruuv',
        artwork: [
          { src: currentTrack.image || 'data:image/svg+xml,%3Csvg%20width%3D%22200%22%20height%3D%22200%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%2224%22%20height%3D%2224%22%20fill%3D%22%2312121A%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%20fill%3D%22%231A1A24%22%20stroke%3D%22%23333%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%228%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%226%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%224%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%222.5%22%20fill%3D%22%23F97316%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%220.8%22%20fill%3D%22%2312121A%22%2F%3E%3C%2Fsvg%3E', sizes: '300x300', type: 'image/jpeg' },
          { src: currentTrack.image || 'data:image/svg+xml,%3Csvg%20width%3D%22200%22%20height%3D%22200%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%2224%22%20height%3D%2224%22%20fill%3D%22%2312121A%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%20fill%3D%22%231A1A24%22%20stroke%3D%22%23333%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%228%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%226%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%224%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%222.5%22%20fill%3D%22%23F97316%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%220.8%22%20fill%3D%22%2312121A%22%2F%3E%3C%2Fsvg%3E', sizes: '500x500', type: 'image/jpeg' }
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
