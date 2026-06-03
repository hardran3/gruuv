/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, memo } from 'react';
import { 
  Compass, 
  Search,
  Users, 
  Library, 
  UploadCloud,
  Settings, 
  Layers, 
  Plus, 
  Globe
} from 'lucide-react';
import { Playlist, NostrRelay } from '../types';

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
  userPubkey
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
