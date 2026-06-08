/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { calculateSHA256 } from '../utils/audio/hash';
import { parseAudioMetadata, getAudioDuration } from '../utils/audio/metadata';
import { verifyBlossomUrl } from '../utils/audio/blossom';
import { nostrClient, bytesToHex } from '../utils/nostr';
import { generateSecretKey } from 'nostr-tools/pure';
import { 
  saveUploadLog, 
  getUploadLogs, 
  updateUploadLog, 
  cleanupUploadHistory, 
  deleteUploadLog, 
  getAllTracks 
} from '../utils/db';
import { Track, NostrProfile, UploadQueueItem, CompanionFile } from '../types';

interface UseUploadParams {
  userProfile: NostrProfile | null;
  onUploadSuccess: (track: Track) => void;
  onUploadStatusChange?: (isUploading: boolean) => void;
  onTaskStart?: (label: string) => string;
  onTaskUpdate?: (taskId: string, progress: number, message?: string) => void;
  onTaskComplete?: (taskId: string, message?: string) => void;
  onTaskFail?: (taskId: string, message?: string) => void;
  queue: UploadQueueItem[];
  setQueue: React.Dispatch<React.SetStateAction<UploadQueueItem[]>>;
  globalStatus: 'idle' | 'uploading' | 'success' | 'err';
  setGlobalStatus: React.Dispatch<React.SetStateAction<'idle' | 'uploading' | 'success' | 'err'>>;
  selectedIndex: number;
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>;
  tracks: Track[];
  onCloneTrack?: (track: Track) => void;
}

export function useUpload({
  userProfile,
  onUploadSuccess,
  onUploadStatusChange,
  onTaskStart,
  onTaskUpdate,
  onTaskComplete,
  onTaskFail,
  queue,
  setQueue,
  globalStatus,
  setGlobalStatus,
  selectedIndex,
  setSelectedIndex,
  tracks,
  onCloneTrack
}: UseUploadParams) {
  const [dragActive, setDragActive] = useState(false);
  const [isAutoFilling, setIsAutoFilling] = useState(false);
  const [showReportFor, setShowReportFor] = useState<Track | null>(null);
  const [activeTab, setActiveTab] = useState<'upload' | 'history'>('upload');
  const [viewMode, setViewMode] = useState<'track' | 'album'>('track');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [uploadHistory, setUploadHistory] = useState<any[]>([]);
  const [magicFixSummary, setMagicFixSummary] = useState<string | null>(null);
  const [magicFixes, setMagicFixes] = useState<{ id: string, updates: Partial<UploadQueueItem> }[]>([]);
  const [showMagicFixPreview, setShowMagicFixPreview] = useState(false);
  const [virtualStart, setVirtualStart] = useState(0);
  const [virtualEnd, setVirtualEnd] = useState(50);

  const [showDedupModal, setShowDedupModal] = useState(false);
  const [metadataMatches, setMetadataMatches] = useState<Map<string, Track>>(new Map());
  const [selectedMatches, setSelectedMatches] = useState<Set<string>>(new Set());
  const [isPreviewing, setIsPreviewing] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const queueRef = useRef(queue);
  const ingestionSessionIdRef = useRef(0);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    const worker = new Worker(
      new URL('../workers/upload.worker.ts', import.meta.url)
    );
    workerRef.current = worker;

    cleanupUploadHistory();
    loadHistory();

    return () => {
      worker.terminate();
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
  }, []);

  const loadHistory = async () => {
    const logs = await getUploadLogs();
    setUploadHistory(logs.sort((a, b) => b.createdAt - a.createdAt));
  };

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

  const updateItemMetadata = useCallback((index: number, updates: Partial<UploadQueueItem>) => {
    setQueue(prev => {
      const updated = [...prev];
      if (idxExists(updated, index)) {
        updated[index] = { ...updated[index], ...updates };
      }
      return updated;
    });
  }, [setQueue]);

  const updateCompanionMetadata = useCallback((index: number, updates: Partial<CompanionFile>) => {
    setQueue(prev => {
      const updated = [...prev];
      if (idxExists(updated, index) && updated[index].companion) {
        updated[index] = { 
          ...updated[index], 
          companion: { ...updated[index].companion!, ...updates } 
        };
      }
      return updated;
    });
  }, [setQueue]);

  const encodeCompanionMp3 = useCallback(async (item: UploadQueueItem, bitrate: number) => {
    const worker = workerRef.current;
    if (!worker) return;

    try {
      // 1. Decode FLAC to AudioBuffer using native AudioContext (extremely fast)
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const arrayBuffer = await item.file.arrayBuffer();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      
      const sampleRate = audioBuffer.sampleRate;
      const leftChannel = audioBuffer.getChannelData(0);
      const rightChannel = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : new Float32Array(leftChannel.length);

      // 2. Send to worker for conversion and encoding
      return new Promise<void>((resolve, reject) => {
        const handleMessage = (e: MessageEvent) => {
          const { type, data } = e.data;
          if (type === 'encodeMp3Result' && data.id === item.id) {
            worker.removeEventListener('message', handleMessage);
            const mp3Blob = new Blob([data.buffer], { type: 'audio/mpeg' });
            const mp3File = new File([mp3Blob], item.file.name.replace(/\.[^/.]+$/, "") + ".mp3", { type: 'audio/mpeg' });
            
            // Immediate Deduplication Check for the newly encoded MP3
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
                      status: 'success',
                      message: 'Already in library',
                      progress: 100
                    }
                  } : q));
                  return;
                }

                // Check Blossom servers (parallel HEAD checks)
                const candidates = [...nostrClient.getAllBlossomServers()].sort(() => Math.random() - 0.5);
                const results = await Promise.all(candidates.map(server => 
                  verifyBlossomUrl(`${server.replace(/\/+$/, '')}/${sha256Hex}`)
                ));
                const exists = results.some(r => r === true);

                if (exists) {
                  setQueue(prev => prev.map(q => q.id === item.id ? {
                    ...q,
                    companion: {
                      ...q.companion!,
                      file: mp3File,
                      status: 'success',
                      message: 'Reused',
                      progress: 100
                    }
                  } : q));
                  return;
                }

                // Default: Just encoded, ready to upload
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
        
        // Transfer buffers to avoid cloning overhead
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

  const revokeCoverUrls = useCallback((urlsToRevoke: string[], remainingQueue: UploadQueueItem[]) => {
    const activeUrls = new Set(remainingQueue.map(item => item.coverUrl).filter(Boolean));
    urlsToRevoke.forEach(url => {
      if (url && url.startsWith('blob:') && !activeUrls.has(url)) {
        try {
          URL.revokeObjectURL(url);
        } catch (e) {
          console.warn('Failed to revoke object URL:', e);
        }
      }
    });
  }, []);

  const removeItem = useCallback((index: number) => {
    setQueue(prev => {
      if (index < 0 || index >= prev.length) return prev;
      const itemToRemove = prev[index];
      const updated = prev.filter((_, i) => i !== index);
      revokeCoverUrls([itemToRemove.coverUrl], updated);
      return updated;
    });
    setSelectedIndex(prevIdx => {
      if (prevIdx >= queueRef.current.length - 1) {
        return queueRef.current.length - 2;
      }
      return prevIdx;
    });
  }, [setQueue, setSelectedIndex, revokeCoverUrls]);

  // Magic fixes background scanner
  const prevQueueKeysRef = useRef<string>('');
  useEffect(() => {
    if (queue.length === 0 || globalStatus === 'uploading') {
      setMagicFixSummary(null);
      setMagicFixes(prev => prev.length === 0 ? prev : []);
      prevQueueKeysRef.current = '';
      return;
    }

    const queueKey = queue.map(item => 
      `${item.id}:${item.album || ''}:${item.artist || ''}:${item.albumArtist || ''}:${item.genre || ''}:${item.year || ''}:${item.coverUrl ? 'hasCover' : ''}`
    ).join('|');

    if (queueKey === prevQueueKeysRef.current) {
      return;
    }
    prevQueueKeysRef.current = queueKey;

    const timer = setTimeout(() => {
      const worker = workerRef.current;
      if (!worker) return;

      const handleMessage = (e: MessageEvent) => {
        const { type, data } = e.data;
        if (type === 'magicFixesResult') {
          worker.removeEventListener('message', handleMessage);
          const { finalFixes, fixCount } = data;
          
          if (finalFixes.length > 0) {
            setMagicFixes(prev => {
              if (prev.length === finalFixes.length) {
                const hasChanged = finalFixes.some((fix: any, idx: number) => {
                  const prevFix = prev[idx];
                  if (prevFix.id !== fix.id) return true;
                  const prevKeys = Object.keys(prevFix.updates) as (keyof UploadQueueItem)[];
                  const keys = Object.keys(fix.updates) as (keyof UploadQueueItem)[];
                  if (prevKeys.length !== keys.length) return true;
                  return keys.some(key => prevFix.updates[key] !== fix.updates[key]);
                });
                if (!hasChanged) return prev;
              }
              return finalFixes;
            });
            setMagicFixSummary(`✨ Found ${fixCount} missing tags we can automatically fill in!`);
          } else {
            setMagicFixSummary(null);
            setMagicFixes(prev => prev.length === 0 ? prev : []);
          }
        }
      };

      const minimalQueue = queue.map(item => ({
        id: item.id,
        album: item.album,
        artist: item.artist,
        albumArtist: item.albumArtist,
        genre: item.genre,
        year: item.year,
        coverUrl: item.coverUrl
      }));

      worker.addEventListener('message', handleMessage);
      worker.postMessage({ type: 'calculateMagicFixes', data: { queue: minimalQueue } });
    }, 500);

    return () => clearTimeout(timer);
  }, [queue, globalStatus]);

  const applyMagicFixes = useCallback(() => {
    if (magicFixes.length === 0) return;
    const fixMap = new Map<string, Partial<UploadQueueItem>>(
      magicFixes.map(f => [f.id, f.updates])
    );
    setQueue(prev => prev.map(item => {
      const updates = fixMap.get(item.id);
      if (updates) {
        return { ...item, ...updates };
      }
      return item;
    }));
  }, [magicFixes, setQueue]);

  const albumQueueGroups = useMemo(() => {
    const groups = new Map<string, { id: string, albumName: string, albumArtist: string, coverUrl: string, tracks: UploadQueueItem[] }>();
    queue.forEach(item => {
      const aName = item.album || 'Single';
      const aArtist = item.albumArtist || item.artist || 'Various Artists';
      const key = `${aName}-${aArtist}`;
      if (!groups.has(key)) {
        groups.set(key, { 
          id: key, 
          albumName: aName, 
          albumArtist: aArtist, 
          coverUrl: item.coverUrl || '', 
          tracks: [] 
        });
      }
      const g = groups.get(key)!;
      g.tracks.push(item);
      if (!g.coverUrl && item.coverUrl) g.coverUrl = item.coverUrl;
    });
    return Array.from(groups.values());
  }, [queue]);

  const selectedAlbumGroup = useMemo(() => {
    return albumQueueGroups.find(g => g.id === selectedAlbumId);
  }, [albumQueueGroups, selectedAlbumId]);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  }, []);

  const processSelectedFiles = useCallback(async (files: File[]) => {
    const audioFiles = files.filter(f => f.type.startsWith('audio/') || f.name.match(/\.(mp3|wav|ogg|m4a|flac)/i));
    
    if (audioFiles.length === 0) return;

    const BATCH_SIZE = 10;
    const allNewItems: UploadQueueItem[] = [];
    const currentSessionId = ++ingestionSessionIdRef.current;

    for (let batchStart = 0; batchStart < audioFiles.length; batchStart += BATCH_SIZE) {
      if (ingestionSessionIdRef.current !== currentSessionId) break;
      const batch = audioFiles.slice(batchStart, batchStart + BATCH_SIZE);
      const batchItems: UploadQueueItem[] = [];

      for (const file of batch) {
        if (ingestionSessionIdRef.current !== currentSessionId) break;
        const cleanedName = file.name.replace(/\.[^/.]+$/, "").trim();
        
        let initialTitle = cleanedName;
        let initialArtist = 'Various Artists';
        let parsedTrackNumber = '';

        const trackMatch = cleanedName.match(/^(\d{1,2})[\s.-]+(.*?)$/);
        let nameWithoutTrack = cleanedName;
        
        if (trackMatch) {
          parsedTrackNumber = parseInt(trackMatch[1], 10).toString();
          nameWithoutTrack = trackMatch[2].trim();
        }

        const parts = nameWithoutTrack.split(/\s+-\s+/);
        
        if (parts.length === 2) {
          initialArtist = parts[0].trim();
          initialTitle = parts[1].trim();
        } else if (parts.length >= 3) {
          initialArtist = parts[parts.length - 2].trim();
          initialTitle = parts[parts.length - 1].trim();
        } else {
          initialTitle = nameWithoutTrack;
        }

        const id = Math.random().toString(36).substr(2, 9);
        const duration = await getAudioDuration(file);
        if (ingestionSessionIdRef.current !== currentSessionId) break;
        
        const item: UploadQueueItem = {
          id,
          file,
          title: initialTitle,
          artist: initialArtist,
          album: 'Single',
          genre: '',
          coverUrl: '',
          trackNumber: '',
          discNumber: '',
          year: '',
          duration,
          status: 'pending',
          progress: 0
        };

        // Extract metadata
        try {
          const tags = await parseAudioMetadataWithWorker(file, id);
          if (ingestionSessionIdRef.current !== currentSessionId) break;
          if (tags.title) item.title = tags.title;
          if (tags.artist) item.artist = tags.artist;
          if (tags.albumArtist) item.albumArtist = tags.albumArtist;
          if (tags.album) item.album = tags.album;
          if (tags.genre) item.genre = tags.genre;
          if (tags.coverUrl) item.coverUrl = tags.coverUrl;
          if (tags.trackNumber) item.trackNumber = tags.trackNumber;
          if (tags.discNumber) item.discNumber = tags.discNumber;
          if (tags.year) item.year = tags.year;
          if (tags.tagSize) item.tagSize = tags.tagSize;
        } catch (err) {
          console.warn("Tag extraction failed for", file.name, err);
        }

        if (!item.trackNumber && parsedTrackNumber) {
          item.trackNumber = parsedTrackNumber;
        }

        // Detect if we should generate an MP3 companion for this FLAC
        const isFlac = file.name.toLowerCase().endsWith('.flac') || file.type === 'audio/flac';
        const settings = nostrClient.getSettings();
        const autoMp3Bitrate = settings.audioSettings?.autoMp3Bitrate;

        if (isFlac && autoMp3Bitrate && autoMp3Bitrate !== 'off') {
          item.companion = {
            id: `companion-${item.id}`,
            status: 'encoding',
            progress: 0
          };
        }

        batchItems.push(item);
      }

      if (ingestionSessionIdRef.current !== currentSessionId) break;
      allNewItems.push(...batchItems);

      // Stream batch into queue so user sees progress
      setQueue(prev => {
        if (ingestionSessionIdRef.current !== currentSessionId) return prev;
        const updated = [...prev, ...batchItems];
        if (selectedIndex === -1 && updated.length > 0) {
          setSelectedIndex(prev.length);
        }
        return updated;
      });

      // Trigger encoding (async, non-blocking) for FLACs in this batch
      const settings = nostrClient.getSettings();
      const autoMp3Bitrate = settings.audioSettings?.autoMp3Bitrate;
      if (autoMp3Bitrate && autoMp3Bitrate !== 'off') {
        batchItems.forEach(item => {
          if (item.companion) {
            encodeCompanionMp3(item, Number(autoMp3Bitrate));
          }
        });
      }

      // Yield to the UI between batches so the page stays responsive
      if (batchStart + BATCH_SIZE < audioFiles.length) {
        await new Promise(r => setTimeout(r, 20));
      }
    }

    if (ingestionSessionIdRef.current !== currentSessionId) {
      // Clean up blob URLs generated in aborted session
      allNewItems.forEach(item => {
        if (item.coverUrl && item.coverUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(item.coverUrl);
          } catch (_) {}
        }
      });
      return;
    }

    // Preload cover art images into browser cache for instant Album View rendering
    allNewItems.forEach(item => {
      if (item.coverUrl) {
        const img = new Image();
        img.src = item.coverUrl;
      }
    });

    // Run background deduplication checks as soon as files are added to the queue
    const dedupCheck = async () => {
      const allLocalTracks = await getAllTracks();
      const candidates = [...nostrClient.getAllBlossomServers()].sort(() => Math.random() - 0.5);
      const newMatches = new Map<string, Track>();

      for (const item of allNewItems) {
        if (ingestionSessionIdRef.current !== currentSessionId) break;
        if (!queueRef.current.some(q => q.id === item.id)) continue;

        try {
          await new Promise(r => setTimeout(r, 10));
          if (ingestionSessionIdRef.current !== currentSessionId) break;

          const sha256Hex = await calculateSHA256(item.file);
          
          if (ingestionSessionIdRef.current !== currentSessionId) break;
          if (!queueRef.current.some(q => q.id === item.id)) continue;
          
          // 1. Check local DB (Hash match)
          const existingTrack = allLocalTracks.find(
            t => t.sha256 === sha256Hex && !t.deleted && t.pubkey === userProfile?.pubkey
          );

          if (existingTrack) {
            setQueue(prev => {
              const updated = [...prev];
              const idx = updated.findIndex(q => q.id === item.id);
              if (idx !== -1) {
                updated[idx] = { 
                  ...updated[idx], 
                  status: 'success', 
                  progress: 100, 
                  message: 'Already in library',
                  resultTrack: existingTrack
                };
              }
              return updated;
            });
            continue;
          }

          // 2. Check metadata match (Title + Artist + Album) + Format match
          const localFormat = (item.file.name.split('.').pop() || '').toLowerCase().trim();
          const cleanTitle = (item.title || '').toLowerCase().trim();
          const cleanArtist = (item.artist || '').toLowerCase().trim();
          const cleanAlbum = (item.album || '').toLowerCase().trim();

          if (cleanTitle.length > 1 && cleanArtist.length > 1) {
            const metaMatch = tracks.find(t => 
              !t.deleted &&
              (t.title || '').toLowerCase().trim() === cleanTitle &&
              (t.artist || '').toLowerCase().trim() === cleanArtist &&
              (t.album || '').toLowerCase().trim() === cleanAlbum &&
              (t.format || '').toLowerCase().trim() === localFormat
            );

            if (metaMatch) {
              // Health Check: Verify the network version is actually reachable
              const isReachable = await verifyBlossomUrl(metaMatch.url);

              if (isReachable) {
                newMatches.set(item.id, metaMatch);
                setQueue(prev => {
                  const updated = [...prev];
                  const idx = updated.findIndex(q => q.id === item.id);
                  if (idx !== -1) {
                    updated[idx] = { 
                      ...updated[idx], 
                      metadataMatch: metaMatch,
                      message: `Existing ${localFormat.toUpperCase()} found`
                    };
                  }
                  return updated;
                });
              }
            }
          }

          // 3. Check Blossom servers (parallel HEAD checks for hash)
          const results = await Promise.all(candidates.map(server => 
            verifyBlossomUrl(`${server.replace(/\/+$/, '')}/${sha256Hex}`)
          ));
          const exists = results.some(r => r === true);

          if (exists) {
            setQueue(prev => {
              const updated = [...prev];
              const idx = updated.findIndex(q => q.id === item.id);
              if (idx !== -1) {
                updated[idx] = { 
                  ...updated[idx], 
                  progress: 100, 
                  message: 'Reused file'
                };
              }
              return updated;
            });
          }
        } catch (err) {
          console.warn('Duplicate pre-check failed for:', item.file.name, err);
        }
      }

      if (newMatches.size > 0 && ingestionSessionIdRef.current === currentSessionId) {
        setMetadataMatches(newMatches);
        setSelectedMatches(new Set(newMatches.keys()));
        setShowDedupModal(true);
      }
    };
    dedupCheck();
  }, [setQueue, selectedIndex, setSelectedIndex, encodeCompanionMp3, tracks, userProfile]);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    const items = e.dataTransfer.items;
    if (!items) return;

    const files: File[] = [];
    const readEntry = async (entry: any): Promise<void> => {
      if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
        files.push(file);
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const readAllEntries = async (): Promise<any[]> => {
          const allEntries: any[] = [];
          const readBatch = async (): Promise<void> => {
            const batch: any[] = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
            if (batch.length > 0) {
              allEntries.push(...batch);
              await readBatch();
            }
          };
          await readBatch();
          return allEntries;
        };
        const entries = await readAllEntries();
        await Promise.all(entries.map(e => readEntry(e)));
      }
    };

    const entryPromises: Promise<void>[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file') {
        const entry = item.webkitGetAsEntry();
        if (entry) {
          entryPromises.push(readEntry(entry));
        }
      }
    }

    await Promise.all(entryPromises);
    if (files.length > 0) {
      await processSelectedFiles(files);
    }
  }, [processSelectedFiles]);

  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processSelectedFiles(Array.from(e.target.files));
    }
  }, [processSelectedFiles]);

  const updateAlbumGroupMetadata = useCallback((groupId: string, updates: Partial<UploadQueueItem>) => {
    const group = albumQueueGroups.find(g => g.id === groupId);
    if (!group) return;
    const memberIds = new Set(group.tracks.map(t => t.id));
    setQueue(prev => prev.map(item => {
      if (memberIds.has(item.id)) {
        return { ...item, ...updates };
      }
      return item;
    }));
  }, [albumQueueGroups, setQueue]);

  const autoFillMetadata = useCallback(async (index: number) => {
    const item = queue[index];
    setIsAutoFilling(true);

    try {
      // 1. Hash match in local DB
      const sha256Hex = await calculateSHA256(item.file);
      const allLocalTracks = await getAllTracks();
      const networkMatch = allLocalTracks.find(t => t.sha256 === sha256Hex);

      if (networkMatch) {
        console.log(`Found hash match in local DB for "${item.file.name}". Using network metadata.`);
        const updates: Partial<UploadQueueItem> = {};
        if (networkMatch.title) updates.title = networkMatch.title;
        if (networkMatch.artist) updates.artist = networkMatch.artist;
        if (networkMatch.albumArtist) updates.albumArtist = networkMatch.albumArtist;
        if (networkMatch.album && networkMatch.album !== 'Single') updates.album = networkMatch.album;
        if (networkMatch.genre) updates.genre = networkMatch.genre;
        if (networkMatch.image) updates.coverUrl = networkMatch.image;
        if (networkMatch.trackNumber) updates.trackNumber = networkMatch.trackNumber;
        if (networkMatch.discNumber) updates.discNumber = networkMatch.discNumber;
        if (networkMatch.year) updates.year = networkMatch.year;

        updateItemMetadata(index, updates);
        setIsAutoFilling(false);
        return;
      }

      // 2. Fallback to iTunes API
      if (!item.title && !item.artist) {
        setIsAutoFilling(false);
        return;
      }
      
      const searchAlbum = item.album !== 'Single' ? item.album : '';
      const queryStr = encodeURIComponent(`${item.title} ${item.artist} ${searchAlbum}`.trim());
      const res = await fetch(`https://itunes.apple.com/search?term=${queryStr}&entity=song&limit=1`);
      const data = await res.json();
      
      if (data.results && data.results.length > 0) {
        const match = data.results[0];
        const updates: Partial<UploadQueueItem> = {};
        
        if (match.trackName && !item.title) updates.title = match.trackName;
        if (match.artistName && !item.artist) updates.artist = match.artistName;
        if (match.collectionArtistName && !item.albumArtist) updates.albumArtist = match.collectionArtistName;
        if (match.collectionName && (item.album === 'Single' || !item.album)) updates.album = match.collectionName;
        if (match.primaryGenreName && !item.genre) updates.genre = match.primaryGenreName;
        
        if (match.artworkUrl100 && (!item.coverUrl || item.coverUrl.startsWith('blob:'))) {
          updates.coverUrl = match.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg');
        }

        if (match.trackNumber && !item.trackNumber) {
          updates.trackNumber = match.trackNumber.toString();
        }
        if (match.discNumber) {
          const d = match.discNumber.toString();
          if (d !== '1' && d !== '1/1' && !item.discNumber) updates.discNumber = d;
        }
        if (match.releaseDate && !item.year) {
          updates.year = match.releaseDate.substring(0, 4);
        }
        
        updateItemMetadata(index, updates);
      }
    } catch (err) {
      console.error('iTunes API error:', err);
    } finally {
      setIsAutoFilling(false);
    }
  }, [queue, updateItemMetadata]);

  const applyFieldToAll = useCallback((field: keyof UploadQueueItem) => {
    if (selectedIndex === -1) return;
    const value = queue[selectedIndex][field];
    if (value === undefined || value === null) return;
    setQueue(prev => prev.map(item => ({ ...item, [field]: value })));
  }, [selectedIndex, queue, setQueue]);

  const applyCoverToAll = useCallback(() => applyFieldToAll('coverUrl'), [applyFieldToAll]);

  const handleRetry = useCallback(async (log: any) => {
    if (!userProfile) return;
    
    try {
      await updateUploadLog(log.id, { status: 'publishing', error: undefined });
      loadHistory();

      const report = await nostrClient.retryBroadcast(log.trackData, userProfile);
      
      const isSuccess = report?.results.some(r => r.status === 'ok');
      await updateUploadLog(log.id, { 
        status: isSuccess ? 'success' : 'failed', 
        publishReport: report,
        error: isSuccess ? undefined : 'Failed to reach any relays. Try again later.'
      });
      
      if (isSuccess && report) {
        onUploadSuccess({
          ...log.trackData,
          id: log.trackData.dTag || log.trackData.id,
          source: 'nostr',
          createdAt: Math.floor(Date.now() / 1000),
          zapsCount: 0,
          likesCount: 0,
          commentsCount: 0
        });
      }
    } catch (err: any) {
      await updateUploadLog(log.id, { status: 'failed', error: err?.message || 'Retry failed' });
    } finally {
      loadHistory();
    }
  }, [userProfile, onUploadSuccess]);

  const handleBatchUpload = useCallback(async () => {
    if (!userProfile) {
      alert('An identity is required to publish tracks. Please log in first.');
      return;
    }
    setGlobalStatus('uploading');
    onUploadStatusChange?.(true);

    const taskId = onTaskStart?.(`Uploading ${queue.length} ${queue.length === 1 ? 'song' : 'songs'}...`);

    let batchTempKey: string | undefined;
    const settings = nostrClient.getSettings();
    if (settings.paranoiaMode) {
      try {
        batchTempKey = bytesToHex(generateSecretKey());
        console.log('Paranoia Mode Active: Generated anonymous identity for this batch.');
      } catch (e) {
        console.warn('Failed to generate Paranoia Mode key, falling back to standard identity.', e);
      }
    }
    
    const candidates = [...nostrClient.getAllBlossomServers()].sort(() => Math.random() - 0.5);
    let currentMainBlossom: string | null = null;

    const allLocalTracks = await getAllTracks();
    const processedCovers = new Map<string, string>();

    try {
      for (let i = 0; i < queue.length; i++) {
        let item = queue[i];
        if (item.status === 'success' && (!item.companion || item.companion.status === 'success')) continue;

        if (taskId && onTaskUpdate) {
          const overallProgress = Math.round((i / queue.length) * 100);
          onTaskUpdate(taskId, overallProgress, `Processing: ${item.title || item.file.name}`);
        }

        // --- CLONING BLOCK (METADATA DEDUP) ---
        if (item.status === 'cloning' && item.metadataMatch) {
          if (onCloneTrack) {
            onCloneTrack(item.metadataMatch);
            updateItemMetadata(i, { status: 'success', progress: 100, message: 'Reused network version' });
            onUploadSuccess(item.metadataMatch);
            continue;
          }
        }

        const logId = `log-${item.id}-${Date.now()}`;
        let finalCoverUrl = item.coverUrl || '';

        try {
          // --- PRIMARY FILE BLOCK ---
          if (item.status !== 'success') {
            updateItemMetadata(i, { status: 'hashing' });
            await new Promise(resolve => setTimeout(resolve, 15));
            const sha256Hex = await calculateSHA256(item.file);
            await new Promise(resolve => setTimeout(resolve, 10));

            const existingTrack = allLocalTracks.find(
              t => t.sha256 === sha256Hex && !t.deleted && t.pubkey === userProfile.pubkey
            );

            if (existingTrack) {
              updateItemMetadata(i, { 
                status: 'success', 
                progress: 100, 
                message: 'Already in library',
                resultTrack: existingTrack 
              });
              onUploadSuccess(existingTrack);
              finalCoverUrl = (existingTrack.image && !existingTrack.image.startsWith('blob:') && !existingTrack.image.includes('1514525253161-7a46d19cd819')) 
                ? existingTrack.image 
                : '';
            } else {
              updateItemMetadata(i, { status: 'uploading', progress: 0 });
              
              let uploadReport: any;
              let fileCdnUrl = '';
              
              const tryUpload = async (server: string) => {
                const cleanUrl = server.replace(/\/+$/, '');
                const fileUrl = `${cleanUrl}/${sha256Hex}`;

                const alreadyExists = await verifyBlossomUrl(fileUrl);
                if (alreadyExists) {
                  return {
                    url: fileUrl,
                    server: cleanUrl,
                    sha256: sha256Hex,
                    reused: true
                  };
                }

                const report = await nostrClient.uploadToBlossom(item.file, sha256Hex, (p) => {
                  updateItemMetadata(i, { progress: p });
                  if (taskId && onTaskUpdate) {
                    const baseProgress = (i / queue.length) * 100;
                    const stepProgress = (p / queue.length);
                    onTaskUpdate(taskId, Math.round(baseProgress + stepProgress));
                  }
                }, batchTempKey, server);
                return { ...report, reused: false };
              };

              let failedServer: string | null = null;
              if (currentMainBlossom) {
                try {
                  const result = await tryUpload(currentMainBlossom);
                  uploadReport = result;
                  fileCdnUrl = result.url;
                  if (result.reused) updateItemMetadata(i, { progress: 100, message: 'Reused' });
                } catch (err) {
                  console.warn(`Chosen Blossom ${currentMainBlossom} failed, searching for new main...`, err);
                  failedServer = currentMainBlossom;
                  currentMainBlossom = null;
                }
              }

              if (!currentMainBlossom) {
                for (const server of candidates) {
                  if (server === failedServer) continue;
                  try {
                    console.log(`Trying Blossom candidate: ${server}`);
                    const result = await tryUpload(server);
                    uploadReport = result;
                    fileCdnUrl = result.url;
                    currentMainBlossom = server;
                    if (result.reused) updateItemMetadata(i, { progress: 100, message: 'Reused' });
                    console.log(`Successfully selected ${server} as main Blossom node.`);
                    break;
                  } catch (err) {
                    console.warn(`Blossom candidate ${server} failed:`, err);
                  }
                }
              }

              if (!uploadReport) {
                throw new Error('All configured Blossom servers failed. Please check your storage node settings.');
              }

              // 3. Cover Art
              const isLikelyBlossom = item.coverUrl?.match(/[0-9a-f]{64}(\.[a-zA-Z0-9]+)?$/i) && item.coverUrl.startsWith('http');
              if (item.coverUrl && !isLikelyBlossom) {
                if (processedCovers.has(item.coverUrl)) {
                  finalCoverUrl = processedCovers.get(item.coverUrl)!;
                } else {
                  try {
                    const artRes = await fetch(item.coverUrl);
                    const artBlob = await artRes.blob();
                    if (artBlob && artBlob.size > 0) {
                      const ext = artBlob.type === 'image/png' ? 'png' : 'jpg';
                      const artFile = new File([artBlob], `cover_${sha256Hex.slice(0, 10)}.${ext}`, { type: artBlob.type });
                      const artSha256 = await calculateSHA256(artFile);

                      const cleanMain = currentMainBlossom!.replace(/\/+$/, '');
                      const coverCheckUrl = `${cleanMain}/${artSha256}`;

                      const coverExists = await verifyBlossomUrl(coverCheckUrl);

                      if (coverExists) {
                        finalCoverUrl = coverCheckUrl;
                      } else {
                        const coverReport = await nostrClient.uploadToBlossom(artFile, artSha256, undefined, batchTempKey, currentMainBlossom!);
                        if (coverReport.url) finalCoverUrl = coverReport.url;
                      }
                      
                      processedCovers.set(item.coverUrl, finalCoverUrl);
                    }
                  } catch (e) {
                    console.warn('Direct cover fetch failed, trying server-side mirror (BUD-06):', e);
                    try {
                      const mirroredUrl = await nostrClient.mirrorToBlossom(currentMainBlossom!, item.coverUrl, undefined, batchTempKey);
                      if (mirroredUrl) {
                        finalCoverUrl = mirroredUrl;
                        processedCovers.set(item.coverUrl, finalCoverUrl);
                      }
                    } catch (mirrorErr) {
                      console.warn('Server-side cover mirroring also failed, using original URL:', mirrorErr);
                    }
                  }
                }
              }

              // 4. Background Mirroring
              nostrClient.mirrorToAllBlossomServers(fileCdnUrl, sha256Hex, batchTempKey, item.file.size);

              const calcBitrate = item.duration > 0 ? Math.round(((item.tagSize ? item.file.size - item.tagSize : item.file.size) * 8) / (item.duration * 1000)) : 0;
              const finalDiscNumber = (item.discNumber === '1' || item.discNumber === '1/1') ? '' : item.discNumber.split('/')[0];

              const trackData = {
                title: item.title,
                artist: item.artist,
                albumArtist: item.albumArtist,
                album: item.album,
                url: fileCdnUrl,
                duration: item.duration,
                size: item.file.size,
                bitrate: `${calcBitrate}kbps`,
                sha256: sha256Hex,
                image: finalCoverUrl,
                genre: item.genre,
                trackNumber: item.trackNumber,
                discNumber: finalDiscNumber,
                year: item.year,
                mime: item.file.type,
                format: item.file.name.includes('.') ? item.file.name.split('.').pop()?.toLowerCase() : item.file.type.split('/').pop()?.toLowerCase()
              };

              await saveUploadLog({
                id: logId,
                trackData,
                uploadReport,
                status: 'pending',
                createdAt: Math.floor(Date.now() / 1000)
              });
              loadHistory();

              // 4. Publish
              updateItemMetadata(i, { status: 'publishing' });
              const finalTrack = await nostrClient.publishTrack(
                trackData,
                userProfile,
                uploadReport,
                batchTempKey
              );

              const isConfirmed = finalTrack.lastPublishReport?.results.some(r => r.status === 'ok');
              
              await updateUploadLog(logId, { 
                status: isConfirmed ? 'success' : 'failed',
                publishReport: finalTrack.lastPublishReport,
                error: isConfirmed ? undefined : 'No relays acknowledged the event.'
              });

              updateItemMetadata(i, { status: 'success', resultTrack: finalTrack });
              onUploadSuccess(finalTrack);
            }
          } else if (item.resultTrack && item.resultTrack.image) {
            finalCoverUrl = item.resultTrack.image;
          }
        } catch (err: any) {
          console.error('Upload failed for', item.file.name, err);
          updateItemMetadata(i, { status: 'err', error: err?.message || 'Upload failed' });
          
          try {
            await updateUploadLog(logId, { status: 'failed', error: err?.message || 'Upload failed' });
          } catch (_) {}
        }

        // --- COMPANION FILE BLOCK ---
        if (item.companion) {
          let currentItem = queueRef.current[i];
          while (currentItem.companion?.status === 'encoding') {
            await new Promise(resolve => setTimeout(resolve, 100));
            currentItem = queueRef.current[i];
          }

          if (currentItem.companion?.file && currentItem.companion.status !== 'success') {
            const companionFile = currentItem.companion.file;
            const companionLogId = `log-companion-${item.id}-${Date.now()}`;
            
            try {
              updateCompanionMetadata(i, { status: 'hashing' });
              await new Promise(resolve => setTimeout(resolve, 15));
              const sha256HexComp = await calculateSHA256(companionFile);
              await new Promise(resolve => setTimeout(resolve, 10));

              const existingCompTrack = allLocalTracks.find(
                t => t.sha256 === sha256HexComp && !t.deleted && t.pubkey === userProfile.pubkey
              );

              if (existingCompTrack) {
                updateCompanionMetadata(i, { 
                  status: 'success', 
                  progress: 100, 
                  message: 'Already in library'
                });
                onUploadSuccess(existingCompTrack);
              } else {
                updateCompanionMetadata(i, { status: 'uploading', progress: 0 });
                
                let compUploadReport: any;
                let compCdnUrl = '';

                const tryUploadComp = async (server: string) => {
                  const cleanUrl = server.replace(/\/+$/, '');
                  const fileUrl = `${cleanUrl}/${sha256HexComp}`;
                  
                  try {
                    const checkRes = await fetch(fileUrl, { 
                      method: 'HEAD',
                      mode: 'cors',
                      cache: 'no-store',
                      credentials: 'omit',
                      redirect: 'follow'
                    });
                    const isHtmlComp = (checkRes.headers.get('content-type') || '').includes('text/html');

                    if (checkRes.ok && !isHtmlComp) {
                      return {
                        url: fileUrl,
                        server: cleanUrl,
                        sha256: sha256HexComp,
                        reused: true
                      };
                    }
                  } catch (_) {}

                  const report = await nostrClient.uploadToBlossom(companionFile, sha256HexComp, (p) => {
                    updateCompanionMetadata(i, { progress: p });
                    if (taskId && onTaskUpdate) {
                      const baseProgress = (i / queue.length) * 100;
                      const stepProgress = (p / queue.length);
                      onTaskUpdate(taskId, Math.round(baseProgress + stepProgress));
                    }
                  }, batchTempKey, server);
                  return { ...report, reused: false };
                };

                if (currentMainBlossom) {
                  try {
                    const result = await tryUploadComp(currentMainBlossom);
                    compUploadReport = result;
                    compCdnUrl = result.url;
                    if (result.reused) updateCompanionMetadata(i, { progress: 100, message: 'Reused' });
                  } catch (err) {
                    console.warn(`Chosen Blossom ${currentMainBlossom} failed for companion, searching new...`, err);
                    currentMainBlossom = null;
                  }
                }

                if (!currentMainBlossom) {
                  for (const server of candidates) {
                    try {
                      const result = await tryUploadComp(server);
                      compUploadReport = result;
                      compCdnUrl = result.url;
                      currentMainBlossom = server;
                      if (result.reused) updateCompanionMetadata(i, { progress: 100, message: 'Reused' });
                      break;
                    } catch (_) {}
                  }
                }

                if (!compUploadReport) {
                  throw new Error('All Blossom servers failed for companion upload.');
                }

                nostrClient.mirrorToAllBlossomServers(compCdnUrl, sha256HexComp, batchTempKey, companionFile.size);

                const calcBitrateComp = item.duration > 0 ? Math.round((companionFile.size * 8) / (item.duration * 1000)) : 0;
                const finalDiscNumberComp = (item.discNumber === '1' || item.discNumber === '1/1') ? '' : item.discNumber.split('/')[0];

                const trackDataComp = {
                  title: item.title,
                  artist: item.artist,
                  albumArtist: item.albumArtist,
                  album: item.album,
                  url: compCdnUrl,
                  duration: item.duration,
                  size: companionFile.size,
                  bitrate: `${calcBitrateComp}kbps`,
                  sha256: sha256HexComp,
                  image: finalCoverUrl,
                  genre: item.genre,
                  trackNumber: item.trackNumber,
                  discNumber: finalDiscNumberComp,
                  year: item.year,
                  mime: companionFile.type,
                  format: 'mp3'
                };

                await saveUploadLog({
                  id: companionLogId,
                  trackData: trackDataComp,
                  uploadReport: compUploadReport,
                  status: 'pending',
                  createdAt: Math.floor(Date.now() / 1000)
                });
                loadHistory();

                updateCompanionMetadata(i, { status: 'publishing' });
                const finalTrackComp = await nostrClient.publishTrack(
                  trackDataComp,
                  userProfile,
                  compUploadReport,
                  batchTempKey
                );

                const isConfirmedComp = finalTrackComp.lastPublishReport?.results.some(r => r.status === 'ok');
                
                await updateUploadLog(companionLogId, { 
                  status: isConfirmedComp ? 'success' : 'failed',
                  publishReport: finalTrackComp.lastPublishReport,
                  error: isConfirmedComp ? undefined : 'No relays acknowledged.'
                });

                updateCompanionMetadata(i, { status: 'success' });
                onUploadSuccess(finalTrackComp);
              }
            } catch (errComp: any) {
              console.error('Companion upload failed', errComp);
              updateCompanionMetadata(i, { status: 'err', error: errComp?.message || 'Upload failed' });
            }
          }
        }

        if (i < queue.length - 1) {
          await nostrClient.sleep(350);
        }
        loadHistory();
      }

      if (taskId && onTaskComplete) {
        onTaskComplete(taskId, `Successfully uploaded ${queue.length} ${queue.length === 1 ? 'song' : 'songs'}!`);
      }
    } catch (batchErr: any) {
      if (taskId && onTaskFail) {
        onTaskFail(taskId, batchErr?.message || 'Batch upload failed');
      }
    }

    setGlobalStatus('success');
    onUploadStatusChange?.(false);
  }, [
    userProfile, queue, updateItemMetadata, updateCompanionMetadata, 
    onUploadSuccess, onUploadStatusChange, onTaskStart, onTaskUpdate, 
    onTaskComplete, onTaskFail, setGlobalStatus, onCloneTrack
  ]);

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
    dragActive,
    setDragActive,
    isAutoFilling,
    showReportFor,
    setShowReportFor,
    activeTab,
    setActiveTab,
    viewMode,
    setViewMode,
    selectedAlbumId,
    setSelectedAlbumId,
    uploadHistory,
    magicFixSummary,
    magicFixes,
    showMagicFixPreview,
    setShowMagicFixPreview,
    virtualStart,
    setVirtualStart,
    virtualEnd,
    setVirtualEnd,
    showDedupModal,
    setShowDedupModal,
    metadataMatches,
    selectedMatches,
    setSelectedMatches,
    isPreviewing,
    setIsPreviewing,
    albumQueueGroups,
    selectedAlbumGroup,
    loadHistory,
    removeItem,
    revokeCoverUrls,
    applyMagicFixes,
    handleDrag,
    handleDrop,
    handleFileChange,
    updateItemMetadata,
    updateAlbumGroupMetadata,
    autoFillMetadata,
    applyFieldToAll,
    applyCoverToAll,
    handleRetry,
    handleBatchUpload,
    handleApplyDedup
  };
}

function idxExists<T>(arr: T[], idx: number): boolean {
  return idx >= 0 && idx < arr.length;
}
