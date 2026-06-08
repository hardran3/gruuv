/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, memo, useCallback } from 'react';
import { 
  UploadCloud, 
  Music, 
  AlertTriangle, 
  CheckCircle, 
  Disc, 
  Loader, 
  Wand2, 
  Plus, 
  FileAudio,
  Star,
  Check,
  Sparkles,
  ChevronRight,
  Eye,
  Play,
  X,
  History,
  RotateCcw,
  ExternalLink,
  XCircle,
  AlertCircle,
  Clock,
  Trash2
} from 'lucide-react';
import AlbumArt from './AlbumArt';
import { Track, NostrProfile, UploadQueueItem } from '../types';
import { getUploadLogs, deleteUploadLog } from '../utils/db';
import VerificationReportModal from './VerificationReportModal';
import UploadSuccessItem from './UploadSuccessItem';
import { UploadQueueItemRow } from './upload/QueueItemRow';
import { useUpload } from '../hooks/useUpload';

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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    dragActive,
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
    applyCoverToAll,
    applyFieldToAll,
    handleRetry,
    handleBatchUpload,
    handleApplyDedup
  } = useUpload({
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
  });

  const handleShowReport = useCallback((track: Track) => {
    setShowReportFor(track);
  }, [setShowReportFor]);

  const handleCloseReport = useCallback(() => {
    setShowReportFor(null);
  }, [setShowReportFor]);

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
              activeTab === 'upload' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 bg-transparent border-none'
            }`}
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Upload Queue
          </button>
          <button 
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black uppercase transition-all cursor-pointer ${
              activeTab === 'history' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 bg-transparent border-none'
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
                            <CheckCircle className="w-3.5 h-3.5" />
                          </div>
                        ) : log.status === 'failed' ? (
                          <div className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-rose-500 flex items-center justify-center text-white ring-2 ring-[#16161E]">
                            <XCircle className="w-3.5 h-3.5" />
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
                        const toRemove = queue.filter(item => item.message === 'Already in library');
                        const filtered = queue.filter(item => item.message !== 'Already in library');
                        revokeCoverUrls(toRemove.map(item => item.coverUrl), filtered);
                        setQueue(filtered);
                        if (selectedIndex >= filtered.length) {
                          setSelectedIndex(filtered.length - 1);
                        }
                      }}
                      className="text-[10px] font-bold text-orange-400 hover:text-orange-300 border-none bg-transparent cursor-pointer"
                    >
                      Clear In Library
                    </button>
                  )}
                  <button 
                    onClick={() => {
                      revokeCoverUrls(queue.map(item => item.coverUrl), []);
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
                            const toRemove = queue.filter(t => trackIds.has(t.id));
                            const filtered = queue.filter(t => !trackIds.has(t.id));
                            revokeCoverUrls(toRemove.map(t => t.coverUrl), filtered);
                            setQueue(filtered);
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
                    <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl flex items-start gap-3">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-450" />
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
             <div className="h-full flex items-center justify-center text-zinc-600 font-bold uppercase tracking-widest text-xs border-2 border-white/5 border-dashed rounded-3xl min-h-[400px]">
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
