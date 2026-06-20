import { useState, useCallback } from 'react';
import { Track } from '../../types';

export function useQueueManager() {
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

  const handleAddToQueue = useCallback((tracks: Track | Track[]) => {
    const toAdd = Array.isArray(tracks) ? tracks : [tracks];
    setQueue(prev => {
      const newTracks = toAdd.filter(t => !prev.some(et => et.id === t.id));
      return newTracks.length === 0 ? prev : [...prev, ...newTracks];
    });
  }, []);

  const handlePlayNext = useCallback((track: Track) => {
    setQueue(prev => {
      const newQueue = [...prev];
      const existingIdx = newQueue.findIndex(t => t.id === track.id);
      if (existingIdx !== -1) newQueue.splice(existingIdx, 1);
      const insertAt = currentIndex + 1;
      newQueue.splice(insertAt, 0, track);
      
      if (existingIdx !== -1 && existingIdx < currentIndex) {
        setCurrentIndex(currentIndex - 1);
      }
      return newQueue;
    });
  }, [currentIndex]);

  const handleRemoveFromQueue = useCallback((index: number, onCurrentTrackChanged: (newIdx: number, newTrack: Track | null) => void) => {
    const updated = [...queue];
    updated.splice(index, 1);
    setQueue(updated);

    if (index === currentIndex) {
      if (updated.length === 0) {
        setCurrentIndex(-1);
        setCurrentTrack(null);
        onCurrentTrackChanged(-1, null);
      } else {
        const nextIdx = index >= updated.length ? updated.length - 1 : index;
        setCurrentIndex(nextIdx);
        const nextTrack = updated[nextIdx];
        setCurrentTrack(nextTrack);
        onCurrentTrackChanged(nextIdx, nextTrack);
      }
    } else if (index < currentIndex) {
      setCurrentIndex(currentIndex - 1);
    }
  }, [queue, currentIndex]);

  const handleReorderQueue = useCallback((newQueue: Track[]) => {
    if (currentTrack) {
      const newIndex = newQueue.findIndex(t => t.id === currentTrack.id);
      if (newIndex !== -1) setCurrentIndex(newIndex);
    }
    setQueue(newQueue);
  }, [currentTrack]);

  const clearQueue = useCallback(() => {
    setQueue([]);
    setCurrentIndex(-1);
    setCurrentTrack(null);
  }, []);

  return {
    queue,
    currentIndex,
    currentTrack,
    setQueue,
    setCurrentIndex,
    setCurrentTrack,
    handleAddToQueue,
    handlePlayNext,
    handleRemoveFromQueue,
    handleReorderQueue,
    clearQueue
  };
}
