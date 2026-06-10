/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { Track, NostrProfile } from '../types';

interface HeaderStatsProps {
  tracks: Track[];
  isScanning: boolean;
  activeTab: string;
  viewingPubkey: string | null;
  userProfile: NostrProfile | null;
  libraryMode: 'personal' | 'community';
  communityPubkeys: string[];
}

export function useHeaderStats({
  tracks,
  isScanning,
  activeTab,
  viewingPubkey,
  userProfile,
  libraryMode,
  communityPubkeys
}: HeaderStatsProps) {
  const [stats, setStats] = useState({
    label: '',
    numTracks: 0,
    durationStr: '0m',
    uniqueArtists: 0,
    sizeStr: '0 MB'
  });
  const lastStatsUpdateRef = useRef<number>(0);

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

    setStats({
      label: isLibrary ? 'Library Size' : 'Network Size',
      numTracks,
      durationStr,
      uniqueArtists,
      sizeStr
    });
    lastStatsUpdateRef.current = now;
  }, [tracks, isScanning, activeTab, viewingPubkey, userProfile?.pubkey, libraryMode, communityPubkeys]);

  return stats;
}
