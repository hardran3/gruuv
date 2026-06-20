import React from 'react';
import { Star, X } from 'lucide-react';
import { UploadQueueItem } from '../../types';

interface MagicFixModalProps {
  magicFixes: { id: string, updates: Partial<UploadQueueItem> }[];
  queue: UploadQueueItem[];
  onClose: () => void;
  onApply: () => void;
}

export const MagicFixModal = React.memo(function MagicFixModal({
  magicFixes,
  queue,
  onClose,
  onApply
}: MagicFixModalProps) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in" onClick={onClose}>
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
          <button onClick={onClose} className="p-2 text-zinc-500 hover:text-white rounded-lg hover:bg-white/5 transition-all border-none bg-transparent cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {magicFixes.map(fix => {
            const track = queue.find(q => q.id === fix.id);
            if (!track) return null;
            return (
              <div key={fix.id} className="bg-[#20202A] rounded-xl border border-white/5 p-4 space-y-2 text-left">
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
            onClick={onClose}
            className="px-5 py-2.5 bg-[#20202A] text-zinc-300 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-[#2A2A38] transition-all cursor-pointer border-none"
          >
            Cancel
          </button>
          <button
            onClick={onApply}
            className="px-5 py-2.5 bg-gradient-to-r from-orange-500 to-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all cursor-pointer shadow-lg shadow-orange-500/20 border-none hover:opacity-95"
          >
            Apply All Fixes
          </button>
        </div>
      </div>
    </div>
  );
});
