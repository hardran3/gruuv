/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, memo, useEffect, useMemo } from 'react';
import { 
  Compass, 
  Search,
  Users, 
  Library, 
  UploadCloud,
  Settings, 
  Layers, 
  Plus, 
  Globe,
  Sparkle,
  Radio,
  Loader,
  CheckCircle2,
  AlertCircle,
  Activity
} from 'lucide-react';
import { Playlist, NostrRelay, ActivityTask, UserStatus, NostrProfile } from '../types';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onResetLibrary: () => void;
  playlists: Playlist[];
  onSelectPlaylist: (playlist: Playlist) => void;
  onCreatePlaylist: () => void;
  relays: NostrRelay[];
  activePlaylistId: string | null;
  userPubkey?: string;
  activeTasks?: ActivityTask[];
  statusHistory?: UserStatus[];
  profiles?: Record<string, NostrProfile>;
  tracks?: import('../types').Track[];
}

const Sidebar = memo(function Sidebar({
  activeTab,
  setActiveTab,
  onResetLibrary,
  playlists,
  onSelectPlaylist,
  onCreatePlaylist,
  relays,
  activePlaylistId,
  userPubkey,
  activeTasks = [],
  statusHistory = [],
  profiles = {},
  tracks = []
}: SidebarProps) {
  const connectedRelaysCount = relays.filter(r => r.status === 'connected').length;

  const userPlaylists = playlists.filter(p => p.creator === userPubkey || p.creator === 'Local User');

  const mainNavItems = [
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'discover', label: 'Community Feed', icon: Users },
    { id: 'library', label: 'My Library', icon: Library },
    { id: 'upload', label: 'Upload Track', icon: UploadCloud },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const [tickerIndex, setTickerIndex] = useState(0);
  
  // Clean up social feed for the ticker - Only show the LATEST "Groove" activity for each user
  const tickerEvents = useMemo(() => {
    // 1. Filter out self
    const others = statusHistory.filter(s => s.pubkey !== userPubkey);
    
    // 2. Keep only the latest status per pubkey
    const latestPerUser = new Map<string, import('../types').UserStatus>();
    others.forEach(status => {
      const existing = latestPerUser.get(status.pubkey);
      if (!existing || status.createdAt > existing.createdAt) {
        latestPerUser.set(status.pubkey, status);
      }
    });

    // 3. Filter for "Groove" activity (known tracks)
    return Array.from(latestPerUser.values())
      .filter(status => {
        const potentialLinks = status.links || (status.link ? [status.link] : []);
        return tracks.some(t => {
          return potentialLinks.some(link => {
            if (link === t.url || link === t.id) return true;
            if (link.startsWith('36787:')) {
              const parts = link.split(':');
              return t.dTag === parts[2] && t.pubkey === parts[1];
            }
            if (t.sha256 && link === t.sha256) return true;
            return false;
          });
        });
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 10);
  }, [statusHistory, userPubkey, tracks]);

  useEffect(() => {
    if (tickerEvents.length > 1) {
      const interval = setInterval(() => {
        setTickerIndex(prev => (prev + 1) % tickerEvents.length);
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [tickerEvents.length]);

  return (
    <div className="w-64 bg-[#16161E] border-r border-white/5 flex flex-col h-full text-zinc-300">
      {/* Brand Header */}
      <div className="p-6 flex items-center gap-3 select-none">
        <div className="w-10 h-10 bg-gradient-to-br from-orange-400 to-rose-500 rounded-lg flex items-center justify-center shrink-0">
          <div className="w-5 h-5 bg-white rounded-full"></div>
        </div>
        <div>
          <h1 className="font-display font-black text-3xl tracking-tighter text-white uppercase leading-none">
            gruu<span className="text-orange-400">v</span>
          </h1>
        </div>
      </div>


      {/* Navigation Menus */}
      <div className="flex-1 overflow-y-auto px-3 space-y-6 py-2">
        {/* Main Routes */}
        <div>
          <p className="px-3 text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 font-mono">
            Menu
          </p>
          <ul className="space-y-1">
            {mainNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <li key={item.id}>
                  <button
                    onClick={() => {
                      if (item.id === 'library') onResetLibrary();
                      else setActiveTab(item.id);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-all duration-150 cursor-pointer select-none ${
                      isActive 
                        ? 'bg-orange-500/10 text-orange-400 shadow-inner border-l-2 border-orange-500 font-bold' 
                        : 'text-slate-400 hover:bg-[#20202A] hover:text-white'
                    }`}
                    id={`sidebar-nav-${item.id}`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-orange-400' : 'text-zinc-400'}`} />
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Playlists & Curation */}
        <div>
          <div className="px-3 flex items-center justify-between mb-2">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest font-mono">
              Your Playlists
            </p>
            <button
              onClick={onCreatePlaylist}
              className="text-zinc-500 hover:text-orange-400 p-0.5 rounded transition-colors duration-150 cursor-pointer hover:bg-zinc-800"
              title="Create new Playlist"
              id="sidebar-create-playlist-btn"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          
          <ul className="space-y-1">
            {userPlaylists.length === 0 ? (
              <li className="px-3 py-2 text-[11px] text-zinc-650 italic">
                No playlists added yet.
              </li>
            ) : (
              userPlaylists.map((playlist) => {
                const isSelected = activeTab === 'playlist-detail' && activePlaylistId === playlist.id;
                return (
                  <li key={playlist.id}>
                    <button
                      onClick={() => onSelectPlaylist(playlist)}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-xl text-left transition-all truncate hover:bg-[#20202A] hover:text-white cursor-pointer select-none ${
                        isSelected 
                          ? 'bg-orange-500/10 text-orange-400 border-r-2 border-orange-500 font-bold' 
                          : 'text-zinc-400'
                      }`}
                      id={`sidebar-playlist-${playlist.id}`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <Layers className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-orange-400' : 'text-zinc-500'}`} />
                        <span className="truncate">{playlist.title}</span>
                      </div>
                      <span className="text-[9px] px-1.5 py-0.5 bg-zinc-800 text-zinc-500 rounded font-mono">
                        {playlist.trackIds.length}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        {/* Activity & Tasks Ticker */}
        <div className="pt-2">
          <div className="px-3 flex items-center justify-between mb-3">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest font-mono flex items-center gap-1.5">
              <Activity className="w-3 h-3" />
              Activity
            </p>
          </div>

          <div className="space-y-2.5 px-2">
            {/* Active Tasks (Imports/Uploads) */}
            {activeTasks.length > 0 && activeTasks.map(task => (
              <div key={task.id} className="bg-white/5 rounded-xl p-2.5 border border-white/5 animate-pulse">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <p className="text-[10px] font-bold text-zinc-300 truncate">{task.label}</p>
                  <span className="text-[9px] font-mono font-bold text-orange-400">{Math.round(task.progress)}%</span>
                </div>
                <div className="w-full h-1 bg-zinc-800 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-gradient-to-r from-orange-500 to-rose-500 transition-all duration-300"
                    style={{ width: `${task.progress}%` }}
                  />
                </div>
              </div>
            ))}

            {/* Social Ticker */}
            {tickerEvents.length > 0 ? (
              <div className="relative h-12 overflow-hidden bg-[#12121A] rounded-xl border border-white/5 group/ticker">
                {tickerEvents.map((event, idx) => {
                  const isActive = idx === tickerIndex;
                  const profile = profiles[event.pubkey];
                  
                  return (
                    <div 
                      key={`${event.pubkey}-${event.createdAt}`}
                      className={`absolute inset-0 p-2 flex items-center gap-2.5 transition-all duration-500 transform ${
                        isActive ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'
                      }`}
                    >
                      <img 
                        src={profile?.picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${event.pubkey.slice(0, 8)}`}
                        className="w-7 h-7 rounded-lg border border-white/10 shrink-0"
                        alt=""
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[9px] font-black text-orange-500 truncate leading-none uppercase tracking-tighter">
                          {profile?.name || 'Anon'} is listening
                        </p>
                        <p className="text-[10px] font-bold text-white truncate mt-0.5">
                          {event.content}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : activeTasks.length === 0 && (
              <div className="px-3 py-4 text-center border border-dashed border-white/5 rounded-xl">
                <p className="text-[9px] text-zinc-600 font-bold uppercase tracking-widest">No active tasks</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Connection Indicator Footer */}
      <div 
        onClick={() => setActiveTab('settings')}
        className="p-4 border-t border-white/5 bg-[#12121A] hover:bg-[#20202A] transition-all duration-150 hover:cursor-pointer flex items-center justify-between text-xs"
        id="sidebar-footer-relay-status"
      >
        <div className="flex items-center gap-2">
          <span className={`relative flex h-2 w-2`}>
            {connectedRelaysCount > 0 && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            )}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${connectedRelaysCount > 0 ? 'bg-emerald-500' : 'bg-red-500'}`}></span>
          </span>
          <div className="text-left">
            <p className="text-zinc-300 font-semibold leading-none">Connection Status</p>
            <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
              {connectedRelaysCount} of {relays.length} Relays Connected
            </p>
          </div>
        </div>
        <Globe className="w-3.5 h-3.5 text-zinc-500" />
      </div>
    </div>
  );
});

export default Sidebar;
