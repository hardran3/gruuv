/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback } from 'react';
import { Track, NostrProfile, AlbumGroup } from '../types';
import { nostrClient } from '../utils/nostr';
import { saveTrack } from '../utils/db';
import { mergeTrackBatches, normalizeFormat, AlbumGroup as GroupingAlbumGroup } from '../utils/grouping';
import { getTrackBySHA256AndPubkey } from '../utils/db';

interface UseLibraryHandlersParams {
  userProfile: NostrProfile | null;
  tracks: Track[];
  albums: AlbumGroup[];
  conversionWorkerRef: React.RefObject<Worker | null>;
  connectionSettings: any;
  setTracks: (fn: (prev: Track[]) => Track[]) => void;
  setShowLoginModal: (show: boolean) => void;
  setAlbumMetadataModal: (album: AlbumGroup | null) => void;
  setTrackMetadataModal: (track: Track | null) => void;
  setActiveTasks: (fn: (prev: any[]) => any[]) => void;
  updateTask: (id: string, updates: any) => void;
  completeTask: (id: string, message?: string) => void;
  failTask: (id: string, message?: string) => void;
  upsertTrack: (track: Track, prev: Track[], pubkey: string | undefined) => Track[];
}

export function useLibraryHandlers({
  userProfile,
  tracks,
  albums,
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
}: UseLibraryHandlersParams) {

  const handleShowTrackInfo = useCallback((track: Track) => {
    setTrackMetadataModal(track);
  }, [setTrackMetadataModal]);

  const handleShowAlbumInfo = useCallback((name: string, artist: string, exactTracks?: Track[]) => {
    const album = albums.find(g => g.name === name && g.artist === artist);
    if (album) {
      setAlbumMetadataModal(album);
    } else if (exactTracks && exactTracks.length > 0) {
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
  }, [albums, setAlbumMetadataModal]);

  const handleCloneTrack = useCallback(async (track: Track) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const taskId = `import-track-${track.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, { id: taskId, type: 'import', label: `Importing "${track.title}"`, progress: 10, status: 'working' }]);
    try {
      const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
      setTracks(prev => upsertTrack(clonedTrack, prev, userProfile.pubkey));
      saveTrack(clonedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache cloned track:', err));
      completeTask(taskId, `Imported "${track.title}"`);
    } catch (err) {
      console.error("Failed to clone track", err);
      failTask(taskId, `Failed to import "${track.title}"`);
    }
  }, [userProfile, completeTask, failTask, setTracks, setShowLoginModal, setActiveTasks, upsertTrack]);

  const handleCloneAlbum = useCallback(async (albumTracks: Track[], albumName: string) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const tracksToClone = albumTracks.filter(t => t.pubkey !== userProfile.pubkey);
    if (tracksToClone.length === 0) return;

    const taskId = `import-album-${albumName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, { id: taskId, type: 'import', label: `Importing Album: ${albumName}`, progress: 0, status: 'working' }]);

    let successCount = 0, failCount = 0;
    const clonedBatch: Track[] = [];
    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          await saveTrack(clonedTrack, userProfile.pubkey);
          clonedBatch.push(clonedTrack);
          successCount++;
          updateTask(taskId, { progress: ((i + 1) / tracksToClone.length) * 100 });
          await nostrClient.sleep(1500);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }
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
  }, [userProfile, updateTask, completeTask, failTask, setTracks, setShowLoginModal, setActiveTasks]);

  const handleCloneArtist = useCallback(async (artistTracks: Track[], artistName: string) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const tracksToClone = artistTracks.filter(t => t.pubkey !== userProfile.pubkey);
    if (tracksToClone.length === 0) return;

    const taskId = `import-artist-${artistName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, { id: taskId, type: 'import', label: `Importing Artist: ${artistName}`, progress: 0, status: 'working' }]);

    let successCount = 0, failCount = 0;
    const clonedBatch: Track[] = [];
    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          await saveTrack(clonedTrack, userProfile.pubkey);
          clonedBatch.push(clonedTrack);
          successCount++;
          updateTask(taskId, { progress: ((i + 1) / tracksToClone.length) * 100 });
          await nostrClient.sleep(1500);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }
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
  }, [userProfile, updateTask, completeTask, failTask, setTracks, setShowLoginModal, setActiveTasks]);

  const handleRemoveFromLibrary = useCallback(async (track: Track) => {
    if (!userProfile) return;
    try {
      const deletedTrack = await nostrClient.softDeleteTrack(track);
      setTracks(prev => upsertTrack(deletedTrack, prev, userProfile.pubkey));
      saveTrack(deletedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache deleted track tombstone:', err));
    } catch (err) {
      console.error('Failed to remove track from library:', err);
      alert('Failed to remove track from library.');
    }
  }, [userProfile, setTracks, upsertTrack]);

  const handleBroadcastTrack = useCallback(async (track: Track) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const taskId = `broadcast-track-${track.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, { id: taskId, type: 'broadcast', label: `Broadcasting: ${track.title}`, progress: 20, status: 'working' }]);
    try {
      const report = await nostrClient.broadcastExistingTrack(track, userProfile);
      if (report) {
        const successCount = report.results.filter(r => r.status === 'ok').length;
        setTracks(prev => prev.map(t => t.id === track.id ? { ...t, lastPublishReport: report } : t));
        completeTask(taskId, `Broadcast complete! (${successCount} relays)`);
      } else {
        failTask(taskId, `Relays rejected broadcast for "${track.title}"`);
      }
    } catch (err) {
      console.error('Failed to broadcast track:', err);
      failTask(taskId, `Failed to broadcast track to network.`);
    }
  }, [userProfile, setTracks, setShowLoginModal, setActiveTasks, completeTask, failTask]);

  const handleBroadcastAlbum = useCallback(async (albumName: string, albumArtist: string) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const albumTracks = tracks.filter(t => !t.deleted && t.album === albumName && t.artist === albumArtist && t.pubkey === userProfile.pubkey);
    if (albumTracks.length === 0) return;

    const taskId = `broadcast-album-${albumName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, { id: taskId, type: 'broadcast', label: `Broadcasting Album: ${albumName}`, progress: 0, status: 'working' }]);

    let successCount = 0;
    try {
      for (let i = 0; i < albumTracks.length; i++) {
        const track = albumTracks[i];
        try {
          const report = await nostrClient.broadcastExistingTrack(track, userProfile);
          if (report && report.results.some(r => r.status === 'ok')) successCount++;
          updateTask(taskId, { progress: ((i + 1) / albumTracks.length) * 100 });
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
  }, [userProfile, tracks, updateTask, completeTask, failTask, setShowLoginModal, setActiveTasks]);

  const handleLikeTrack = useCallback(async (trackId: string) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const track = tracks.find(t => t.id === trackId);
    if (!track || track.userLiked) return;

    // Optimistic Update
    setTracks(prev => prev.map(t => t.id === trackId ? { ...t, likesCount: t.likesCount + 1, userLiked: true } : t));

    (async () => {
      try {
        const likedCounts = await nostrClient.likeTrack(track);
        setTracks(prev => {
          const updated = prev.map(t => t.id === trackId ? {
            ...t, likesCount: likedCounts, userLiked: true, likedEventIds: track.likedEventIds || t.likedEventIds
          } : t);
          const updatedTrack = updated.find(t => t.id === trackId);
          if (updatedTrack) {
            setTimeout(() => saveTrack(updatedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache liked track:', err)), 0);
          }
          return updated;
        });
      } catch (err) {
        console.error('Failed to publish like to relays:', err);
        // Revert optimistic update
        setTracks(prev => prev.map(t => t.id === trackId ? { ...t, likesCount: Math.max(0, t.likesCount - 1), userLiked: false } : t));
      }
    })();
  }, [userProfile, tracks, setTracks, setShowLoginModal]);

  const handlePinTrack = useCallback((track: Track) => {
    if (!userProfile?.pubkey) { setShowLoginModal(true); return; }
    const current = nostrClient.getMusicalProfile || {
      pubkey: userProfile.pubkey, pinnedTracks: [], pinnedAlbums: [], pinnedArtists: [], pinnedPlaylists: []
    };
    const trackId = track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id;
    const isPinned = current.pinnedTracks.includes(trackId);
    nostrClient.publishMusicalProfile({
      ...current,
      pinnedTracks: isPinned ? current.pinnedTracks.filter(id => id !== trackId) : [...current.pinnedTracks, trackId]
    });
  }, [userProfile, setShowLoginModal]);

  const handlePinAlbum = useCallback((title: string, artist: string) => {
    if (!userProfile?.pubkey) { setShowLoginModal(true); return; }
    const current = nostrClient.getMusicalProfile || {
      pubkey: userProfile.pubkey, pinnedTracks: [], pinnedAlbums: [], pinnedArtists: [], pinnedPlaylists: []
    };
    const isPinned = current.pinnedAlbums.some(a => a.title === title && a.artist === artist);
    nostrClient.publishMusicalProfile({
      ...current,
      pinnedAlbums: isPinned
        ? current.pinnedAlbums.filter(a => !(a.title === title && a.artist === artist))
        : [...current.pinnedAlbums, { title, artist }]
    });
  }, [userProfile, setShowLoginModal]);

  const handlePinArtist = useCallback((artist: string) => {
    if (!userProfile?.pubkey) { setShowLoginModal(true); return; }
    const current = nostrClient.getMusicalProfile || {
      pubkey: userProfile.pubkey, pinnedTracks: [], pinnedAlbums: [], pinnedArtists: [], pinnedPlaylists: []
    };
    const isPinned = current.pinnedArtists.includes(artist);
    nostrClient.publishMusicalProfile({
      ...current,
      pinnedArtists: isPinned ? current.pinnedArtists.filter(a => a !== artist) : [...current.pinnedArtists, artist]
    });
  }, [userProfile, setShowLoginModal]);

  const handlePinPlaylist = useCallback((dTag: string) => {
    if (!userProfile?.pubkey) { setShowLoginModal(true); return; }
    const current = nostrClient.getMusicalProfile || {
      pubkey: userProfile.pubkey, pinnedTracks: [], pinnedAlbums: [], pinnedArtists: [], pinnedPlaylists: []
    };
    const isPinned = current.pinnedPlaylists.includes(dTag);
    nostrClient.publishMusicalProfile({
      ...current,
      pinnedPlaylists: isPinned ? current.pinnedPlaylists.filter(id => id !== dTag) : [...current.pinnedPlaylists, dTag]
    });
  }, [userProfile, setShowLoginModal]);

  const handleConvertFlacAlbum = useCallback(async (album: GroupingAlbumGroup) => {
    if (!userProfile) { setShowLoginModal(true); return; }

    const taskId = `convert-${album.id}-${Date.now()}`;
    const bitrate = connectionSettings.audioSettings?.autoMp3Bitrate !== 'off'
      ? Number(connectionSettings.audioSettings?.autoMp3Bitrate || 256)
      : 256;

    setActiveTasks(prev => [...prev, { id: taskId, type: 'upload', label: `Enhancing "${album.name}" to MP3`, progress: 0, status: 'pending' }]);

    try {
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
          const bestMp3 = [...mp3Versions].sort((a, b) => (parseInt(b.bitrate || '0') - parseInt(a.bitrate || '0')))[0];
          toClone.push(bestMp3);
        } else if (flacVersions.length > 0) {
          toConvert.push(flacVersions[0]);
        }
      }

      const total = toConvert.length + toClone.length;
      let completed = 0;

      for (const track of toClone) {
        updateTask(taskId, { progress: Math.round((completed / total) * 100), message: `Adding existing MP3: "${track.title}"...` });
        const existing = await getTrackBySHA256AndPubkey(track.sha256 || '', userProfile.pubkey);
        if (!existing) {
          await nostrClient.cloneTrackToLibrary(track, userProfile);
        }
        completed++;
      }

      if (toConvert.length > 0) {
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
            setTimeout(() => { worker.removeEventListener('message', handler); resolve(false); }, 100);
          });
          if (!isReady) {
            await new Promise(r => setTimeout(r, 100));
            return checkWorkerReady(attempts + 1);
          }
        };

        await checkWorkerReady();

        for (const track of toConvert) {
          updateTask(taskId, { progress: Math.round((completed / total) * 100), message: `Converting "${track.title}"...` });

          const res = await fetch(track.url);
          const flacBlob = await res.blob();
          const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
          const arrayBuffer = await flacBlob.arrayBuffer();
          const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
          const sampleRate = audioBuffer.sampleRate;
          const leftChannel = audioBuffer.getChannelData(0);
          const rightChannel = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : new Float32Array(leftChannel.length);

          const mp3Buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
            const worker = conversionWorkerRef.current;
            if (!worker) { reject(new Error('Conversion worker not initialized')); return; }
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
            worker.postMessage({ type: 'encodeMp3', data: { id, leftChannel: new Float32Array(lBuffer), rightChannel: new Float32Array(rBuffer), sampleRate, bitrate } }, [lBuffer, rBuffer]);
          });

          const mp3Blob = new Blob([mp3Buffer], { type: 'audio/mpeg' });
          const mp3File = new File([mp3Blob], `${track.title}.mp3`, { type: 'audio/mpeg' });

          const sha256Hex = await (async (blob: Blob): Promise<string> => {
            const ab = await blob.arrayBuffer();
            const hashBuffer = await crypto.subtle.digest('SHA-256', ab);
            return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
          })(mp3File);

          const candidates = nostrClient.getAllBlossomServers();
          let uploadReport: import('../types').UploadReport | undefined;
          let cdnUrl = '';

          const tryUpload = async (server: string) => {
            const cleanUrl = server.replace(/\/+$/, '');
            const fileUrl = `${cleanUrl}/${sha256Hex}`;
            try {
              const checkRes = await fetch(fileUrl, { method: 'HEAD' });
              if (checkRes.ok) return { url: fileUrl, server: cleanUrl, sha256: sha256Hex };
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

          if (!uploadReport) throw new Error('All Blossom servers failed during conversion.');

          const existing = await getTrackBySHA256AndPubkey(sha256Hex, userProfile.pubkey);
          if (!existing) {
            const trackData: any = { ...track, url: cdnUrl, size: mp3File.size, bitrate: `${bitrate}kbps`, sha256: sha256Hex, format: 'mp3', mime: 'audio/mpeg' };
            delete trackData.id; delete trackData.dTag; delete trackData.createdAt;
            delete trackData.seenEventIds; delete trackData.seenPubkeys; delete trackData.deleted;
            delete trackData.lastPublishReport; delete trackData.lastUploadReport;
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
  }, [userProfile, connectionSettings, conversionWorkerRef, updateTask, completeTask, failTask, setShowLoginModal, setActiveTasks]);

  return {
    handleShowTrackInfo,
    handleShowAlbumInfo,
    handleCloneTrack,
    handleCloneAlbum,
    handleCloneArtist,
    handleRemoveFromLibrary,
    handleBroadcastTrack,
    handleBroadcastAlbum,
    handleLikeTrack,
    handlePinTrack,
    handlePinAlbum,
    handlePinArtist,
    handlePinPlaylist,
    handleConvertFlacAlbum,
  };
}
