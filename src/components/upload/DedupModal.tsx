import React from 'react';
import { X, Sparkles, Check, Play } from 'lucide-react';
import { Track, UploadQueueItem } from '../../types';

interface DedupModalProps {
  queue: UploadQueueItem[];
  metadataMatches: Map<string, Track>;
  selectedMatches: Set<string>;
  setSelectedMatches: (matches: Set<string>) => void;
  isPreviewing: string | null;
  setIsPreviewing: (id: string | null) => void;
  onPlayTrack?: (track: Track) => void;
  onApply: () => void;
  onCancel: () => void;
}

export const DedupModal = React.memo(function DedupModal({
  queue,
  metadataMatches,
  selectedMatches,
  setSelectedMatches,
  isPreviewing,
  setIsPreviewing,
  onPlayTrack,
  onApply,
  onCancel
}: DedupModalProps) {
  return (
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
              onClick={onCancel}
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
            onClick={onApply}
            className="flex-1 px-8 py-4 bg-orange-500 hover:bg-orange-600 text-white font-black text-xs uppercase tracking-[0.2em] rounded-2xl shadow-xl shadow-orange-500/20 hover:scale-[1.02] transition-all cursor-pointer border-none"
          >
            Reuse {selectedMatches.size} Network Versions
          </button>
          <button
            onClick={onCancel}
            className="px-8 py-4 bg-[#20202A] text-zinc-400 font-black text-xs uppercase tracking-[0.2em] rounded-2xl hover:bg-[#2A2A38] hover:text-white transition-all cursor-pointer border-none"
          >
            Keep My Local Files
          </button>
        </div>
      </div>
    </div>
  );
});
