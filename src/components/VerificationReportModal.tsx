/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo, useMemo } from 'react';
import { 
  CheckCircle, 
  Settings2, 
  X, 
  Server, 
  Network, 
  AlertTriangle,
  Layers,
  ChevronDown 
} from 'lucide-react';
import { Track } from '../types';

interface VerificationReportModalProps {
  track: Track;
  onClose: () => void;
}

const VerificationReportModal = memo(function VerificationReportModal({ 
  track, 
  onClose 
}: VerificationReportModalProps) {
  const mirrorStats = useMemo(() => {
    const results = track.lastUploadReport?.mirrorResults || [];
    const successful = results.filter(r => r.status === 'ok' || r.status === 'skipped').length;
    return { total: results.length, successful };
  }, [track.lastUploadReport?.mirrorResults]);

  const relayStats = useMemo(() => {
    const results = track.lastPublishReport?.results || [];
    const successful = results.filter(r => r.status === 'ok').length;
    return { total: results.length, successful };
  }, [track.lastPublishReport?.results]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fade-in" onClick={onClose}>
      <div 
        className="w-full max-w-xl bg-[#12121A] border border-white/10 rounded-3xl shadow-2xl overflow-hidden animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-8 py-6 border-b border-white/5 flex items-center justify-between bg-white/2">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-400">
              <Settings2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display font-black text-white text-xl tracking-tight">Verification Report</h3>
              <p className="text-[10px] text-zinc-500 font-mono uppercase tracking-widest">{track.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-zinc-500 hover:text-white rounded-xl transition-colors cursor-pointer border-none bg-transparent">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-8 space-y-8 max-h-[70vh] overflow-y-auto no-scrollbar">
          {/* Blossom Primary Status */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-zinc-300">
              <Server className="w-4 h-4 text-orange-400" />
              <h4 className="text-xs font-black uppercase tracking-widest">Primary Media Storage</h4>
            </div>
            <div className="bg-[#1C1C26] rounded-2xl p-4 border border-white/5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-zinc-500 font-mono">Server Endpoint</span>
                <span className="text-[11px] text-zinc-200 font-mono truncate max-w-[240px]">{track.lastUploadReport?.server || 'Unknown'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-zinc-500 font-mono">File Hash (SHA256)</span>
                <span className="text-[11px] text-zinc-200 font-mono truncate max-w-[240px]">{track.sha256}</span>
              </div>
              <div className="pt-2 border-t border-white/5 flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-400">UPLOAD SUCCESSFUL</span>
                <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
              </div>
            </div>
          </div>

          {/* Mirroring Status Dropdown */}
          {track.lastUploadReport?.mirrorResults && track.lastUploadReport.mirrorResults.length > 0 && (
            <details className="group space-y-4">
              <summary className="flex items-center justify-between cursor-pointer list-none select-none text-zinc-300 hover:text-white transition-colors">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-orange-400" />
                  <h4 className="text-xs font-black uppercase tracking-widest flex items-center gap-2">
                    Network Redundancy
                    <span className="px-2 py-0.5 bg-orange-500/10 text-orange-400 text-[9px] rounded-full border border-orange-500/20">
                      {mirrorStats.successful}/{mirrorStats.total} Successful
                    </span>
                  </h4>
                </div>
                <ChevronDown className="w-4 h-4 text-zinc-500 group-open:rotate-180 transition-transform" />
              </summary>
              <div className="space-y-2 mt-4">
                {track.lastUploadReport.mirrorResults.map((res, i) => (
                  <div key={i} className="flex items-center justify-between p-3 bg-[#1C1C26] rounded-xl border border-white/5">
                    <div className="flex flex-col gap-0.5 max-w-[240px]">
                      <span className="text-[10px] text-zinc-300 font-mono truncate">{res.server.replace(/^https?:\/\//, '')}</span>
                      {res.message && <span className="text-[8px] text-zinc-500 italic truncate">{res.message}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[9px] font-black uppercase tracking-tighter ${
                        res.status === 'ok' ? 'text-emerald-500' : 
                        res.status === 'skipped' ? 'text-amber-500' : 'text-zinc-600'
                      }`}>
                        {res.status === 'ok' ? 'MIRRORED' : res.status.toUpperCase()}
                      </span>
                      {res.status === 'ok' ? (
                        <CheckCircle className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <div className={`w-1.5 h-1.5 rounded-full ${res.status === 'skipped' ? 'bg-amber-500' : 'bg-zinc-700'}`} />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Relay Status Dropdown */}
          <details className="group space-y-4">
            <summary className="flex items-center justify-between cursor-pointer list-none select-none text-zinc-300 hover:text-white transition-colors">
              <div className="flex items-center gap-2">
                <Network className="w-4 h-4 text-orange-400" />
                <h4 className="text-xs font-black uppercase tracking-widest flex items-center gap-2">
                  Event Propagation
                  <span className="px-2 py-0.5 bg-orange-500/10 text-orange-400 text-[9px] rounded-full border border-orange-500/20">
                    {relayStats.successful}/{relayStats.total} Relays
                  </span>
                </h4>
              </div>
              <ChevronDown className="w-4 h-4 text-zinc-500 group-open:rotate-180 transition-transform" />
            </summary>
            <div className="space-y-2 mt-4">
              {track.lastPublishReport?.results.map((res, i) => (
                <div key={i} className="flex items-center justify-between p-3 bg-[#1C1C26] rounded-xl border border-white/5">
                  <span className="text-[10px] text-zinc-300 font-mono truncate max-w-[280px]">{res.relay}</span>
                  <div className="flex items-center gap-2">
                    <span className={`text-[9px] font-black uppercase tracking-tighter ${
                      res.status === 'ok' ? 'text-emerald-500' : 
                      res.status === 'error' ? 'text-rose-500' : 'text-zinc-500'
                    }`}>
                      {res.status === 'ok' ? 'Acknowledged' : res.status.toUpperCase()}
                    </span>
                    {res.status === 'ok' ? (
                      <CheckCircle className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 text-zinc-600" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </details>

          <div className="p-4 bg-orange-500/5 rounded-2xl border border-orange-500/10">
            <p className="text-[11px] text-zinc-400 leading-relaxed italic">
              Note: If all relays show "TIMEOUT", the event may still have been broadcasted but the relays didn't confirm fast enough. If most show "Acknowledged", your track is safely on the network.
            </p>
          </div>
        </div>
        
        <div className="p-6 bg-white/2 border-t border-white/5">
          <button 
            onClick={onClose}
            className="w-full py-3 bg-zinc-800 hover:bg-zinc-700 text-white font-black text-xs uppercase tracking-widest rounded-xl transition-all border-none cursor-pointer"
          >
            Close Report
          </button>
        </div>
      </div>
    </div>
  );
});

export default VerificationReportModal;
