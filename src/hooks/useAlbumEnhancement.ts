/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useCallback, Dispatch, SetStateAction } from 'react';
import { Track, AlbumGroup, NostrProfile, ConnectionSettings, UploadReport } from '../types';
import { nostrClient } from '../utils/nostr';
import { getTrackBySHA256AndPubkey } from '../utils/db';
import { normalizeFormat } from '../utils/grouping';

interface AlbumEnhancementProps {
  userProfile: NostrProfile | null;
  connectionSettings: ConnectionSettings;
  setShowLoginModal: (show: boolean) => void;
  setActiveTasks: Dispatch<SetStateAction<any[]>>;
  updateTask: (id: string, updates: any) => void;
  completeTask: (id: string, msg: string) => void;
  failTask: (id: string, msg: string) => void;
}

export function useAlbumEnhancement({
  userProfile,
  connectionSettings,
  setShowLoginModal,
  setActiveTasks,
  updateTask,
  completeTask,
  failTask
}: AlbumEnhancementProps) {
  const conversionWorkerRef = useRef<Worker | null>(null);

  // Initialize and clean up Web Worker
  useEffect(() => {
    try {
      conversionWorkerRef.current = new Worker(new URL('../workers/upload.worker.ts', import.meta.url));
    } catch (e) {
      console.warn('Failed to initialize album enhancement worker:', e);
    }
    return () => {
      conversionWorkerRef.current?.terminate();
    };
  }, []);

  const handleConvertFlacAlbum = useCallback(async (album: AlbumGroup) => {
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
          let uploadReport: UploadReport | undefined;
          let cdnUrl = '';

          const tryUpload = async (server: string) => {
            const cleanUrl = server.replace(/\/+$/, '');
            const fileUrl = `${cleanUrl}/${sha256Hex}`;

            try {
              const checkRes = await fetch(fileUrl, { method: 'HEAD' });
              if (checkRes.ok) {
                return { url: fileUrl, server: cleanUrl, sha256: sha256Hex };
              }
            } catch (_) { }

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

          // 6. Check Local DB and Publish (mirroring handled inside publishTrack)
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
          if (completed < total) {
            await nostrClient.sleep(1500);
          }
        }
      }

      completeTask(taskId, `Upgraded "${album.name}" to MP3!`);
    } catch (err: any) {
      console.error('FLAC conversion failed:', err);
      failTask(taskId, err?.message || 'Enhancement failed');
    }
  }, [userProfile, connectionSettings, updateTask, completeTask, failTask, setShowLoginModal, setActiveTasks]);

  return {
    handleConvertFlacAlbum
  };
}
