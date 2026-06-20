import React, { useState, useCallback } from 'react';
import { Track, UploadQueueItem } from '../../types';

interface UseUploadDedupParams {
  setQueue: React.Dispatch<React.SetStateAction<UploadQueueItem[]>>;
}

export function useUploadDedup({ setQueue }: UseUploadDedupParams) {
  const [showDedupModal, setShowDedupModal] = useState(false);
  const [metadataMatches, setMetadataMatches] = useState<Map<string, Track>>(new Map());
  const [selectedMatches, setSelectedMatches] = useState<Set<string>>(new Set());

  const handleApplyDedup = useCallback(() => {
    setQueue(prev => prev.map(item => {
      if (selectedMatches.has(item.id) && metadataMatches.has(item.id)) {
        return {
          ...item,
          status: 'cloning',
          message: 'Reusing network version'
        };
      }
      return item;
    }));
    setShowDedupModal(false);
  }, [selectedMatches, metadataMatches, setQueue]);

  return {
    showDedupModal,
    setShowDedupModal,
    metadataMatches,
    setMetadataMatches,
    selectedMatches,
    setSelectedMatches,
    handleApplyDedup
  };
}
