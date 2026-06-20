import { useState, useCallback } from 'react';

export type AuthorityMode = 'local' | 'guest';

export function usePlaybackControls() {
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
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [authorityMode, setAuthorityMode] = useState<AuthorityMode>('local');
  const [isLive, setIsLive] = useState(false);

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

  return {
    isPlaying,
    setIsPlaying,
    volume,
    setVolume,
    isMuted,
    setIsMuted,
    seekCount,
    setSeekCount,
    playbackSessionId,
    setPlaybackSessionId,
    audioDuration,
    setAudioDuration,
    repeatMode,
    setRepeatMode,
    shuffleMode,
    setShuffleMode,
    showQueueDrawer,
    setShowQueueDrawer,
    authorityMode,
    setAuthorityMode,
    isLive,
    setIsLive,

    handleToggleMute,
    handleToggleRepeat,
    handleToggleShuffle,
    handleToggleQueue,
    handleVolumeChange,
  };
}
