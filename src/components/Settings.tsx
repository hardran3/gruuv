/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, memo, useRef, useMemo } from 'react';
import { 
  Sliders, Server, Cpu, Trash2, RefreshCcw, 
  Globe, HardDrive, 
  Activity, HeartPulse, Search, 
  CheckCircle2, ChevronDown, ChevronRight
} from 'lucide-react';
import { ConnectionSettings, NostrRelay, Track, NostrProfile } from '../types';
import { nostrClient, DEFAULT_BLOSSOM_SERVERS } from '../utils/nostr';
import { clearMetadataCache } from '../utils/db';

interface SettingsProps {
  connectionSettings: ConnectionSettings;
  onSaveConnectionSettings: (settings: ConnectionSettings) => void;
  onResetLibrary: () => void;
  tracks: Track[];
  profiles: Record<string, NostrProfile>;
  userProfile?: NostrProfile | null;
}

type TabType = 'general' | 'servers' | 'advanced';

const Settings = memo(function Settings({
  connectionSettings,
  onSaveConnectionSettings,
  onResetLibrary,
  tracks,
  profiles,
  userProfile
}: SettingsProps) {
  const [activeTab, setActiveTab] = useState<TabType>('general');
  const [isStatsOpen, setIsStatsOpen] = useState(false);

  // Relay and Blossom publishing states
  const [isPublishingRelays, setIsPublishingRelays] = useState(false);
  const [publishRelaysStatus, setPublishRelaysStatus] = useState<string | null>(null);
  const [isPublishingBlossom, setIsPublishingBlossom] = useState(false);
  const [publishBlossomStatus, setPublishBlossomStatus] = useState<string | null>(null);

  // Extract base protocol + host from a URL for origin comparisons
  const getHostOrigin = (urlStr?: string): string | null => {
    if (!urlStr) return null;
    try {
      const parsed = new URL(urlStr);
      const hostLower = parsed.hostname.toLowerCase();
      
      if (hostLower.includes('blossom.band')) {
        return 'https://blossom.band';
      }
      if (hostLower.includes('azzamo.media')) {
        return 'https://blossom.azzamo.media';
      }
      
      const parts = parsed.hostname.split('.');
      if (parts.length > 2) {
        const firstLabel = parts[0];
        const isLikelyPubkeySubdomain = firstLabel.length >= 50;
        if (isLikelyPubkeySubdomain) {
          parts.shift();
          parsed.hostname = parts.join('.');
        }
      }
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return null;
    }
  };

  // Check if a track URL matches a configured Blossom server URL
  const isServerMatch = (trackUrlStr?: string, configuredServerUrl?: string): boolean => {
    const trackOrigin = getHostOrigin(trackUrlStr);
    const serverOrigin = getHostOrigin(configuredServerUrl);
    if (!trackOrigin || !serverOrigin) return false;
    return trackOrigin.toLowerCase().trim() === serverOrigin.toLowerCase().trim();
  };

  // 1. Configured nodes statistics
  const configuredNodesStats = useMemo(() => {
    const defaultServers = DEFAULT_BLOSSOM_SERVERS;
    const userServers = connectionSettings.blossomServers || [];
    const allConfigured = Array.from(new Set([...defaultServers, ...userServers])).map(s => s.replace(/\/+$/, ''));

    const stats = allConfigured.map(serverUrl => {
      const uniqueHashes = new Set<string>();
      const uniqueImages = new Set<string>();

      tracks.forEach(track => {
        if (track.deleted) return;
        
        let hostedHere = false;
        if (isServerMatch(track.url, serverUrl)) {
          hostedHere = true;
        } else if (track.fallbackUrls) {
          hostedHere = track.fallbackUrls.some(fbUrl => isServerMatch(fbUrl, serverUrl));
        }

        if (hostedHere) {
          // Deduplicate by SHA-256 hash if available, otherwise fallback to ID
          uniqueHashes.add(track.sha256 || track.id);
        }

        if (track.image && isServerMatch(track.image, serverUrl)) {
          uniqueImages.add(track.image);
        }
      });

      return { url: serverUrl, songs: uniqueHashes.size, images: uniqueImages.size };
    });

    return stats;
  }, [connectionSettings.blossomServers, tracks]);

  // 2. Mirror count distribution
  const mirrorDistributionChart = useMemo(() => {
    const sha256Hosts = new Map<string, Set<string>>();
    tracks.forEach(track => {
      if (track.deleted || !track.sha256) return;
      
      let hosts = sha256Hosts.get(track.sha256);
      if (!hosts) {
        hosts = new Set<string>();
        sha256Hosts.set(track.sha256, hosts);
      }
      
      const primaryOrigin = getHostOrigin(track.url);
      if (primaryOrigin) {
        hosts.add(primaryOrigin.toLowerCase().trim());
      }
      
      if (track.fallbackUrls) {
        track.fallbackUrls.forEach(url => {
          const origin = getHostOrigin(url);
          if (origin) {
            hosts.add(origin.toLowerCase().trim());
          }
        });
      }
    });

    const mirrorDistribution = new Map<number, number>();
    sha256Hosts.forEach((hosts) => {
      const count = hosts.size;
      mirrorDistribution.set(count, (mirrorDistribution.get(count) || 0) + 1);
    });

    const sortedDistribution = Array.from(mirrorDistribution.entries()).sort((a, b) => a[0] - b[0]);
    const maxSongsInDist = Math.max(...Array.from(mirrorDistribution.values()), 1);

    return sortedDistribution.map(([mirrorCount, songCount]) => ({
      mirrorCount,
      songCount,
      percent: (songCount / maxSongsInDist) * 100
    }));
  }, [tracks]);

  // 3. Discovered / User Profile Relays sorted to the top
  const sortedRelays = useMemo(() => {
    return [...connectionSettings.relays].sort((a, b) => {
      const aTransient = a.isTransient ? 1 : 0;
      const bTransient = b.isTransient ? 1 : 0;
      return bTransient - aTransient;
    });
  }, [connectionSettings.relays]);


  // Relay & Blossom states
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [newBlossomUrl, setNewBlossomUrl] = useState('');

  // Deep Scan states
  const [isScanning, setIsScanning] = useState(false);
  const [scanStats, setScanStats] = useState<{ relays: number, totalRelays: number, events: number, status: string } | null>(null);

  // Health Check states
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [healthStats, setHealthStats] = useState<{ checked: number, dead: number, total: number, deadTracks: Track[] } | null>(null);
  const stopHealthCheckRef = useRef(false);

  const handleCheckHealth = async () => {
    if (isCheckingHealth) return;
    
    const tracksToCheck = tracks.filter(t => t.url && !t.deleted);
    if (tracksToCheck.length === 0) {
      alert('No tracks found to check.');
      return;
    }

    setIsCheckingHealth(true);
    stopHealthCheckRef.current = false;
    const stats = { checked: 0, dead: 0, total: tracksToCheck.length, deadTracks: [] as Track[] };
    setHealthStats({ ...stats });

    const BATCH_SIZE = 8;
    for (let i = 0; i < tracksToCheck.length; i += BATCH_SIZE) {
      if (stopHealthCheckRef.current) break;

      const batch = tracksToCheck.slice(i, i + BATCH_SIZE);
      await Promise.all(batch.map(async (track) => {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 7000);
          
          const res = await fetch(track.url, { 
            method: 'GET', // Use GET with Range to bypass edge cache "lies"
            mode: 'cors',
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'manual',
            headers: {
              'Range': 'bytes=0-0'
            },
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          const isHtml = contentType.includes('text/html');

          // 206 = Partial Content (returned for Range requests)
          // 200 = Full Content (returned if server doesn't support Range but sends file)
          if ((res.status === 206 || res.status === 200) && !isHtml) {
            // Valid track
          } else {
            console.warn(`Health check FAILED for "${track.title}": Status ${res.status}${isHtml ? ' (HTML Redirect)' : ''}`, track.url);
            stats.dead++;
            stats.deadTracks.push(track);
          }
        } catch (e) {
          console.warn(`Health check ERROR for "${track.title}":`, e, track.url);
          stats.dead++;
          stats.deadTracks.push(track);
        }
        stats.checked++;
      }));

      setHealthStats({ ...stats });
      // UI Yield
      await new Promise(r => setTimeout(r, 20));
    }
    setIsCheckingHealth(false);
  };

  const handleStopHealthCheck = () => {
    stopHealthCheckRef.current = true;
    setIsCheckingHealth(false);
  };

  const handleAltSearch = (track: Track) => {
    if (!track.sha256) {
      alert('Track missing SHA256, cannot search for alternatives.');
      return;
    }
    
    const alternatives = tracks.filter(t => 
      t.sha256 === track.sha256 && 
      t.url !== track.url && 
      !t.deleted
    );
    
    if (alternatives.length > 0) {
      const serverNames = alternatives.map(a => {
        try { return new URL(a.url).hostname; } catch { return 'Unknown'; }
      });
      alert(`Found ${alternatives.length} alternative links on: ${Array.from(new Set(serverNames)).join(', ')}. Search for this song in the Global Feed to find and import them.`);
    } else {
      alert('No alternative links found for this specific file on the network yet.');
    }
  };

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
      blossomServers: filtered
    });
  };

  const handlePublishRelays = async () => {
    if (isPublishingRelays) return;
    if (!confirm('Are you sure you want to publish your relay configuration (Kind 10002) to the Nostr network?')) return;
    setIsPublishingRelays(true);
    setPublishRelaysStatus('Publishing...');
    try {
      const relayUrls = connectionSettings.relays.map(r => r.url);
      const report = await nostrClient.publishRelayList(relayUrls);
      const okCount = report.results.filter(r => r.status === 'ok').length;
      setPublishRelaysStatus(`Published to ${okCount}/${report.results.length} relays!`);
      setTimeout(() => setPublishRelaysStatus(null), 4000);
    } catch (err: any) {
      console.error('Failed to publish relays:', err);
      setPublishRelaysStatus('Failed to publish list');
      setTimeout(() => setPublishRelaysStatus(null), 4000);
    } finally {
      setIsPublishingRelays(false);
    }
  };

  const handlePublishBlossom = async () => {
    if (isPublishingBlossom) return;
    if (!confirm('Are you sure you want to publish your Blossom media server configuration (Kind 10063) to the Nostr network?')) return;
    setIsPublishingBlossom(true);
    setPublishBlossomStatus('Publishing...');
    try {
      const report = await nostrClient.publishBlossomList(connectionSettings.blossomServers);
      const okCount = report.results.filter(r => r.status === 'ok').length;
      setPublishBlossomStatus(`Published to ${okCount}/${report.results.length} relays!`);
      setTimeout(() => setPublishBlossomStatus(null), 4000);
    } catch (err: any) {
      console.error('Failed to publish Blossom servers:', err);
      setPublishBlossomStatus('Failed to publish list');
      setTimeout(() => setPublishBlossomStatus(null), 4000);
    } finally {
      setIsPublishingBlossom(false);
    }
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
                {sortedRelays.map((relay) => (
                  <div 
                    key={relay.url}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#20202A] text-xs font-mono select-none"
                  >
                    <div className="flex items-center gap-3 truncate">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        relay.status === 'connected' ? 'bg-orange-400' :
                        relay.status === 'connecting' ? 'bg-amber-550' :
                        'bg-zinc-650'
                      }`} />
                      <span className="text-zinc-200 truncate font-bold">
                        {relay.url}
                        {relay.isTransient && (
                          <span className="ml-2 text-[8px] text-zinc-500 italic font-bold uppercase tracking-wider">
                            (User Profile / Discovered)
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

              {userProfile && !userProfile.isGuest ? (
                <button
                  type="button"
                  disabled={isPublishingRelays}
                  onClick={handlePublishRelays}
                  className="w-full mt-3 py-2.5 px-4 bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-[10px] rounded-xl cursor-pointer transition-all disabled:opacity-50 uppercase tracking-widest flex items-center justify-center gap-2 border-none"
                >
                  {isPublishingRelays ? (
                    <RefreshCcw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Globe className="w-3.5 h-3.5" />
                  )}
                  {publishRelaysStatus || 'Publish Relay List to Nostr (Kind 10002)'}
                </button>
              ) : (
                <p className="text-[9px] text-zinc-550 italic font-bold uppercase tracking-wider mt-3 text-center">
                  {userProfile?.isGuest 
                    ? 'Guest profiles cannot publish to relays' 
                    : 'Please log in to publish relays to the network'}
                </p>
              )}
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
                {nostrClient.getAllBlossomServers().map((url) => {
                  const isDefault = DEFAULT_BLOSSOM_SERVERS.some(
                    d => d.toLowerCase().replace(/\/$/, '') === url.toLowerCase().replace(/\/$/, '')
                  );
                  return (
                    <div 
                      key={url}
                      className="flex items-center justify-between p-3 rounded-xl border border-transparent bg-[#20202A] transition-all select-none"
                    >
                      <div className="flex items-center gap-3 truncate flex-1">
                        <div className={`h-2.5 w-2.5 rounded-full shrink-0 ${isDefault ? 'bg-zinc-650' : 'bg-emerald-500'}`} />
                        <span className="text-zinc-200 text-xs font-mono truncate font-bold">
                          {url}
                          {!isDefault && (
                            <span className="ml-2 text-[8px] text-zinc-500 italic font-bold uppercase tracking-wider">
                              (Discovered)
                            </span>
                          )}
                        </span>
                      </div>
                      {!isDefault && (
                        <button
                          type="button"
                          onClick={() => handleRemoveBlossom(url)}
                          className="p-1 px-1.5 text-zinc-550 hover:text-rose-450 hover:bg-white/5 rounded cursor-pointer transition-colors border-none bg-transparent"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {userProfile && !userProfile.isGuest ? (
                <button
                  type="button"
                  disabled={isPublishingBlossom}
                  onClick={handlePublishBlossom}
                  className="w-full mt-3 py-2.5 px-4 bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-[10px] rounded-xl cursor-pointer transition-all disabled:opacity-50 uppercase tracking-widest flex items-center justify-center gap-2 border-none"
                >
                  {isPublishingBlossom ? (
                    <RefreshCcw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <HardDrive className="w-3.5 h-3.5" />
                  )}
                  {publishBlossomStatus || 'Publish Blossom Servers to Nostr (Kind 10063)'}
                </button>
              ) : (
                <p className="text-[9px] text-zinc-550 italic font-bold uppercase tracking-wider mt-3 text-center">
                  {userProfile?.isGuest 
                    ? 'Guest profiles cannot publish to Blossom servers' 
                    : 'Please log in to publish Blossom servers to the network'}
                </p>
              )}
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
              {/* Song Health Check Section */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 py-2 border-b border-white/5 pb-6">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-zinc-200">Library Health Check</p>
                  <p className="text-[10px] text-zinc-500 max-w-lg">
                    Scans your library tracks to ensure their audio files are still hosted and accessible. 
                    Detects dead links caused by server removals or outages.
                  </p>
                  {healthStats && (
                    <div className="mt-3 space-y-3">
                      {/* Progress Bar */}
                      <div className="w-full bg-black/40 rounded-full h-1.5 border border-white/5 overflow-hidden">
                        <div 
                          className="h-full bg-orange-500 transition-all duration-300" 
                          style={{ width: `${Math.round((healthStats.checked / healthStats.total) * 100)}%` }}
                        />
                      </div>
                      
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4 text-[9px] font-mono text-zinc-400 uppercase tracking-wider font-bold">
                          <span>Checked: {healthStats.checked} / {healthStats.total}</span>
                          <span className={healthStats.dead > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                            Dead Links: {healthStats.dead}
                          </span>
                        </div>
                        {healthStats.checked === healthStats.total && healthStats.dead === 0 && (
                          <div className="flex items-center gap-1.5 text-[9px] text-emerald-400 font-black uppercase">
                            <CheckCircle2 className="w-3 h-3" />
                            Library is Healthy
                          </div>
                        )}
                      </div>

                      {/* Dead Tracks List */}
                      {healthStats.deadTracks.length > 0 && (
                        <div className="bg-[#12121A] rounded-xl border border-white/5 overflow-hidden max-h-[200px] flex flex-col">
                          <div className="p-2 border-b border-white/5 bg-black/20 flex items-center justify-between">
                            <span className="text-[8px] font-black text-rose-400 uppercase tracking-widest ml-1">Detected Dead Tracks</span>
                            <button 
                              onClick={() => setHealthStats(null)}
                              className="text-[8px] font-bold text-zinc-500 hover:text-white uppercase bg-transparent border-none cursor-pointer px-2"
                            >
                              Clear
                            </button>
                          </div>
                          <div className="overflow-y-auto p-1 divide-y divide-white/5">
                            {healthStats.deadTracks.map((track) => (
                              <div key={track.id} className="p-2 flex items-center justify-between gap-3 group">
                                <div className="min-w-0 flex-1">
                                  <p className="text-[10px] font-bold text-zinc-200 truncate">{track.title}</p>
                                  <p className="text-[8px] text-zinc-500 font-medium truncate">{track.artist}</p>
                                </div>
                                <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <button 
                                    onClick={() => window.open(`https://njump.me/${track.id}`, '_blank')}
                                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white transition-all cursor-pointer border-none"
                                    title="Open in njump"
                                  >
                                    <Globe className="w-3 h-3" />
                                  </button>
                                  <button 
                                    onClick={() => handleAltSearch(track)}
                                    className="p-1.5 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 hover:text-orange-300 transition-all cursor-pointer border-none"
                                    title="Search for alternatives"
                                  >
                                    <Search className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isCheckingHealth && (
                    <button
                      onClick={handleStopHealthCheck}
                      className="py-2.5 px-4 bg-rose-500/20 text-rose-400 font-extrabold text-[10px] rounded-xl hover:bg-rose-500/30 cursor-pointer transition-all uppercase tracking-widest border border-rose-500/20"
                    >
                      Stop
                    </button>
                  )}
                  <button
                    onClick={handleCheckHealth}
                    disabled={isCheckingHealth}
                    className="py-2.5 px-4 bg-orange-500 text-white font-extrabold text-[10px] rounded-xl hover:bg-orange-655 cursor-pointer transition-all disabled:opacity-30 disabled:hover:bg-orange-500 uppercase tracking-widest flex items-center gap-2 border-none"
                  >
                    {isCheckingHealth ? <HeartPulse className="w-3.5 h-3.5" /> : <Activity className="w-3.5 h-3.5" />}
                    {isCheckingHealth ? 'Checking...' : 'Check Health'}
                  </button>
                </div>
              </div>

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
                  className="py-2.5 px-4 bg-rose-555/20 hover:bg-rose-500 text-white font-extrabold text-[10px] rounded-xl cursor-pointer transition-all uppercase tracking-widest border-none"
                >
                  Reset App
                </button>
              </div>

              {/* Network Stats Dropdown */}
              <div className="border-t border-white/5 pt-6">
                <button
                  type="button"
                  onClick={() => setIsStatsOpen(!isStatsOpen)}
                  className="w-full flex items-center justify-between py-3 px-4 bg-black/20 hover:bg-black/35 border border-white/5 rounded-xl transition-all cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <Activity className="w-4 h-4 text-cyan-400" />
                    <div>
                      <span className="text-xs font-bold text-zinc-250">Network Stats</span>
                      <p className="text-[9px] text-zinc-500 uppercase tracking-wider font-bold">Blossom storage hosts & mirror distribution analysis</p>
                    </div>
                  </div>
                  {isStatsOpen ? (
                    <ChevronDown className="w-4 h-4 text-zinc-450" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-zinc-450" />
                  )}
                </button>

                {isStatsOpen && (
                  <div className="mt-4 p-4 bg-black/15 border border-white/5 rounded-xl space-y-6 animate-fade-in">
                    
                    {/* Blossom Hosts & Counts */}
                    <div className="space-y-3">
                      <h4 className="text-[10px] font-black text-cyan-450 uppercase tracking-widest border-b border-white/5 pb-2">Active Configured Nodes (Library Usage)</h4>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs font-mono">
                          <thead>
                            <tr className="border-b border-white/5 text-[9px] text-zinc-550 uppercase tracking-widest font-black">
                              <th className="py-2">Host URL</th>
                              <th className="py-2 text-right">Songs Hosted</th>
                              <th className="py-2 text-right">Images Hosted</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5 text-zinc-300">
                            {configuredNodesStats.map((stat) => (
                              <tr key={stat.url} className="hover:bg-white/2">
                                <td className="py-2.5 pr-4 truncate max-w-xs sm:max-w-md font-bold">{stat.url}</td>
                                <td className="py-2.5 text-right font-black text-zinc-200">{stat.songs}</td>
                                <td className="py-2.5 text-right font-black text-zinc-200">{stat.images}</td>
                              </tr>
                            ))}
                            {configuredNodesStats.length === 0 && (
                              <tr>
                                <td colSpan={3} className="py-4 text-center text-zinc-550 font-bold">No active storage node statistics available.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Mirror Distribution Chart */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h4 className="text-[10px] font-black text-cyan-450 uppercase tracking-widest border-b border-white/5 pb-2">Mirror Distribution (Redundancy Analysis)</h4>
                      <div className="space-y-3">
                        {mirrorDistributionChart.map(({ mirrorCount, songCount, percent }) => (
                          <div key={mirrorCount} className="flex items-center gap-4 text-[10px] font-mono">
                            <span className="w-24 text-zinc-400 font-bold shrink-0">{mirrorCount} {mirrorCount === 1 ? 'Copy' : 'Copies'}</span>
                            <div className="flex-1 bg-black/40 rounded-full h-2.5 border border-white/5 overflow-hidden relative">
                              <div className="h-full bg-cyan-500/80 rounded-full transition-all duration-550" style={{ width: `${percent}%` }} />
                            </div>
                            <span className="w-16 text-zinc-350 text-right font-black shrink-0">{songCount} {songCount === 1 ? 'Song' : 'Songs'}</span>
                          </div>
                        ))}
                        {mirrorDistributionChart.length === 0 && (
                          <p className="text-center text-xs text-zinc-550 py-2 font-bold">No tracks in library to analyze redundancy.</p>
                        )}
                      </div>
                    </div>

                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
});

export default Settings;
