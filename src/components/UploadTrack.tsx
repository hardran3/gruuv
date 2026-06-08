/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, memo, useCallback, useMemo } from 'react';
import { 
  UploadCloud, 
  Music, 
  AlertTriangle, 
  CheckCircle, 
  Disc, 
  Loader, 
  Wand2, 
  Trash2, 
  Plus, 
  FileAudio,
  Star,
  Check,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  Settings2,
  Play,
  Info,
  Server,
  Network,
  X,
  History,
  RotateCcw,
  ExternalLink,
  XCircle,
  AlertCircle,
  Clock
} from 'lucide-react';
import { nostrClient, bytesToHex } from '../utils/nostr';
import AlbumArt from './AlbumArt';
import { Track, NostrProfile, PublishReport, UploadReport, UploadQueueItem, CompanionFile } from '../types';
import { sha256 } from 'js-sha256';
import { generateSecretKey } from 'nostr-tools/pure';
import { saveUploadLog, getUploadLogs, updateUploadLog, cleanupUploadHistory, deleteUploadLog, getAllTracks } from '../utils/db';
import VerificationReportModal from './VerificationReportModal';
import UploadSuccessItem from './UploadSuccessItem';

// Helper to decode ID3 Text frames based on encoding byte
function parseTextFrame(frameData: Uint8Array): string {
  if (frameData.length <= 1) return "";
  const encoding = frameData[0];
  const stringData = frameData.subarray(1);
  
  try {
    let decoder: TextDecoder;
    if (encoding === 0) {
      decoder = new TextDecoder("windows-1252");
    } else if (encoding === 1) {
      decoder = new TextDecoder("utf-16");
    } else if (encoding === 2) {
      decoder = new TextDecoder("utf-16be");
    } else if (encoding === 3) {
      decoder = new TextDecoder("utf-8");
    } else {
      decoder = new TextDecoder("utf-8");
    }
    const decoded = decoder.decode(stringData);
    return decoded.replace(/\0+$/, "").trim();
  } catch (e) {
    console.error("Failed to decode ID3 text frame:", e);
    return "";
  }
}

// Helper to extract embedded cover art image from ID3 APIC frame
function parseAPICFrame(frameData: Uint8Array): string | undefined {
  if (frameData.length < 10) return undefined;
  
  try {
    // 1. Find null terminator for MIME type (starts at offset 1)
    let mimeEnd = 1;
    while (mimeEnd < frameData.length && frameData[mimeEnd] !== 0) {
      mimeEnd++;
    }
    const mimeTypeBytes = frameData.subarray(1, mimeEnd);
    const mimeType = new TextDecoder("ascii").decode(mimeTypeBytes) || "image/jpeg";
    
    // 2. Discover image start offset using JPEG/PNG/GIF signature search.
    let imgStart = -1;
    const startSearch = mimeEnd + 2;
    
    for (let i = startSearch; i < frameData.length - 3; i++) {
      if (frameData[i] === 0xFF && frameData[i+1] === 0xD8 && frameData[i+2] === 0xFF) {
        imgStart = i;
        break;
      }
      if (frameData[i] === 0x89 && frameData[i+1] === 0x50 && frameData[i+2] === 0x4E && frameData[i+3] === 0x47) {
        imgStart = i;
        break;
      }
      if (frameData[i] === 0x47 && frameData[i+1] === 0x49 && frameData[i+2] === 0x46) {
        imgStart = i;
        break;
      }
    }
    
    if (imgStart !== -1) {
      const imgData = frameData.subarray(imgStart);
      const blob = new Blob([imgData], { type: mimeType });
      return URL.createObjectURL(blob);
    }
  } catch (e) {
    console.error("Failed parsing APIC cover-art frame:", e);
  }
  return undefined;
}

const calculateSHA256 = async (blob: Blob): Promise<string> => {
  try {
    if (window.crypto && window.crypto.subtle) {
      const arrayBuffer = await blob.arrayBuffer();
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      return hashHex;
    }
  } catch (e) {
    console.warn("Native Web Crypto SHA-256 failed, falling back to JS library:", e);
  }
  const arrayBuffer = await blob.arrayBuffer();
  return sha256(arrayBuffer);
};

// Global Parser function to grab tag structures from sliced binary arrays
async function parseID3Tags(file: File): Promise<{ title?: string; artist?: string; albumArtist?: string; album?: string; genre?: string; coverUrl?: string; trackNumber?: string; discNumber?: string; year?: string; tagSize?: number }> {
  const tags: { title?: string; artist?: string; albumArtist?: string; album?: string; genre?: string; coverUrl?: string; trackNumber?: string; discNumber?: string; year?: string; tagSize?: number } = {};
  
  try {
    const sliceSize = Math.min(file.size, 5 * 1024 * 1024); // slice first 5MB
    const buffer = await file.slice(0, sliceSize).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    
    if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
      return tags;
    }
    
    const majorVersion = bytes[3];
    const tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    tags.tagSize = tagSize + 10; // Header is 10 bytes
    
    let offset = 10;
    const end = Math.min(tagSize + 10, bytes.length);
    
    while (offset < end - 10) {
      if (bytes[offset] === 0) break;
      
      let frameId = "";
      for (let i = 0; i < 4; i++) {
        const charCode = bytes[offset + i];
        if ((charCode >= 65 && charCode <= 90) || (charCode >= 48 && charCode <= 57)) {
          frameId += String.fromCharCode(charCode);
        } else {
          break;
        }
      }
      
      if (frameId.length < 4) break;
      
      const b0 = bytes[offset + 4];
      const b1 = bytes[offset + 5];
      const b2 = bytes[offset + 6];
      const b3 = bytes[offset + 7];
      
      let frameSize = 0;
      if (majorVersion === 4) {
        frameSize = ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
      } else {
        frameSize = (b0 << 24) | (b1 << 16) | (b2 << 8) | b3;
      }
      
      if (frameSize <= 0 || offset + 10 + frameSize > bytes.length) {
        break;
      }
      
      const frameData = bytes.subarray(offset + 10, offset + 10 + frameSize);
      
      if (frameId === "TIT2") {
        tags.title = parseTextFrame(frameData);
      } else if (frameId === "TPE1") {
        tags.artist = parseTextFrame(frameData);
      } else if (frameId === "TPE2") {
        tags.albumArtist = parseTextFrame(frameData);
      } else if (frameId === "TALB") {
        tags.album = parseTextFrame(frameData);
      } else if (frameId === "TRCK") {
        tags.trackNumber = parseTextFrame(frameData);
      } else if (frameId === "TPOS") {
        const rawDisk = parseTextFrame(frameData);
        const d = rawDisk.split('/')[0];
        if (rawDisk !== '1' && rawDisk !== '1/1') tags.discNumber = d;
      } else if (frameId === "TCON") {
        const parsedGenre = parseTextFrame(frameData);
        tags.genre = parsedGenre.replace(/^\(\d+\)/, "").trim();
      } else if (frameId === "TYER" || frameId === "TDRC") {
        const parsedYear = parseTextFrame(frameData);
        if (parsedYear) {
          const match = parsedYear.match(/\d{4}/);
          if (match) tags.year = match[0];
        }
      } else if (frameId === "APIC") {
        tags.coverUrl = parseAPICFrame(frameData);
      }
      
      offset += 10 + frameSize;
    }
  } catch (err) {
    console.warn("Studio Tag Parser error:", err);
  }
  
  return tags;
}

async function parseAudioMetadata(file: File): Promise<{ title?: string; artist?: string; albumArtist?: string; album?: string; genre?: string; coverUrl?: string; trackNumber?: string; discNumber?: string; year?: string; tagSize?: number }> {
  const result: { title?: string; artist?: string; albumArtist?: string; album?: string; genre?: string; coverUrl?: string; trackNumber?: string; discNumber?: string; year?: string; tagSize?: number } = {};
  
  const jsmediatags = (window as any).jsmediatags;
  if (jsmediatags) {
    try {
      const tags: any = await new Promise((resolve, reject) => {
        jsmediatags.read(file, {
          onSuccess: (tag: any) => resolve(tag.tags),
          onError: (error: any) => reject(error)
        });
      });
      
      if (tags) {
        if (tags.title) result.title = tags.title;
        if (tags.artist) result.artist = tags.artist;
        if (tags.band) result.albumArtist = tags.band; // jsmediatags maps TPE2 to 'band'
        if (tags.album) result.album = tags.album;
        if (tags.genre) result.genre = tags.genre;
        if (tags.track) result.trackNumber = tags.track.toString();
        if (tags.disk) {
          const d = tags.disk.toString();
          if (d !== '1' && d !== '1/1') result.discNumber = d;
        }
        if (tags.year) result.year = tags.year.toString();
        
        // Supplement missing info from our more robust local parser
        const id3v2 = await parseID3Tags(file);
        if (id3v2.tagSize) result.tagSize = id3v2.tagSize;
        if (!result.albumArtist && id3v2.albumArtist) result.albumArtist = id3v2.albumArtist;
        if (!result.year && id3v2.year) result.year = id3v2.year;
        if (!result.discNumber && id3v2.discNumber && id3v2.discNumber !== '1' && id3v2.discNumber !== '1/1') result.discNumber = id3v2.discNumber;
        if (!result.trackNumber && id3v2.trackNumber) result.trackNumber = id3v2.trackNumber;

        if (tags.picture) {
          try {
            const { data, format } = tags.picture;
            const byteArray = new Uint8Array(data);
            const blob = new Blob([byteArray], { type: format });
            result.coverUrl = URL.createObjectURL(blob);
          } catch (picErr) {
            console.warn('Error parsing embedded picture bytes:', picErr);
          }
        }
        return result;
      }
    } catch (err) {
      console.warn('jsmediatags parse failed, using offline fallback:', err);
    }
  }

  try {
    const fallbackTags = await parseID3Tags(file);
    return fallbackTags;
  } catch (fallbackErr) {
    console.warn('Fallback tag parser failed:', fallbackErr);
  }
  return result;
}

interface UploadQueueItemRowProps {
  item: UploadQueueItem;
  idx: number;
  isSelected: boolean;
  globalStatus: string;
  onSelect: (idx: number) => void;
  onRemove: (idx: number) => void;
}

const UploadQueueItemRow = memo(function UploadQueueItemRow({
  item,
  idx,
  isSelected,
  globalStatus,
  onSelect,
  onRemove
}: UploadQueueItemRowProps) {
  const isFlac = item.file.name.toLowerCase().endsWith('.flac') || item.file.type === 'audio/flac';
  const hasCompanion = !!item.companion;

  return (
    <div style={{ height: '72px' }} className="w-full pb-2 animate-fade-in">
      <div
        onClick={() => globalStatus === 'idle' && onSelect(idx)}
        className={`h-[64px] flex items-center px-3 rounded-xl border transition-all cursor-pointer group relative ${
          isSelected 
            ? 'bg-orange-500/10 border-orange-500/50' 
            : 'bg-[#20202A] border-white/5 hover:border-white/10'
        }`}
      >
        <div className="flex items-center gap-3 w-full">
          <div className="w-10 h-10 rounded-lg bg-black/20 border border-white/5 overflow-hidden shrink-0 relative flex items-center justify-center">
            {item.coverUrl ? (
              <AlbumArt src={item.coverUrl} className="w-full h-full object-cover" />
            ) : (
              <Music className={`w-5 h-5 ${isSelected ? 'text-orange-400' : 'text-zinc-700'}`} />
            )}
            
            {/* Status Overlay */}
            {(item.status !== 'pending' || (item.companion && item.companion.status !== 'pending')) && (
              <div className={`absolute inset-0 flex items-center justify-center ${
                item.status === 'success' ? 'bg-black/20' : 'bg-black/40'
              }`}>
                {(item.status === 'err' || item.companion?.status === 'err') ? (
                  <AlertTriangle className="w-5 h-5 text-rose-500 shadow-sm" />
                ) : 
                ((item.status === 'hashing' || item.status === 'uploading' || item.status === 'publishing') || 
                 (item.companion && (item.companion.status === 'hashing' || item.companion.status === 'uploading' || item.companion.status === 'publishing'))) ? (
                  <Loader className="w-5 h-5 text-orange-500 animate-spin shadow-sm" />
                ) : 
                (item.status === 'success' && (!item.companion || item.companion.status === 'success')) ? (
                  <CheckCircle className="w-5 h-5 text-emerald-500 shadow-sm" />
                ) : null}
              </div>
            )}
          </div>
          <div className="flex-1 text-left min-w-0 py-1">
            <p className="text-xs font-bold text-zinc-100 truncate leading-tight">{item.title || item.file.name}</p>
            <p className="text-[10px] text-zinc-500 font-mono truncate leading-tight mt-0.5">{item.artist}</p>
            <div className="flex items-center gap-2 mt-1">
              <div className="flex gap-1 shrink-0">
                {isFlac && (
                  <span className="text-[7px] font-black px-1 rounded bg-orange-500/10 text-orange-500 border border-orange-500/20 flex items-center gap-0.5">
                    FLAC
                    {(item.message === 'Reused file' || item.message === 'Already in library' || item.status === 'success') && (
                      <Check className="w-2 h-2" />
                    )}
                  </span>
                )}
                {hasCompanion && (
                  <span className={`text-[7px] font-black px-1 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center gap-0.5 ${item.companion?.status === 'encoding' ? 'animate-pulse' : ''}`}>
                    MP3
                    {(item.companion?.message === 'Reused' || item.companion?.message === 'Already in library' || item.companion?.status === 'success') && (
                      <Check className="w-2 h-2" />
                    )}
                  </span>
                )}
              </div>
              
              {(item.message || item.companion?.message) && (
                <div className="flex gap-1">
                  {item.message && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[8px] font-black uppercase tracking-wider shrink-0">
                      {item.message === 'Already in library' ? 'In Library' : 'Reused'}
                    </span>
                  )}
                  {item.companion?.message && item.companion.message !== item.message && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[8px] font-black uppercase tracking-wider shrink-0">
                      MP3: {item.companion.message === 'Already in library' ? 'In Library' : 'Reused'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {globalStatus === 'idle' && (
            <button
              onClick={(e) => { e.stopPropagation(); onRemove(idx); }}
              className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-rose-500/10 hover:text-rose-500 rounded transition-all border-none bg-transparent shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        
        {/* Dual Progress Bars - Pinned to bottom, extremely thin */}
        <div className="absolute bottom-0 left-0 right-0 flex flex-col gap-[1px]">
          {(item.status === 'uploading' || item.status === 'hashing') && (
            <div 
              className={`h-[1px] transition-all duration-300 ${item.status === 'hashing' ? 'bg-emerald-500/50' : 'bg-orange-500'}`} 
              style={{ width: `${item.progress || 0}%` }} 
            />
          )}
          {item.companion && (item.companion.status === 'uploading' || item.companion.status === 'hashing' || item.companion.status === 'encoding') && (
            <div 
              className={`h-[1px] transition-all duration-300 ${item.companion.status === 'encoding' ? 'bg-amber-500/50' : item.companion.status === 'hashing' ? 'bg-emerald-500/50' : 'bg-orange-500'}`} 
              style={{ width: `${item.companion.progress || 0}%` }} 
            />
          )}
        </div>
      </div>
    </div>
  );
});

interface UploadTrackProps {
  userProfile: NostrProfile | null;
  onUploadSuccess: (track: Track) => void;
  onDone?: () => void;
  onShowLogin?: () => void;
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
  onPlayTrack?: (track: Track) => void;
}

// Robust health check for any Blossom URL
async function verifyBlossomUrl(url: string, signal?: AbortSignal): Promise<boolean> {
  try {
    // CRITICAL: Use First-Byte Verification (Range: bytes=0-0)
    // HEAD requests are often faked by edge caches. A Range-GET forces the backend to find the file.
    const res = await fetch(url, { 
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'manual',
      headers: {
        'Range': 'bytes=0-0'
      },
      signal
    });
    
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isHtml = contentType.includes('text/html');

    // 206 = Partial Content (returned for Range requests)
    // 200 = Full Content (returned if server doesn't support Range but sends file)
    if (res.status === 206 || res.status === 200) {
      if (isHtml) {
        console.warn(`Health check REJECTED "Friendly 404" (HTML) for: ${url}`);
        return false;
      }
      return true;
    }

    if (res.status >= 300 && res.status < 400) {
      console.warn(`Health check REJECTED redirect [${res.status}] for: ${url}`);
      return false;
    }

    console.warn(`Health check FAILED [${res.status}] for: ${url}`);
    return false;
  } catch (e) {
    // Network errors or CORS failures
    return false;
  }
}

const UploadTrack = memo(function UploadTrack({
  userProfile,
  onUploadSuccess,
  onDone,
  onShowLogin,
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
  onCloneTrack,
  onPlayTrack
}: UploadTrackProps) {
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

  useEffect(() => {
    const worker = new Worker(
      new URL('../workers/upload.worker.ts', import.meta.url)
    );
    workerRef.current = worker;

    return () => {
      worker.terminate();
    };
  }, []);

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
  }, [setQueue]);

  const queueRef = useRef(queue);
  const ingestionSessionIdRef = useRef(0);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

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
  }, [revokeCoverUrls]);

  useEffect(() => {
    return () => {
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

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleShowReport = useCallback((track: Track) => {
    setShowReportFor(track);
  }, []);

  const handleCloseReport = useCallback(() => {
    setShowReportFor(null);
  }, []);

  useEffect(() => {
    cleanupUploadHistory();
    loadHistory();
  }, []);

  const loadHistory = async () => {
    const logs = await getUploadLogs();
    setUploadHistory(logs.sort((a, b) => b.createdAt - a.createdAt));
  };

  const prevQueueKeysRef = useRef<string>('');

  useEffect(() => {
    if (queue.length === 0 || globalStatus === 'uploading') {
      setMagicFixSummary(null);
      setMagicFixes(prev => prev.length === 0 ? prev : []);
      prevQueueKeysRef.current = '';
      return;
    }

    // Build a unique key representing the relevant metadata of the queue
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

      // We only send minimal data to worker to keep communication fast.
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

  if (!userProfile) {
    return (
      <div className="max-w-4xl mx-auto py-20 animate-fade-in">
        <div className="bg-[#16161E] border border-white/5 rounded-3xl p-12 text-center space-y-6 shadow-2xl">
          <div className="w-20 h-20 bg-rose-500/10 rounded-full flex items-center justify-center text-rose-500 mx-auto border border-rose-500/20">
            <UploadCloud className="w-10 h-10" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display font-black text-2xl text-white">Identity Required for Upload</h2>
            <p className="text-sm text-zinc-500 font-medium max-w-sm mx-auto">
              Uploading to the decentralized network requires an identity to sign your files and index them under your ID.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
            <button 
              onClick={() => onShowLogin?.()}
              className="px-8 py-3 bg-orange-500 text-white font-black text-sm uppercase rounded-xl hover:bg-orange-600 transition-all shadow-lg shadow-orange-500/20 border-none cursor-pointer"
            >
              Sign In Now
            </button>
            <button 
              onClick={onDone}
              className="px-8 py-3 bg-white/5 text-zinc-400 font-black text-sm uppercase rounded-xl hover:bg-white/10 transition-all border-none cursor-pointer"
            >
              Back to Explore
            </button>
          </div>
        </div>
      </div>
    );
  }

  const getAudioDuration = (audioFile: File): Promise<number> => {
    return new Promise((resolve) => {
      const audioUrl = URL.createObjectURL(audioFile);
      const audio = new Audio();
      audio.src = audioUrl;
      
      let resolved = false;
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve(240);
        }
      }, 2000);

      const cleanup = () => {
        clearTimeout(timeout);
        try {
          audio.pause();
        } catch (_) {}
        audio.src = "";
        try {
          audio.load();
        } catch (_) {}
        try {
          URL.revokeObjectURL(audioUrl);
        } catch (_) {}
      };

      audio.addEventListener('loadedmetadata', () => {
        if (!resolved) {
          resolved = true;
          const duration = audio.duration;
          cleanup();
          resolve(duration);
        }
      });

      audio.addEventListener('error', () => {
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve(240);
        }
      });
    });
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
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
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processSelectedFiles(Array.from(e.target.files));
    }
  };

  const processSelectedFiles = async (files: File[]) => {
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
          // Yield to event loop before calculations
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

          // Only perform metadata check if we have enough info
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
              } else {
                console.warn(`Dedup check found dead metadata match for "${metaMatch.title}", ignoring.`);
              }
            }
          }

          // 3. Check all known Blossom servers (parallel HEAD checks for hash)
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

      // Show deduplication review modal if metadata matches were found
      if (newMatches.size > 0 && ingestionSessionIdRef.current === currentSessionId) {
        setMetadataMatches(newMatches);
        setSelectedMatches(new Set(newMatches.keys()));
        setShowDedupModal(true);
      }
    };
    dedupCheck();
  };

  const updateItemMetadata = (index: number, updates: Partial<UploadQueueItem>) => {
    setQueue(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], ...updates };
      return updated;
    });
  };

  const updateAlbumGroupMetadata = (groupId: string, updates: Partial<UploadQueueItem>) => {
    const group = albumQueueGroups.find(g => g.id === groupId);
    if (!group) return;
    const memberIds = new Set(group.tracks.map(t => t.id));
    setQueue(prev => prev.map(item => {
      if (memberIds.has(item.id)) {
        return { ...item, ...updates };
      }
      return item;
    }));
  };

  const updateCompanionMetadata = (index: number, updates: Partial<CompanionFile>) => {
    setQueue(prev => {
      const updated = [...prev];
      if (updated[index].companion) {
        updated[index] = { 
          ...updated[index], 
          companion: { ...updated[index].companion!, ...updates } 
        };
      }
      return updated;
    });
  };



  const autoFillMetadata = async (index: number) => {
    const item = queue[index];
    setIsAutoFilling(true);

    try {
      // 1. First, check our local database for ANY network track with this hash
      // This leverages metadata from ANY user who has previously uploaded this file.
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

      // 2. Fallback to iTunes API if no hash match found
      if (!item.title && !item.artist) {
        setIsAutoFilling(false);
        return;
      }
      
      const searchAlbum = item.album !== 'Single' ? item.album : '';
      const query = encodeURIComponent(`${item.title} ${item.artist} ${searchAlbum}`.trim());
      const res = await fetch(`https://itunes.apple.com/search?term=${query}&entity=song&limit=1`);
      const data = await res.json();
      
      if (data.results && data.results.length > 0) {
        const match = data.results[0];
        const updates: Partial<UploadQueueItem> = {};
        
        // Only fill fields that are genuinely missing — never overwrite ID3 tag data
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
  };

  const applyFieldToAll = (field: keyof UploadQueueItem) => {
    if (selectedIndex === -1) return;
    const value = queue[selectedIndex][field];
    if (value === undefined || value === null) return;
    setQueue(prev => prev.map(item => ({ ...item, [field]: value })));
  };

  const applyCoverToAll = () => applyFieldToAll('coverUrl');

  const handleRetry = async (log: any) => {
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
        // Mock a track object to notify the app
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
  };

  const handleBatchUpload = async () => {
    if (!userProfile) {
      alert('An identity is required to publish tracks. Please log in first.');
      return;
    }
    setGlobalStatus('uploading');
    onUploadStatusChange?.(true);

    const taskId = onTaskStart?.(`Uploading ${queue.length} ${queue.length === 1 ? 'song' : 'songs'}...`);

    // Paranoia Mode: Generate a fresh anonymous identity for this entire batch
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
    
    // Dynamic Blossom Server Management
    const candidates = [...nostrClient.getAllBlossomServers()].sort(() => Math.random() - 0.5);
    let currentMainBlossom: string | null = null;

    // Cache library tracks once before the loop
    const allLocalTracks = await getAllTracks();
    const processedCovers = new Map<string, string>(); // inputUrl -> blossomUrl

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
            // No companion processing for cloned tracks
            continue;
          }
        }

        const logId = `log-${item.id}-${Date.now()}`;
        let finalCoverUrl = item.coverUrl || '';

        try {
          // --- PRIMARY FILE BLOCK ---
          if (item.status !== 'success') {
            // 1. Hash
            updateItemMetadata(i, { status: 'hashing' });
            await new Promise(resolve => setTimeout(resolve, 15));
            const sha256Hex = await calculateSHA256(item.file);
            await new Promise(resolve => setTimeout(resolve, 10));

            // Check if track with this hash already exists in our library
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
              // CORRECT: Use permanent artwork from the library or nothing.
              // NEVER fallback to the temporary item.coverUrl (blob:).
              finalCoverUrl = (existingTrack.image && !existingTrack.image.startsWith('blob:') && !existingTrack.image.includes('1514525253161-7a46d19cd819')) 
                ? existingTrack.image 
                : '';
            } else {
              // 2. Upload (Dynamic Failover)
              updateItemMetadata(i, { status: 'uploading', progress: 0 });
              
              let uploadReport: UploadReport | undefined;
              let fileCdnUrl = '';
              
              const tryUpload = async (server: string) => {
                const cleanUrl = server.replace(/\/+$/, '');
                const fileUrl = `${cleanUrl}/${sha256Hex}`;

                // Check if already exists on this server (standardized verification)
                const alreadyExists = await verifyBlossomUrl(fileUrl);
                if (alreadyExists) {
                  return {
                    url: fileUrl,
                    server: cleanUrl,
                    sha256: sha256Hex,
                    reused: true
                  };
                }

                // Try upload
                const report = await nostrClient.uploadToBlossom(item.file, sha256Hex, (p) => {

                  updateItemMetadata(i, { progress: p });
                  // Sub-task progress update
                  if (taskId && onTaskUpdate) {
                    const baseProgress = (i / queue.length) * 100;
                    const stepProgress = (p / queue.length);
                    onTaskUpdate(taskId, Math.round(baseProgress + stepProgress));
                  }
                }, batchTempKey, server);
                return { ...report, reused: false };
              };

              // Logic: Try current main, if fails or not set, search candidates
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
                  if (server === failedServer) continue; // Skip the one that just failed as main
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
                // Check batch cache first to avoid redundant uploads/mirrors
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

                      // Check if cover art already exists on current main Blossom server
                      const cleanMain = currentMainBlossom!.replace(/\/+$/, '');
                      const coverCheckUrl = `${cleanMain}/${artSha256}`;

                      const coverExists = await verifyBlossomUrl(coverCheckUrl);

                      if (coverExists) {
                        finalCoverUrl = coverCheckUrl;
                      } else {
                        const coverReport = await nostrClient.uploadToBlossom(artFile, artSha256, undefined, batchTempKey, currentMainBlossom!);
                        if (coverReport.url) finalCoverUrl = coverReport.url;
                      }
                      
                      // Cache the result for subsequent tracks in this batch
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

              // 4. Background Mirroring to all OTHER servers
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

              // Save PENDING log to DB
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

              // Check if publication was actually confirmed by at least one relay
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
          
          // If we have a log ID, mark it as failed in history too
          try {
            await updateUploadLog(logId, { status: 'failed', error: err?.message || 'Upload failed' });
          } catch (_) {}
        }

        // --- COMPANION FILE BLOCK ---
        if (item.companion) {
          // Wait for encoding to finish if still in progress
          let currentItem = queueRef.current[i];
          while (currentItem.companion?.status === 'encoding') {
            await new Promise(resolve => setTimeout(resolve, 100));
            currentItem = queueRef.current[i];
          }

          if (currentItem.companion?.file && currentItem.companion.status !== 'success') {
            const companionFile = currentItem.companion.file;
            const companionLogId = `log-companion-${item.id}-${Date.now()}`;
            
            try {
              // 1. Hash (Companion)
              updateCompanionMetadata(i, { status: 'hashing' });
              await new Promise(resolve => setTimeout(resolve, 15));
              const sha256HexComp = await calculateSHA256(companionFile);
              await new Promise(resolve => setTimeout(resolve, 10));

              // Check if track with this hash already exists in our library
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
                // 2. Upload (Companion - use currentMainBlossom)
                updateCompanionMetadata(i, { status: 'uploading', progress: 0 });
                
                let compUploadReport: UploadReport | undefined;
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
                    // Sub-task progress update
                    if (taskId && onTaskUpdate) {
                      const baseProgress = (i / queue.length) * 100;
                      const stepProgress = (p / queue.length);
                      onTaskUpdate(taskId, Math.round(baseProgress + stepProgress));
                    }
                  }, batchTempKey, server);
                  return { ...report, reused: false };
                };

                // Use existing main, or find new if needed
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

                // 3. Cover Art (Already handled in primary block or skipped if mirrored)

                // 4. Background Mirroring for Companion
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

                // Save PENDING log to DB
                await saveUploadLog({
                  id: companionLogId,
                  trackData: trackDataComp,
                  uploadReport: compUploadReport,
                  status: 'pending',
                  createdAt: Math.floor(Date.now() / 1000)
                });
                loadHistory();

                // 4. Publish (Companion)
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

        // Add a small delay between tracks if more are in queue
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
  };

  const handleApplyDedup = () => {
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
  };

  const selectedItem = selectedIndex !== -1 ? queue[selectedIndex] : null;
  const isAllSuccess = queue.length > 0 && queue.every(item => item.status === 'success');

  if (globalStatus === 'success' && isAllSuccess) {
    return (
      <div className="max-w-4xl mx-auto space-y-8 pb-12 animate-fade-in">
        <div className="text-center space-y-4">
          <div className="h-20 w-20 rounded-full bg-orange-500/10 border-2 border-orange-500 flex items-center justify-center text-orange-400 mx-auto shadow-[0_0_30px_rgba(249,115,22,0.3)]">
            <CheckCircle className="w-10 h-10" />
          </div>
          <h2 className="font-display font-black text-white text-3xl">Batch Upload Successful!</h2>
          <p className="text-zinc-400 font-semibold">{queue.length} tracks have been published to the network.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {queue.map(item => (
            <UploadSuccessItem 
              key={item.id} 
              item={item} 
              onShowReport={handleShowReport} 
            />
          ))}
        </div>

        <div className="flex justify-center gap-4 pt-4">
          <button
            onClick={onDone}
            className="px-8 py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-black text-sm uppercase rounded-xl shadow-lg shadow-orange-500/20 hover:scale-[1.02] transition-all cursor-pointer border-none"
          >
            Done & View Library
          </button>
          <button
            onClick={() => {
              revokeCoverUrls(queue.map(item => item.coverUrl), []);
              ingestionSessionIdRef.current++;
              setQueue([]);
              setSelectedIndex(-1);
              setGlobalStatus('idle');
            }}
            className="px-8 py-3 bg-[#20202A] text-zinc-300 font-black text-sm uppercase rounded-xl hover:bg-[#2A2A38] transition-all cursor-pointer border-none"
          >
            Upload More
          </button>
        </div>

        {/* Verification Report Modal */}
        {showReportFor && (
          <VerificationReportModal 
            track={showReportFor} 
            onClose={handleCloseReport} 
          />
        )}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12 text-left font-sans">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileChange}
        accept="audio/*"
        className="hidden"
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-2">
        <div className="space-y-1">
          <h2 className="text-3xl font-display font-black text-white tracking-tight uppercase italic">Upload & Publish</h2>
          <p className="text-sm text-zinc-500 font-medium">Distribute your audio to Blossom servers and index on Nostr.</p>
        </div>

        <div className="flex items-center gap-1 bg-[#16161E] p-1 rounded-xl border border-white/5">
          <button 
            onClick={() => setActiveTab('upload')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black uppercase transition-all cursor-pointer ${
              activeTab === 'upload' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Upload Queue
          </button>
          <button 
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black uppercase transition-all cursor-pointer ${
              activeTab === 'history' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Upload History
          </button>
        </div>
      </div>

      {activeTab === 'history' ? (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-[#16161E] border border-white/5 rounded-3xl overflow-hidden shadow-2xl">
            <div className="px-8 py-6 border-b border-white/5 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-display font-black text-white tracking-tight uppercase">Recent Uploads</h3>
                <p className="text-xs text-zinc-500 font-mono">Status of your music distributions from the last 7 days</p>
              </div>
              <button
                onClick={async () => {
                  if (confirm('Clear all upload history?')) {
                    const logs = await getUploadLogs();
                    for (const log of logs) {
                      await deleteUploadLog(log.id);
                    }
                    loadHistory();
                  }
                }}
                className="text-[10px] font-black text-rose-500 hover:text-rose-400 uppercase tracking-widest cursor-pointer bg-transparent border-none"
              >
                Clear History
              </button>
            </div>

            <div className="divide-y divide-white/5">
              {uploadHistory.length === 0 ? (
                <div className="py-20 text-center space-y-3">
                  <Clock className="w-12 h-12 text-zinc-800 mx-auto" />
                  <p className="text-zinc-600 font-bold uppercase tracking-widest text-xs">No recent upload history</p>
                </div>
              ) : (
                uploadHistory.map((log) => (
                  <div key={log.id} className="px-8 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group hover:bg-white/2 transition-colors">
                    <div className="flex items-center gap-4 flex-1">
                      <div className="relative">
                        <AlbumArt 
                          src={log.trackData.image} 
                          className="w-12 h-12 rounded-lg object-cover border border-white/5"
                        />
                        {log.status === 'success' ? (
                          <div className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center text-white ring-2 ring-[#16161E]">
                            <CheckCircle className="w-3 h-3" />
                          </div>
                        ) : log.status === 'failed' ? (
                          <div className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-rose-500 flex items-center justify-center text-white ring-2 ring-[#16161E]">
                            <XCircle className="w-3 h-3" />
                          </div>
                        ) : (
                          <div className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-orange-500 flex items-center justify-center text-white ring-2 ring-[#16161E]">
                            <Loader className="w-3 h-3 animate-spin" />
                          </div>
                        )}
                      </div>
                      <div className="truncate">
                        <p className="text-sm font-bold text-white truncate">{log.trackData.title}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-[10px] text-zinc-500 font-mono uppercase truncate">{log.trackData.artist}</p>
                          <span className="text-[10px] text-zinc-700">•</span>
                          <p className="text-[10px] text-zinc-600 font-mono">{new Date(log.createdAt * 1000).toLocaleString()}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      {log.error && (
                        <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-rose-500/10 text-rose-500 text-[10px] font-bold">
                          <AlertCircle className="w-3 h-3" />
                          {log.error}
                        </div>
                      )}
                      
                      <div className="flex items-center gap-2">
                        <a 
                          href={log.trackData.url} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="p-2 text-zinc-500 hover:text-white transition-colors"
                          title="View on Blossom"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                        
                        {(log.status === 'failed' || log.status === 'pending') && (
                          <button
                            onClick={() => handleRetry(log)}
                            disabled={log.status === 'publishing'}
                            className="flex items-center gap-2 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer border-none shadow-lg shadow-orange-500/20 disabled:opacity-50"
                          >
                            <RotateCcw className={`w-3 h-3 ${log.status === 'publishing' ? 'animate-spin' : ''}`} />
                            Retry Broadcast
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <h3 className="font-display font-black text-white text-xl tracking-tight">Active Queue</h3>
              <p className="text-xs text-zinc-500 font-medium">Add tracks and prepare their metadata for indexing.</p>
            </div>
            {queue.length > 0 && globalStatus === 'idle' && (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2 bg-[#20202A] text-white rounded-xl text-xs font-bold hover:bg-[#2A2A38] transition-all border-none cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add More Files
              </button>
            )}
          </div>

          {magicFixSummary && queue.length > 0 && globalStatus === 'idle' && (
            <div className="bg-orange-500/10 border border-orange-500/20 rounded-2xl p-4 flex items-center justify-between animate-fade-in">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-orange-500/20 flex items-center justify-center text-orange-500">
                  <Star className="w-4 h-4" />
                </div>
                <p className="text-sm font-bold text-orange-400">{magicFixSummary}</p>
              </div>
              <button
                onClick={() => setShowMagicFixPreview(true)}
                className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all cursor-pointer shadow-lg shadow-orange-500/20 border-none"
              >
                <Eye className="w-3.5 h-3.5" />
                Review Fixes
              </button>
            </div>
          )}

          {showMagicFixPreview && (
            <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => setShowMagicFixPreview(false)}>
              <div className="bg-[#16161E] border border-white/10 rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl" onClick={e => e.stopPropagation()}>
                <div className="p-6 border-b border-white/5 flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center text-orange-500">
                      <Star className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-display font-black text-lg text-white">Magic Fix Preview</h3>
                      <p className="text-xs text-zinc-500 font-medium">{magicFixes.length} tracks will be updated</p>
                    </div>
                  </div>
                  <button onClick={() => setShowMagicFixPreview(false)} className="p-2 text-zinc-500 hover:text-white rounded-lg hover:bg-white/5 transition-all border-none bg-transparent cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-3">
                  {magicFixes.map(fix => {
                    const track = queue.find(q => q.id === fix.id);
                    if (!track) return null;
                    return (
                      <div key={fix.id} className="bg-[#20202A] rounded-xl border border-white/5 p-4 space-y-2">
                        <p className="text-xs font-bold text-zinc-200 truncate">{track.title || track.file.name}</p>
                        <div className="space-y-1">
                          {Object.entries(fix.updates).map(([field, value]) => {
                            if (field === 'coverUrl') {
                              return (
                                <div key={field} className="flex items-center gap-2 text-[11px]">
                                  <span className="text-zinc-500 font-bold uppercase w-24 shrink-0">Cover Art</span>
                                  <span className="text-orange-400 font-mono">→ Will be added</span>
                                </div>
                              );
                            }
                            const currentVal = (track as any)[field];
                            return (
                              <div key={field} className="flex items-center gap-2 text-[11px]">
                                <span className="text-zinc-500 font-bold uppercase w-24 shrink-0">{field === 'albumArtist' ? 'Album Artist' : field}</span>
                                {currentVal ? (
                                  <>
                                    <span className="text-zinc-600 font-mono line-through truncate">{currentVal}</span>
                                    <span className="text-zinc-600">→</span>
                                  </>
                                ) : (
                                  <span className="text-zinc-700 font-mono italic">empty</span>
                                )}
                                {currentVal && <span className="text-zinc-600"> </span>}
                                <span className="text-orange-400 font-mono truncate">{String(value)}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="p-6 border-t border-white/5 flex items-center justify-end gap-3 shrink-0">
                  <button
                    onClick={() => setShowMagicFixPreview(false)}
                    className="px-5 py-2.5 bg-[#20202A] text-zinc-300 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-[#2A2A38] transition-all cursor-pointer border-none"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => { applyMagicFixes(); setShowMagicFixPreview(false); }}
                    className="px-5 py-2.5 bg-gradient-to-r from-orange-500 to-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all cursor-pointer shadow-lg shadow-orange-500/20 border-none hover:opacity-95"
                  >
                    Apply All Fixes
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 bg-[#16161E] p-1 rounded-xl border border-white/5">
              <button 
                onClick={() => setViewMode('track')}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black uppercase transition-all cursor-pointer ${
                  viewMode === 'track' ? 'bg-[#20202A] text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 bg-transparent border-none'
                }`}
              >
                <Music className="w-3.5 h-3.5" />
                Track View
              </button>
              <button 
                onClick={() => setViewMode('album')}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black uppercase transition-all cursor-pointer ${
                  viewMode === 'album' ? 'bg-[#20202A] text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 bg-transparent border-none'
                }`}
              >
                <Disc className="w-3.5 h-3.5" />
                Album View
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Queue List */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-[#16161E] rounded-2xl border border-white/5 overflow-hidden flex flex-col max-h-[600px]">
            <div className="p-4 border-b border-white/5 bg-white/2 flex items-center justify-between">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                <Music className="w-3.5 h-3.5" />
                Upload Queue ({queue.length})
              </h3>
              {queue.length > 0 && globalStatus === 'idle' && (
                <div className="flex items-center gap-3">
                  {queue.some(item => item.message === 'Already in library') && (
                    <button 
                      onClick={() => {
                        setQueue(prev => {
                          const toRemove = prev.filter(item => item.message === 'Already in library');
                          const filtered = prev.filter(item => item.message !== 'Already in library');
                          revokeCoverUrls(toRemove.map(item => item.coverUrl), filtered);
                          if (selectedIndex >= filtered.length) {
                            setSelectedIndex(filtered.length - 1);
                          }
                          return filtered;
                        });
                      }}
                      className="text-[10px] font-bold text-orange-400 hover:text-orange-300 border-none bg-transparent cursor-pointer"
                    >
                      Clear In Library
                    </button>
                  )}
                  <button 
                    onClick={() => {
                      revokeCoverUrls(queue.map(item => item.coverUrl), []);
                      ingestionSessionIdRef.current++;
                      setQueue([]);
                      setSelectedIndex(-1);
                    }}
                    className="text-[10px] font-bold text-rose-500 hover:text-rose-400 border-none bg-transparent cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              )}



            </div>

            <div 
              className="flex-1 overflow-y-auto p-2"
              onScroll={(e) => {
                if (viewMode !== 'track' || queue.length <= 50) return;
                const el = e.currentTarget;
                const ITEM_HEIGHT = 60;
                const scrollTop = el.scrollTop;
                const containerHeight = el.clientHeight;
                const newStart = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - 5);
                const visibleCount = Math.ceil(containerHeight / ITEM_HEIGHT) + 10;
                const newEnd = Math.min(queue.length, newStart + visibleCount);
                if (newStart !== virtualStart || newEnd !== virtualEnd) {
                  setVirtualStart(newStart);
                  setVirtualEnd(newEnd);
                }
              }}
            >
              {queue.length === 0 ? (
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="py-12 flex flex-col items-center justify-center text-center space-y-3 cursor-pointer group"
                >
                  <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center text-zinc-600 group-hover:text-orange-500 transition-colors">
                    <FileAudio className="w-6 h-6" />
                  </div>
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">No tracks selected</p>
                </div>
              ) : viewMode === 'album' ? (
                albumQueueGroups.map((group) => (
                  <div
                    key={group.id}
                    onClick={() => {
                      if (globalStatus === 'idle') {
                        setSelectedAlbumId(group.id);
                        setSelectedIndex(-1);
                      }
                    }}
                    className={`p-3 rounded-xl border transition-all cursor-pointer group relative mb-2 ${
                      selectedAlbumId === group.id 
                        ? 'bg-orange-500/10 border-orange-500/50' 
                        : 'bg-[#20202A] border-white/5 hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#16161E] border border-white/5 shrink-0 flex items-center justify-center">
                        {group.coverUrl ? (
                          <AlbumArt src={group.coverUrl} className="w-full h-full object-cover" alt="Album Art" />
                        ) : (
                          <Disc className="w-4 h-4 text-zinc-600" />
                        )}
                      </div>
                      <div className="truncate flex-1 text-left">
                        <p className="text-xs font-bold text-zinc-100 truncate">{group.albumName}</p>
                        <p className="text-[10px] text-zinc-500 font-mono mt-0.5 truncate">{group.albumArtist} • {group.tracks.length} tracks</p>
                      </div>
                      {globalStatus === 'idle' && (
                        <button
                          onClick={(e) => { 
                            e.stopPropagation(); 
                            const trackIds = new Set(group.tracks.map(t => t.id));
                            setQueue(prev => {
                              const toRemove = prev.filter(t => trackIds.has(t.id));
                              const filtered = prev.filter(t => !trackIds.has(t.id));
                              revokeCoverUrls(toRemove.map(t => t.coverUrl), filtered);
                              return filtered;
                            });
                            if (selectedAlbumId === group.id) setSelectedAlbumId(null);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-rose-500/10 hover:text-rose-500 rounded transition-all border-none bg-transparent shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              ) : queue.length <= 50 ? (
                queue.map((item, idx) => (
                  <UploadQueueItemRow
                    key={item.id}
                    item={item}
                    idx={idx}
                    isSelected={selectedIndex === idx}
                    globalStatus={globalStatus}
                    onSelect={setSelectedIndex}
                    onRemove={removeItem}
                  />
                ))
              ) : (
                <>
                  <div style={{ height: `${virtualStart * 60}px` }} />
                  {queue.slice(virtualStart, virtualEnd).map((item, i) => {
                    const idx = virtualStart + i;
                    return (
                      <UploadQueueItemRow
                        key={item.id}
                        item={item}
                        idx={idx}
                        isSelected={selectedIndex === idx}
                        globalStatus={globalStatus}
                        onSelect={setSelectedIndex}
                        onRemove={removeItem}
                      />
                    );
                  })}
                  <div style={{ height: `${(queue.length - virtualEnd) * 60}px` }} />
                </>
              )}
            </div>

            {queue.length > 0 && (
              <div className="p-4 bg-white/2 border-t border-white/5">
                <button
                  disabled={globalStatus === 'uploading' || queue.length === 0}
                  onClick={handleBatchUpload}
                  className={`w-full py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-all shadow-lg border-none cursor-pointer ${
                    globalStatus === 'uploading' 
                      ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                      : 'bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-orange-500/20 hover:opacity-95'
                  }`}
                >
                  {globalStatus === 'uploading' ? 'Uploading Batch...' : `Publish ${queue.length} Tracks`}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Editor or Dropzone */}
        <div className="lg:col-span-8">
          {queue.length === 0 ? (
            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`h-[400px] border-2 border-dashed rounded-3xl flex flex-col items-center justify-center space-y-6 transition-all cursor-pointer ${
                dragActive
                  ? 'border-orange-500 bg-orange-500/5'
                  : 'border-white/5 bg-[#16161E] hover:border-orange-500/20 hover:bg-[#1C1C26]'
              }`}
              >
              <div className="h-20 w-20 rounded-full bg-[#12121A] border border-white/5 flex items-center justify-center text-orange-400 group-hover:scale-110 transition-transform shadow-2xl">
                <UploadCloud className="w-10 h-10" />
              </div>
              <div className="text-center space-y-2">
                <h4 className="font-display font-black text-xl text-white">Select multiple audio tracks</h4>
                <p className="text-xs text-zinc-500 font-mono">Drag and drop or click to browse files</p>
              </div>
              <div className="flex gap-4">
                {['MP3', 'WAV', 'FLAC', 'M4A'].map(ext => (
                  <span key={ext} className="px-3 py-1 bg-white/5 rounded-lg text-[10px] font-bold text-zinc-600 border border-white/5">{ext}</span>
                ))}
              </div>
            </div>
          ) : viewMode === 'album' && selectedAlbumGroup ? (
            <div className="bg-[#16161E] rounded-2xl border border-white/5 p-8 space-y-8 animate-fade-in relative overflow-hidden">
              <div className="absolute -top-24 -right-24 w-64 h-64 bg-orange-500/5 blur-[100px] rounded-full pointer-events-none" />
              
              <div className="flex flex-col md:flex-row gap-8 items-start">
                <div className="w-full md:w-48 space-y-4">
                  <div className="aspect-square rounded-2xl bg-[#20202A] border border-white/5 overflow-hidden group relative shadow-2xl">
                    {selectedAlbumGroup.coverUrl ? (
                      <AlbumArt src={selectedAlbumGroup.coverUrl} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-zinc-700">
                        <Disc className="w-16 h-16 animate-pulse" />
                        <span className="text-[10px] font-bold uppercase mt-2">No Cover</span>
                      </div>
                    )}
                    {globalStatus === 'idle' && (
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center p-4 text-center">
                        <p className="text-[10px] font-bold text-white mb-2 uppercase">Custom Art URL</p>
                        <input 
                          type="text" 
                          value={selectedAlbumGroup.coverUrl}
                          onChange={(e) => updateAlbumGroupMetadata(selectedAlbumGroup.id, { coverUrl: e.target.value })}
                          className="w-full bg-white/10 border-none rounded p-1.5 text-[10px] text-white focus:ring-1 focus:ring-orange-500 mb-2"
                        />
                      </div>
                    )}
                  </div>
                  
                  <div className="p-3 bg-black/20 rounded-xl border border-white/5 space-y-2">
                    <p className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">Album Info</p>
                    <p className="text-[11px] text-zinc-300 font-mono truncate">{selectedAlbumGroup.tracks.length} Tracks</p>
                  </div>
                </div>

                <div className="flex-1 space-y-6 w-full">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-xl text-white">Album Metadata (Batch Edit)</h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Album Name</label>
                      <input
                        type="text"
                        value={selectedAlbumGroup.albumName === 'Single' ? '' : selectedAlbumGroup.albumName}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateAlbumGroupMetadata(selectedAlbumGroup.id, { album: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Album Artist</label>
                      <input
                        type="text"
                        value={selectedAlbumGroup.albumArtist}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateAlbumGroupMetadata(selectedAlbumGroup.id, { albumArtist: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Genre</label>
                      <input
                        type="text"
                        value={selectedAlbumGroup.tracks[0]?.genre || ''}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateAlbumGroupMetadata(selectedAlbumGroup.id, { genre: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Year</label>
                      <input
                        type="text"
                        value={selectedAlbumGroup.tracks[0]?.year || ''}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateAlbumGroupMetadata(selectedAlbumGroup.id, { year: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : viewMode === 'track' && selectedItem ? (
            <div className="bg-[#16161E] rounded-2xl border border-white/5 p-8 space-y-8 animate-fade-in relative overflow-hidden">
              {/* Background Glow */}
              <div className="absolute -top-24 -right-24 w-64 h-64 bg-orange-500/5 blur-[100px] rounded-full pointer-events-none" />
              
              <div className="flex flex-col md:flex-row gap-8 items-start">
                <div className="w-full md:w-48 space-y-4">
                  <div className="aspect-square rounded-2xl bg-[#20202A] border border-white/5 overflow-hidden group relative shadow-2xl">
                    {selectedItem.coverUrl ? (
                      <AlbumArt src={selectedItem.coverUrl} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-zinc-700">
                        <Disc className="w-16 h-16 animate-pulse" />
                        <span className="text-[10px] font-bold uppercase mt-2">No Cover</span>
                      </div>
                    )}
                    {globalStatus === 'idle' && (
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center p-4 text-center">
                        <p className="text-[10px] font-bold text-white mb-2 uppercase">Custom Art URL</p>
                        <input 
                          type="text" 
                          value={selectedItem.coverUrl}
                          onChange={(e) => updateItemMetadata(selectedIndex, { coverUrl: e.target.value })}
                          className="w-full bg-white/10 border-none rounded p-1.5 text-[10px] text-white focus:ring-1 focus:ring-orange-500 mb-2"
                        />
                        {queue.length > 1 && selectedItem.coverUrl && (
                          <button
                            onClick={applyCoverToAll}
                            className="w-full py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-[9px] font-black uppercase tracking-widest rounded transition-all cursor-pointer border-none"
                          >
                            Apply to All Tracks
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  
                  <div className="p-3 bg-black/20 rounded-xl border border-white/5 space-y-2">
                    <p className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">File Info</p>
                    <p className="text-[11px] text-zinc-300 font-mono truncate">{selectedItem.file.name}</p>
                    <p className="text-[10px] text-zinc-500 font-mono">
                      {(selectedItem.file.size / (1024 * 1024)).toFixed(2)} MB • {Math.floor(selectedItem.duration / 60)}:{(selectedItem.duration % 60).toFixed(0).padStart(2, '0')}
                    </p>
                  </div>
                </div>

                <div className="flex-1 space-y-6 w-full">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-xl text-white">Track Metadata</h3>
                    {globalStatus === 'idle' && (
                      <button
                        onClick={() => autoFillMetadata(selectedIndex)}
                        disabled={isAutoFilling}
                        className="flex items-center gap-2 px-3 py-1.5 bg-orange-500/10 text-orange-400 rounded-lg text-[10px] font-black uppercase tracking-wider hover:bg-orange-500/20 transition-all border-none cursor-pointer disabled:opacity-50"
                      >
                        {isAutoFilling ? <Loader className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                        AI Auto-Fill
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Title</label>
                      <input
                        type="text"
                        value={selectedItem.title}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateItemMetadata(selectedIndex, { title: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Artist</label>
                        {queue.length > 1 && selectedItem.artist && globalStatus === 'idle' && (
                          <button 
                            onClick={() => applyFieldToAll('artist')}
                            className="text-[9px] font-black text-orange-400 hover:text-orange-300 uppercase bg-transparent border-none cursor-pointer"
                            title="Apply this artist to all tracks in queue"
                          >
                            Apply to All
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={selectedItem.artist}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateItemMetadata(selectedIndex, { artist: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Album Artist</label>
                        {queue.length > 1 && selectedItem.albumArtist && globalStatus === 'idle' && (
                          <button 
                            onClick={() => applyFieldToAll('albumArtist')}
                            className="text-[9px] font-black text-orange-400 hover:text-orange-300 uppercase bg-transparent border-none cursor-pointer"
                            title="Apply this album artist to all tracks in queue"
                          >
                            Apply to All
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={selectedItem.albumArtist || ''}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateItemMetadata(selectedIndex, { albumArtist: e.target.value })}
                        placeholder="Same as Artist"
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50 placeholder:text-zinc-600"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Year</label>
                        {queue.length > 1 && selectedItem.year && globalStatus === 'idle' && (
                          <button 
                            onClick={() => applyFieldToAll('year')}
                            className="text-[9px] font-black text-orange-400 hover:text-orange-300 uppercase bg-transparent border-none cursor-pointer"
                            title="Apply this year to all tracks in queue"
                          >
                            Apply to All
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={selectedItem.year}
                        placeholder="YYYY"
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateItemMetadata(selectedIndex, { year: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Album</label>
                        {queue.length > 1 && selectedItem.album && globalStatus === 'idle' && (
                          <button 
                            onClick={() => applyFieldToAll('album')}
                            className="text-[9px] font-black text-orange-400 hover:text-orange-300 uppercase bg-transparent border-none cursor-pointer"
                            title="Apply this album to all tracks in queue"
                          >
                            Apply to All
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={selectedItem.album}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateItemMetadata(selectedIndex, { album: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Genre</label>
                        {queue.length > 1 && selectedItem.genre && globalStatus === 'idle' && (
                          <button 
                            onClick={() => applyFieldToAll('genre')}
                            className="text-[9px] font-black text-orange-400 hover:text-orange-300 uppercase bg-transparent border-none cursor-pointer"
                            title="Apply this genre to all tracks in queue"
                          >
                            Apply to All
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={selectedItem.genre}
                        disabled={globalStatus !== 'idle'}
                        onChange={(e) => updateItemMetadata(selectedIndex, { genre: e.target.value })}
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Disc #</label>
                        <input
                          type="text"
                          value={selectedItem.discNumber}
                          placeholder="e.g. 1"
                          disabled={globalStatus !== 'idle'}
                          onChange={(e) => updateItemMetadata(selectedIndex, { discNumber: e.target.value })}
                          className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50 font-mono"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-zinc-500 text-[10px] font-bold uppercase tracking-wider">Track #</label>
                        <input
                          type="text"
                          value={selectedItem.trackNumber}
                          placeholder="e.g. 01"
                          disabled={globalStatus !== 'idle'}
                          onChange={(e) => updateItemMetadata(selectedIndex, { trackNumber: e.target.value })}
                          className="w-full bg-[#20202A] text-sm text-zinc-100 p-3 rounded-xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none disabled:opacity-50 font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  {selectedItem.error && (
                    <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-450 text-xs rounded-xl flex items-start gap-3">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                      <div>
                        <p className="font-bold">Error uploading track</p>
                        <p className="opacity-90">{selectedItem.error}</p>
                      </div>
                    </div>
                  )}

                  {globalStatus === 'idle' && (
                    <div className="flex justify-end gap-3 pt-4 border-t border-white/5">
                      <button
                        onClick={() => {
                          const nextIdx = (selectedIndex + 1) % queue.length;
                          setSelectedIndex(nextIdx);
                        }}
                        className="flex items-center gap-2 px-4 py-2 text-zinc-400 hover:text-white transition-all text-xs font-bold border-none bg-transparent cursor-pointer"
                      >
                        Next Track
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
             <div className="h-full flex items-center justify-center text-zinc-600 font-bold uppercase tracking-widest text-xs border-2 border-white/5 border-dashed rounded-3xl">
               Select a track to edit metadata
             </div>
          )}
        </div>
      </div>
      {showDedupModal && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl animate-fade-in font-sans text-left">
          <div className="relative w-full max-w-2xl bg-[#16161E] rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Header */}
            <div className="p-8 border-b border-white/5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-500">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-display font-black text-white tracking-tight">Existing Versions Found</h2>
                    <p className="text-sm text-zinc-500 font-medium">The community already has high-quality copies of these tracks.</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowDedupModal(false)}
                  className="p-2 hover:bg-white/5 rounded-xl transition-all border-none cursor-pointer text-zinc-500 hover:text-white"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {Array.from(metadataMatches.entries()).map(([itemId, match]) => {
                const item = queue.find(q => q.id === itemId);
                if (!item) return null;
                const isSelected = selectedMatches.has(itemId);
                const isCurrentPreview = isPreviewing === itemId;

                return (
                  <div 
                    key={itemId}
                    onClick={() => {
                      const next = new Set(selectedMatches);
                      if (isSelected) next.delete(itemId);
                      else next.add(itemId);
                      setSelectedMatches(next);
                    }}
                    className={`group p-5 rounded-[2rem] border transition-all cursor-pointer ${
                      isSelected 
                        ? 'bg-orange-500/5 border-orange-500/30' 
                        : 'bg-white/5 border-white/5 hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-5">
                      <div className="relative shrink-0">
                        <img 
                          src={item.coverUrl} 
                          className="w-16 h-16 rounded-2xl object-cover shadow-lg border border-white/5"
                          alt="Cover"
                        />
                        <div className={`absolute -top-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center border-2 border-[#16161E] transition-all ${
                          isSelected ? 'bg-orange-500 text-white scale-110 shadow-lg' : 'bg-zinc-800 text-zinc-500'
                        }`}>
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[4]" />}
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-white truncate text-base">{item.title}</h4>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-xs text-zinc-400 font-bold truncate">{item.artist}</p>
                          <span className="text-[10px] text-zinc-600 font-black uppercase">•</span>
                          <span className="text-[10px] text-orange-500 font-black uppercase tracking-widest">{item.file.name.split('.').pop()?.toUpperCase()}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onPlayTrack) onPlayTrack(match);
                            setIsPreviewing(isCurrentPreview ? null : itemId);
                          }}
                          className={`p-3 rounded-2xl transition-all cursor-pointer border-none flex items-center gap-2 ${
                            isCurrentPreview ? 'bg-orange-500 text-white shadow-lg' : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <Play className={`w-4 h-4 ${isCurrentPreview ? 'fill-current' : ''}`} />
                          <span className="text-[10px] font-black uppercase tracking-wider">Preview Network Copy</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="p-8 border-t border-white/5 bg-[#12121A] flex flex-col sm:flex-row gap-4">
              <button
                onClick={handleApplyDedup}
                className="flex-1 px-8 py-4 bg-orange-500 hover:bg-orange-600 text-white font-black text-xs uppercase tracking-[0.2em] rounded-2xl shadow-xl shadow-orange-500/20 hover:scale-[1.02] transition-all cursor-pointer border-none"
              >
                Reuse {selectedMatches.size} Network Versions
              </button>
              <button
                onClick={() => setShowDedupModal(false)}
                className="px-8 py-4 bg-[#20202A] text-zinc-400 font-black text-xs uppercase tracking-[0.2em] rounded-2xl hover:bg-[#2A2A38] hover:text-white transition-all cursor-pointer border-none"
              >
                Keep My Local Files
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    )}
  </div>
);
});

export default UploadTrack;
