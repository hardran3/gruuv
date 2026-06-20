import React from 'react';
import { Clock, CheckCircle, XCircle, Loader, AlertCircle, ExternalLink, RotateCcw } from 'lucide-react';
import AlbumArt from '../AlbumArt';

interface UploadHistoryPanelProps {
  uploadHistory: any[];
  onClearHistory: () => void;
  onRetry: (log: any) => void;
}

export const UploadHistoryPanel = React.memo(function UploadHistoryPanel({
  uploadHistory,
  onClearHistory,
  onRetry
}: UploadHistoryPanelProps) {
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="bg-[#16161E] border border-white/5 rounded-3xl overflow-hidden shadow-2xl">
        <div className="px-8 py-6 border-b border-white/5 flex items-center justify-between">
          <div>
            <h3 className="text-xl font-display font-black text-white tracking-tight uppercase text-left">Recent Uploads</h3>
            <p className="text-xs text-zinc-500 font-mono text-left">Status of your music distributions from the last 7 days</p>
          </div>
          <button
            onClick={onClearHistory}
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
                  <div className="relative shrink-0">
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
                        <XCircle className="w-3.5 h-3.5 text-white" />
                      </div>
                    ) : (
                      <div className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-orange-500 flex items-center justify-center text-white ring-2 ring-[#16161E]">
                        <Loader className="w-3 h-3 animate-spin text-white" />
                      </div>
                    )}
                  </div>
                  <div className="truncate text-left">
                    <p className="text-sm font-bold text-white truncate">{log.trackData.title}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <p className="text-[10px] text-zinc-500 font-mono uppercase truncate">{log.trackData.artist}</p>
                      <span className="text-[10px] text-zinc-700">•</span>
                      <p className="text-[10px] text-zinc-600 font-mono">{new Date(log.createdAt * 1000).toLocaleString()}</p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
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
                        onClick={() => onRetry(log)}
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
  );
});
