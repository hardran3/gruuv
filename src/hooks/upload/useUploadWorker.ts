import React, { useRef, useEffect, useCallback } from 'react';
import { parseAudioMetadata } from '../../utils/audio/metadata';
import { calculateSHA256 } from '../../utils/audio/hash';
import { getAllTracks } from '../../utils/db';
import { UploadQueueItem, NostrProfile } from '../../types';

interface UseUploadWorkerParams {
  userProfile: NostrProfile | null;
  setQueue: React.Dispatch<React.SetStateAction<UploadQueueItem[]>>;
  queueRef: React.MutableRefObject<UploadQueueItem[]>;
}

export function useUploadWorker({
  userProfile,
  setQueue,
  queueRef
}: UseUploadWorkerParams) {
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(
        new URL('../../workers/upload.worker.ts', import.meta.url)
      );
      workerRef.current = worker;
    } catch (e) {
      console.warn('Failed to initialize upload worker hook:', e);
    }

    return () => {
      if (worker) {
        worker.terminate();
      }
      if (queueRef.current && queueRef.current.length > 0) {
        const urls = queueRef.current.map(item => item.coverUrl).filter(Boolean);
        urls.forEach(url => {
          if (url.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(url);
            } catch (_) {}
          }
        });
      }
    };
  }, [queueRef]);

  const parseAudioMetadataWithWorker = useCallback((file: File, id: string): Promise<any> => {
    return new Promise((resolve) => {
      const worker = workerRef.current;
      if (!worker) {
        parseAudioMetadata(file).then(resolve);
        return;
      }

      const handleMessage = (e: MessageEvent) => {
        const { type, data } = e.data;
        if ((type === 'metadataResult' || type === 'metadataError') && data.id === id) {
          worker.removeEventListener('message', handleMessage);
          resolve(data.tags || {});
        }
      };

      worker.addEventListener('message', handleMessage);
      worker.postMessage({ type: 'parseMetadata', data: { file, id } });
    });
  }, []);

  const encodeCompanionMp3 = useCallback(async (item: UploadQueueItem, bitrate: number) => {
    const worker = workerRef.current;
    if (!worker) return;

    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const arrayBuffer = await item.file.arrayBuffer();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      
      const sampleRate = audioBuffer.sampleRate;
      const leftChannel = audioBuffer.getChannelData(0);
      const rightChannel = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : new Float32Array(leftChannel.length);

      return new Promise<void>((resolve, reject) => {
        const handleMessage = (e: MessageEvent) => {
          const { type, data } = e.data;
          if (type === 'encodeMp3Result' && data.id === item.id) {
            worker.removeEventListener('message', handleMessage);
            const mp3Blob = new Blob([data.buffer], { type: 'audio/mpeg' });
            const mp3File = new File([mp3Blob], item.file.name.replace(/\.[^/.]+$/, "") + ".mp3", { type: 'audio/mpeg' });
            
            const runMp3Dedup = async () => {
              try {
                const sha256Hex = await calculateSHA256(mp3File);
                const allLocalTracks = await getAllTracks();
                const existingTrack = allLocalTracks.find(
                  t => t.sha256 === sha256Hex && !t.deleted && t.pubkey === userProfile?.pubkey
                );

                if (existingTrack) {
                  setQueue(prev => prev.map(q => q.id === item.id ? {
                    ...q,
                    companion: {
                      ...q.companion!,
                      file: mp3File,
                      status: 'pending',
                      message: 'Already in library',
                      progress: 0
                    }
                  } : q));
                  return;
                }

                setQueue(prev => prev.map(q => q.id === item.id ? {
                  ...q,
                  companion: {
                    ...q.companion!,
                    file: mp3File,
                    status: 'pending',
                    progress: 0
                  }
                } : q));
              } catch (err) {
                console.warn('MP3 dedup check failed:', err);
              }
            };

            runMp3Dedup();
            resolve();
          } else if (type === 'encodeMp3Error' && data.id === item.id) {
            worker.removeEventListener('message', handleMessage);
            setQueue(prev => prev.map(q => q.id === item.id ? {
              ...q,
              companion: {
                ...q.companion!,
                status: 'err',
                error: data.error
              }
            } : q));
            reject(new Error(data.error));
          }
        };

        worker.addEventListener('message', handleMessage);
        
        const lBuffer = leftChannel.buffer.slice(0);
        const rBuffer = rightChannel.buffer.slice(0);
        
        worker.postMessage({
          type: 'encodeMp3',
          data: {
            id: item.id,
            leftChannel: new Float32Array(lBuffer),
            rightChannel: new Float32Array(rBuffer),
            sampleRate,
            bitrate
          }
        }, [lBuffer, rBuffer]);
      });
    } catch (err: any) {
      console.error('Failed to encode companion MP3:', err);
      setQueue(prev => prev.map(q => q.id === item.id ? {
        ...q,
        companion: {
          ...q.companion!,
          status: 'err',
          error: err?.message || 'Encoding failed'
        }
      } : q));
    }
  }, [setQueue, userProfile]);

  return {
    workerRef,
    parseAudioMetadataWithWorker,
    encodeCompanionMp3
  };
}
