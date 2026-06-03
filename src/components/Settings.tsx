/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, memo } from 'react';
import { 
  Sliders, Server, Cpu, Plus, Trash2, RefreshCcw, 
  Globe, HardDrive, ShieldCheck, Sparkle 
} from 'lucide-react';
import { ConnectionSettings, NostrRelay, Track, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';
import { clearMetadataCache } from '../utils/db';

interface SettingsProps {
  connectionSettings: ConnectionSettings;
  onSaveConnectionSettings: (settings: ConnectionSettings) => void;
  onResetLibrary: () => void;
  tracks: Track[];
  profiles: Record<string, NostrProfile>;
}

type TabType = 'general' | 'servers' | 'advanced';

const Settings = memo(function Settings({
  connectionSettings,
  onSaveConnectionSettings,
  onResetLibrary,
  tracks,
  profiles
}: SettingsProps) {
  const [activeTab, setActiveTab] = useState<TabType>('general');

  // Relay & Blossom states
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [newBlossomUrl, setNewBlossomUrl] = useState('');

  // Deep Scan states
  const [isScanning, setIsScanning] = useState(false);
  const [scanStats, setScanStats] = useState<{ relays: number, totalRelays: number, events: number, status: string } | null>(null);

  const handleDeepScan = async () => {
    if (isScanning) return;
    
    const allOutboxRelays = new Set<string>();
    Object.values(profiles).forEach(p => {
      if (p.outboxRelays) {
        p.outboxRelays.forEach(r => allOutboxRelays.add(r));
      }
    });

    setIsScanning(true);
    try {
      await nostrClient.performDeepScan(Array.from(allOutboxRelays), (stats) => {
        setScanStats(stats);
      });
    } catch (e) {
      console.error('Deep scan failed:', e);
      alert('Deep scan encountered an error.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleStopScan = () => {
    nostrClient.stopScan();
  };

  const handleAddRelay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRelayUrl.trim() || !newRelayUrl.startsWith('ws')) {
      alert('Relay URLs must begin with wss:// or ws://');
      return;
    }
    if (connectionSettings.relays.some(r => r.url === newRelayUrl)) {
      alert('Relay already exists in connection settings.');
      return;
    }

    const updatedRelays: NostrRelay[] = [
      ...connectionSettings.relays,
      { url: newRelayUrl.trim(), connected: false, status: 'disconnected' }
    ];

    onSaveConnectionSettings({
      ...connectionSettings,
      relays: updatedRelays
    });
    setNewRelayUrl('');
  };

  const handleRemoveRelay = (url: string) => {
    const updatedRelays = connectionSettings.relays.filter(r => r.url !== url);
    onSaveConnectionSettings({
      ...connectionSettings,
      relays: updatedRelays
    });
  };

  const handleAddBlossom = (e: React.FormEvent) => {
    e.preventDefault();
    const url = newBlossomUrl.trim().replace(/\/$/, '');
    if (!url || !url.startsWith('http')) {
      alert('Blossom server must be a valid http/https URL.');
      return;
    }
    if (connectionSettings.blossomServers.includes(url)) {
      alert('Server already in list.');
      return;
    }

    onSaveConnectionSettings({
      ...connectionSettings,
      blossomServers: [...connectionSettings.blossomServers, url]
    });
    setNewBlossomUrl('');
  };

  const handleRemoveBlossom = (url: string) => {
    const filtered = connectionSettings.blossomServers.filter(b => b !== url);
    if (filtered.length === 0) {
      alert('Must have at least one Blossom server.');
      return;
    }

    onSaveConnectionSettings({
      ...connectionSettings,
      blossomServers: filtered,
      activeBlossomServer: connectionSettings.activeBlossomServer === url ? filtered[0] : connectionSettings.activeBlossomServer
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 text-left font-sans animate-fade-in pb-12">
      
      {/* Settings Navigation Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-white/5 pb-4 gap-4">
        <div>
          <h2 className="font-display font-black text-xl text-white uppercase tracking-wider">Application Settings</h2>
          <p className="text-[10px] text-zinc-550 font-semibold uppercase tracking-widest mt-1">Configure your nodes, client preference & performance</p>
        </div>

        {/* Custom Premium Tabs switcher */}
        <div className="flex bg-black/40 p-1 rounded-xl border border-white/5 shadow-inner shrink-0 w-full sm:w-auto">
          {(['general', 'servers', 'advanced'] as TabType[]).map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer border-none ${
                  isActive 
                    ? 'bg-orange-500 text-white shadow-md' 
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
                }`}
              >
                {tab === 'general' && <Sliders className="w-3.5 h-3.5" />}
                {tab === 'servers' && <Server className="w-3.5 h-3.5" />}
                {tab === 'advanced' && <Cpu className="w-3.5 h-3.5" />}
                {tab}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Contents */}
      <div className="bg-[#16161E] border border-white/5 rounded-2xl p-6 shadow-xl min-h-[300px]">
        
        {/* GENERAL TAB */}
        {activeTab === 'general' && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h3 className="font-display font-black text-xs text-orange-400 uppercase tracking-widest flex items-center gap-2 pb-3 border-b border-white/5">
                <Sliders className="w-4 h-4" />
                General System Settings
              </h3>
            </div>

            <div className="space-y-6">
              {/* Audio Quality Selector */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Audio Playback Quality</p>
                  <p className="text-[10px] text-zinc-500 max-w-md">Choose your preferred bitrate and format for audio stream decoding.</p>
                </div>
                <div className="flex bg-[#12121A] p-1 rounded-lg border border-white/5 self-start sm:self-auto shrink-0">
                  {(['mobile', 'normal', 'high'] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => onSaveConnectionSettings({ 
                        ...connectionSettings, 
                        audioSettings: { ...connectionSettings.audioSettings, qualityMode: mode } 
                      })}
                      className={`px-3 py-1.5 rounded-md text-[9px] font-black uppercase transition-all cursor-pointer border-none ${
                        (connectionSettings.audioSettings?.qualityMode || 'normal') === mode 
                          ? 'bg-orange-500 text-white shadow-md' 
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {mode === 'high' ? 'Max / FLAC' : mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* MP3 Companion Encoding */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2 border-t border-white/5 pt-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Auto-MP3 Companion</p>
                  <p className="text-[10px] text-zinc-500 max-w-md">Automatically encode and upload an MP3 version when uploading FLAC files.</p>
                </div>
                <div className="flex bg-[#12121A] p-1 rounded-lg border border-white/5 self-start sm:self-auto shrink-0">
                  {(['off', 192, 256, 320] as const).map((bitrate) => (
                    <button
                      key={bitrate}
                      onClick={() => onSaveConnectionSettings({ 
                        ...connectionSettings, 
                        audioSettings: { 
                          qualityMode: connectionSettings.audioSettings?.qualityMode || 'normal',
                          ...connectionSettings.audioSettings, 
                          autoMp3Bitrate: bitrate 
                        } 
                      })}
                      className={`px-3 py-1.5 rounded-md text-[9px] font-black uppercase transition-all cursor-pointer border-none ${
                        (connectionSettings.audioSettings?.autoMp3Bitrate || 'off') === bitrate 
                          ? 'bg-orange-500 text-white shadow-md' 
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {bitrate === 'off' ? 'Off' : `${bitrate}k`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Caching Mode */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2 border-t border-white/5 pt-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Persistence Mode</p>
                  <p className="text-[10px] text-zinc-500 max-w-md">Define the local database metadata cache rule. Minimizing cache saves local memory.</p>
                </div>
                <div className="flex bg-[#12121A] p-1 rounded-lg border border-white/5 self-start sm:self-auto shrink-0">
                  <button
                    onClick={() => onSaveConnectionSettings({ ...connectionSettings, cacheMode: 'all' })}
                    className={`px-3 py-1.5 rounded-md text-[9px] font-black uppercase transition-all cursor-pointer border-none ${
                      (connectionSettings.cacheMode || 'all') === 'all' ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Cache All
                  </button>
                  <button
                    onClick={() => onSaveConnectionSettings({ ...connectionSettings, cacheMode: 'library' })}
                    className={`px-3 py-1.5 rounded-md text-[9px] font-black uppercase transition-all cursor-pointer border-none ${
                      connectionSettings.cacheMode === 'library' ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Library Only
                  </button>
                </div>
              </div>

              {/* Paranoia Mode */}
              <div className="flex items-center justify-between py-2 border-t border-white/5 pt-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Paranoia Mode</p>
                  <p className="text-[10px] text-zinc-500 max-w-md">Generate a fresh anonymous throwaway keypair for every upload batch. Encourages privacy.</p>
                </div>
                <button
                  onClick={() => onSaveConnectionSettings({ ...connectionSettings, paranoiaMode: !connectionSettings.paranoiaMode })}
                  className={`w-12 h-6 rounded-full transition-all relative cursor-pointer border-none shrink-0 ${connectionSettings.paranoiaMode ? 'bg-orange-500' : 'bg-zinc-800'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${connectionSettings.paranoiaMode ? 'right-1' : 'left-1'}`} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SERVERS TAB */}
        {activeTab === 'servers' && (
          <div className="space-y-8 animate-fade-in">
            {/* Relays */}
            <div className="space-y-4">
              <h3 className="font-display font-black text-xs text-orange-400 uppercase tracking-widest flex items-center gap-2 pb-3 border-b border-white/5">
                <Globe className="w-4.5 h-4.5" />
                Relay Routing Services
              </h3>

              <form onSubmit={handleAddRelay} className="flex gap-2">
                <input
                  type="text"
                  value={newRelayUrl}
                  onChange={(e) => setNewRelayUrl(e.target.value)}
                  placeholder="wss://relay.provider.com"
                  className="flex-1 bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-1 focus:ring-orange-500/50 outline-none font-mono"
                />
                <button
                  type="submit"
                  className="py-3 px-5 bg-orange-500 text-white font-extrabold text-xs rounded-xl hover:bg-orange-650 cursor-pointer shrink-0 transition-colors border-none"
                >
                  Add Relay
                </button>
              </form>

              <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                {connectionSettings.relays.map((relay) => (
                  <div 
                    key={relay.url}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#20202A] text-xs font-mono select-none"
                  >
                    <div className="flex items-center gap-3 truncate">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        relay.status === 'connected' ? 'bg-orange-400' :
                        relay.status === 'connecting' ? 'bg-amber-550 animate-pulse' :
                        'bg-zinc-650'
                      }`} />
                      <span className="text-zinc-200 truncate font-bold">
                        {relay.url}
                        {relay.isTransient && (
                          <span className="ml-2 text-[8px] text-zinc-500 italic font-bold uppercase tracking-wider">
                            (Discovered)
                          </span>
                        )}
                      </span>
                    </div>
                    {!relay.isTransient && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRelay(relay.url)}
                        className="p-1 px-1.5 text-zinc-550 hover:text-rose-450 hover:bg-white/5 rounded cursor-pointer transition-colors border-none bg-transparent"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Blossom Servers */}
            <div className="space-y-4 pt-4 border-t border-white/5">
              <div className="flex items-center justify-between pb-3 border-b border-white/5">
                <h3 className="font-display font-black text-xs text-orange-400 uppercase tracking-widest flex items-center gap-2">
                  <HardDrive className="w-4.5 h-4.5" />
                  Storage Node Servers
                </h3>
                <span className="px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-400 text-[8px] font-black uppercase tracking-widest border border-orange-500/20">
                  Blossom
                </span>
              </div>

              <form onSubmit={handleAddBlossom} className="flex gap-2">
                <input
                  type="text"
                  value={newBlossomUrl}
                  onChange={(e) => setNewBlossomUrl(e.target.value)}
                  placeholder="https://cdn.provider.com"
                  className="flex-1 bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-1 focus:ring-orange-500/50 outline-none font-mono"
                />
                <button
                  type="submit"
                  className="py-3 px-5 bg-orange-500 text-white font-extrabold text-xs rounded-xl hover:bg-orange-650 cursor-pointer shrink-0 transition-colors border-none"
                >
                  Add Node
                </button>
              </form>

              <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                {connectionSettings.blossomServers.map((url) => {
                  const isActive = connectionSettings.activeBlossomServer === url;
                  return (
                    <div 
                      key={url}
                      className={`flex items-center justify-between p-3 rounded-xl border transition-all select-none ${
                        isActive ? 'bg-orange-500/5 border-orange-500/20' : 'bg-[#20202A] border-transparent'
                      }`}
                    >
                      <div 
                        onClick={() => onSaveConnectionSettings({ ...connectionSettings, activeBlossomServer: url })}
                        className="flex items-center gap-3 truncate flex-1 cursor-pointer"
                      >
                        <div className={`h-2.5 w-2.5 rounded-full shrink-0 ${isActive ? 'bg-orange-400' : 'bg-zinc-650'}`} />
                        <span className={`text-xs font-mono truncate font-bold ${isActive ? 'text-zinc-100' : 'text-zinc-400'}`}>{url}</span>
                        {isActive && <span className="text-[8px] font-black text-orange-400 uppercase tracking-widest ml-1">(Active)</span>}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveBlossom(url)}
                        className="p-1 px-1.5 text-zinc-550 hover:text-rose-450 hover:bg-white/5 rounded cursor-pointer transition-colors border-none bg-transparent"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ADVANCED TAB */}
        {activeTab === 'advanced' && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h3 className="font-display font-black text-xs text-orange-400 uppercase tracking-widest flex items-center gap-2 pb-3 border-b border-white/5">
                <Cpu className="w-4 h-4" />
                Advanced & Maintenance Tools
              </h3>
            </div>

            <div className="space-y-6">
              {/* Deep Scan Section */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 py-2">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Deep Network Scan</p>
                  <p className="text-[10px] text-zinc-500 max-w-lg">
                    Exhaustively queries all discovered public outbox relays from known artist profiles. 
                    This builds a robust music library by indexing secondary distribution feeds, but may take several minutes.
                  </p>
                  {scanStats && (
                    <div className="mt-3 space-y-1.5 bg-[#12121A] p-3 rounded-xl border border-white/5">
                      <p className="text-[9px] font-mono text-orange-400 font-bold uppercase tracking-wider">{scanStats.status}</p>
                      <div className="flex items-center gap-4 text-[9px] font-mono text-zinc-400 uppercase tracking-wider font-bold">
                        <span>Relays Checked: {scanStats.relays} / {scanStats.totalRelays}</span>
                        <span>Events Ingested: {scanStats.events}</span>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isScanning && (
                    <button
                      onClick={handleStopScan}
                      className="py-2.5 px-4 bg-rose-500/20 text-rose-400 font-extrabold text-[10px] rounded-xl hover:bg-rose-500/30 cursor-pointer transition-all uppercase tracking-widest border border-rose-500/20"
                    >
                      Stop
                    </button>
                  )}
                  <button
                    onClick={handleDeepScan}
                    disabled={isScanning}
                    className="py-2.5 px-4 bg-orange-500 text-white font-extrabold text-[10px] rounded-xl hover:bg-orange-655 cursor-pointer transition-all disabled:opacity-30 disabled:hover:bg-orange-500 uppercase tracking-widest flex items-center gap-2 border-none"
                  >
                    {isScanning && <RefreshCcw className="w-3.5 h-3.5 animate-spin" />}
                    {isScanning ? 'Scanning...' : 'Deep Scan'}
                  </button>
                </div>
              </div>

              {/* Cache Purging */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 border-t border-white/5 pt-6">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Purge Metadata Cache</p>
                  <p className="text-[10px] text-zinc-500 max-w-lg">Deletes the local IndexedDB metadata index cache for tracks, plays, and playlists. Sound file blobs stored separately remain untouched.</p>
                </div>
                <button
                  onClick={async () => {
                    if (confirm('Are you sure you want to clear the local metadata cache? All tracks will need to be re-fetched from relays.')) {
                      try {
                        await clearMetadataCache();
                        alert('Cache cleared! Restart the app to see changes.');
                        window.location.reload();
                      } catch (e) {
                        alert('Failed to clear cache: ' + e);
                      }
                    }
                  }}
                  className="py-2.5 px-4 bg-[#20202A] hover:bg-rose-500/10 border border-white/5 hover:border-rose-500/20 text-rose-450 font-extrabold text-[10px] rounded-xl cursor-pointer transition-all uppercase tracking-widest"
                >
                  Clear Cache
                </button>
              </div>

              {/* Reset Library */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 border-t border-white/5 pt-6">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Reset Local Database</p>
                  <p className="text-[10px] text-zinc-500 max-w-lg">Resets all connection preferences, cached feeds, local configuration state, and identity keys to start fresh.</p>
                </div>
                <button
                  onClick={() => {
                    if (confirm('Are you sure you want to reset all data? This deletes your local identity private keys, library, and settings.')) {
                      onResetLibrary();
                    }
                  }}
                  className="py-2.5 px-4 bg-rose-550/20 hover:bg-rose-500 text-white font-extrabold text-[10px] rounded-xl cursor-pointer transition-all uppercase tracking-widest border-none"
                >
                  Reset App
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
});

export default Settings;
