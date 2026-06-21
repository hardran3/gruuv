/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, memo } from 'react';
import { motion } from 'motion/react';
import { 
  Play, 
  Pause, 
  SkipBack, 
  SkipForward, 
  Volume2, 
  VolumeX, 
  Repeat, 
  Shuffle, 
  Heart, 
  ListMusic, 
  PlusSquare,
  Zap,
  ChevronDown,
  Info,
  Music,
  Send,
  MessageSquare,
  Check,
  Ban
} from 'lucide-react';
import AlbumArt from './AlbumArt';
import { Track, Playlist, LiveRoom, LiveChatMessage, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';

interface MobilePlayerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  progress: number;
  duration: number;
  onSeek: (time: number) => void;
  volume: number;
  onVolumeChange: (val: number) => void;
  isMuted: boolean;
  onToggleMute: () => void;
  repeatMode: 'none' | 'one' | 'all';
  onToggleRepeat: () => void;
  shuffleMode: boolean;
  onToggleShuffle: () => void;
  onShowQueue: () => void;
  onLike: (trackId: string) => void;
  playlists: Playlist[];
  onAddTrackToPlaylist: (trackId: string, playlistId: string) => void;
  onZapClick: (track: Track) => void;
  onViewMetadata?: (track: Track) => void;
  queueLength: number;
  userPubkey?: string;
  isLiked: boolean;
  likesCount?: number;
  isLoading: boolean;
  isGuest: boolean;
  activeLiveRoom?: LiveRoom | null;
  chat?: LiveChatMessage[];
  profiles?: Record<string, NostrProfile>;
  userProfile?: NostrProfile | null;
  onSendMessage?: (msg: string) => void;
  onApproveRequest?: (msg: LiveChatMessage) => void;
  onRejectRequest?: (msg: LiveChatMessage) => void;
  handledRequests?: Set<string>;
  initialTab?: 'player' | 'chat';
}

const MobilePlayerDrawer = memo(function MobilePlayerDrawerComponent({
  isOpen,
  onClose,
  currentTrack,
  isPlaying,
  onTogglePlay,
  onNext,
  onPrevious,
  progress,
  duration,
  onSeek,
  volume,
  onVolumeChange,
  isMuted,
  onToggleMute,
  repeatMode,
  onToggleRepeat,
  shuffleMode,
  onToggleShuffle,
  onShowQueue,
  onLike,
  playlists,
  onAddTrackToPlaylist,
  onZapClick,
  onViewMetadata,
  queueLength,
  userPubkey,
  isLiked,
  likesCount = 0,
  isLoading,
  isGuest,
  activeLiveRoom = null,
  chat = [],
  profiles = {},
  userProfile = null,
  onSendMessage,
  onApproveRequest,
  onRejectRequest,
  handledRequests,
  initialTab = 'player'
}: MobilePlayerDrawerProps) {
  const [showPlaylistMenu, setShowPlaylistMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<'player' | 'chat'>(initialTab);
  const [message, setMessage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (activeTab === 'chat' && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chat, activeTab]);

  // Fetch missing Nostr profiles
  useEffect(() => {
    if (!chat || chat.length === 0) return;
    const missingPubkeys = Array.from(new Set(
      chat.map(m => m.pubkey).filter(pk => profiles && !profiles[pk] && pk !== userPubkey)
    ));
    if (missingPubkeys.length > 0) {
      nostrClient.fetchUserMetadata(missingPubkeys);
    }
  }, [chat, profiles, userPubkey]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim() && onSendMessage) {
      onSendMessage(message);
      setMessage('');
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowPlaylistMenu(false);
      }
    };
    if (showPlaylistMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPlaylistMenu]);

  const userPlaylists = playlists.filter(
    p => p.creator === userPubkey || p.creator === 'Local User'
  );

  const formatTime = (time: number) => {
    if (isNaN(time) || !time) return '0:00';
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ translateY: '100%' }}
      animate={{ translateY: 0 }}
      exit={{ translateY: '100%' }}
      transition={{ type: 'spring', damping: 25, stiffness: 220 }}
      className="fixed inset-0 z-[100] bg-[#0F0F13] flex flex-col justify-between select-none overflow-hidden pb-[env(safe-area-inset-bottom)]"
    >
      {/* Blurred artwork ambient background */}
      <div className="absolute inset-0 z-0 opacity-30 filter blur-3xl pointer-events-none select-none scale-125 overflow-hidden">
        {currentTrack?.image ? (
          <img src={currentTrack.image} className="w-full h-full object-cover" alt="" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-orange-600/30 to-rose-600/30" />
        )}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F13] via-[#0F0F13]/90 to-transparent z-0 pointer-events-none" />

      {/* Relative container on top of backdrop */}
      <div className="relative z-10 flex flex-col h-full justify-between">
        
        {/* Header bar */}
        <header className="h-14 flex items-center justify-between px-6 shrink-0 pt-2">
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
          >
            <ChevronDown className="w-6 h-6" />
          </button>
          
          {activeLiveRoom ? (
            <div className="flex bg-white/5 p-1 rounded-full border border-white/5 shrink-0">
              <button
                onClick={() => setActiveTab('player')}
                className={`px-4 py-1.5 rounded-full text-[10px] font-black tracking-widest uppercase transition-all duration-200 cursor-pointer border-none bg-transparent ${
                  activeTab === 'player'
                    ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-md'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Player
              </button>
              <button
                onClick={() => setActiveTab('chat')}
                className={`px-4 py-1.5 rounded-full text-[10px] font-black tracking-widest uppercase transition-all duration-200 cursor-pointer border-none bg-transparent relative ${
                  activeTab === 'chat'
                    ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-md'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Chat
                {chat.length > 0 && activeTab !== 'chat' && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-orange-500 rounded-full border border-[#0F0F13]" />
                )}
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-black tracking-widest text-zinc-400 uppercase font-mono">
              Now Playing
            </span>
          )}

          {currentTrack && onViewMetadata ? (
            <button
              onClick={() => onViewMetadata(currentTrack)}
              className="p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
            >
              <Info className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-9 h-9" />
          )}
        </header>

        {activeTab === 'chat' && activeLiveRoom ? (
          <div className="flex-1 min-h-0 flex flex-col justify-between">
            {/* Compact Playback Strip when in Chat mode */}
            <div className="mx-6 mt-1 mb-2 px-4 py-2 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-between gap-3 backdrop-blur-md shrink-0 animate-in fade-in duration-300">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-white/5 relative bg-[#16161E]">
                  {currentTrack ? (
                    <AlbumArt src={currentTrack.image} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-700">
                      <Music className="w-4 h-4" />
                    </div>
                  )}
                  {isLoading && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
                      <div className="w-4 h-4 rounded-full border border-orange-500 border-t-transparent animate-spin" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 text-left">
                  <p className="text-xs font-bold text-white truncate leading-tight">
                    {currentTrack ? currentTrack.title : 'No Track Selected'}
                  </p>
                  <p className="text-[10px] font-semibold text-zinc-400 truncate mt-0.5">
                    {currentTrack ? currentTrack.artist : 'Choose a song'}
                  </p>
                </div>
              </div>
              
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={onTogglePlay}
                  disabled={(!currentTrack && queueLength === 0) || isGuest}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer border-none"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  onClick={onNext}
                  disabled={(!currentTrack && queueLength === 0) || isGuest}
                  className="w-8 h-8 rounded-full text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer border-none bg-transparent"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              </div>
            </div>

            {/* Chat message stream */}
            <div 
              ref={scrollRef}
              className="flex-1 overflow-y-auto px-6 py-4 space-y-4 custom-scrollbar"
            >
              {chat.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6">
                  <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mb-3">
                    <MessageSquare className="w-6 h-6 text-zinc-700" />
                  </div>
                  <p className="text-[11px] text-zinc-550 font-bold uppercase tracking-widest text-center">
                    No messages yet.<br/>Start the conversation!
                  </p>
                </div>
              ) : (
                chat.map((msg) => {
                  const isMe = msg.pubkey === userProfile?.pubkey;
                  const isHost = msg.pubkey === activeLiveRoom.id;
                  const profile = profiles[msg.pubkey];
                  const displayName = isMe ? (userProfile?.name || 'Me') : (profile?.name || 'Anon');

                  if (msg.request) {
                    const isHandled = handledRequests?.has(msg.id);
                    const isLocalHost = activeLiveRoom.id === userProfile?.pubkey;
                    return (
                      <div key={msg.id} className="flex flex-col items-start space-y-2 py-1.5 animate-in slide-in-from-left-2 duration-300">
                        <div className="flex items-center gap-1.5 px-1">
                          <div className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                          <span className="text-[9px] font-black uppercase tracking-tight text-orange-500">
                            {displayName} requested a song
                          </span>
                        </div>
                        <div className="w-full bg-[#1A1A24]/90 border border-white/10 rounded-2xl overflow-hidden flex flex-col shadow-lg">
                          <div className="flex items-center p-3 gap-3">
                            <AlbumArt 
                              src={msg.request.image} 
                              className="w-12 h-12 rounded-xl object-cover shrink-0 shadow-md border border-white/5" 
                            />
                            <div className="flex-1 min-w-0 text-left">
                              <p className="text-[11px] font-black text-white truncate tracking-tight">{msg.request.title}</p>
                              <p className="text-[10px] text-zinc-500 font-bold truncate">{msg.request.artist}</p>
                            </div>
                          </div>
                          
                          {isLocalHost && !isHandled && (
                            <div className="flex border-t border-white/5 h-10 divide-x divide-white/5">
                              <button 
                                onClick={() => onApproveRequest?.(msg)}
                                className="flex-1 flex items-center justify-center gap-2 hover:bg-emerald-500/10 text-emerald-500 transition-all text-[10px] font-black uppercase tracking-widest cursor-pointer border-none bg-transparent active:scale-95"
                              >
                                <Check className="w-3 h-3" />
                                Approve
                              </button>
                              <button 
                                onClick={() => onRejectRequest?.(msg)}
                                className="flex-1 flex items-center justify-center gap-2 hover:bg-rose-500/10 text-rose-500 transition-all text-[10px] font-black uppercase tracking-widest cursor-pointer border-none bg-transparent active:scale-95"
                              >
                                <Ban className="w-3 h-3" />
                                Reject
                              </button>
                            </div>
                          )}
                          
                          {isHandled && (
                            <div className="px-3 py-2 bg-white/5 text-[9px] font-black text-zinc-500 uppercase tracking-widest text-center border-t border-white/5 italic">
                              Request Handled
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        <span className={`text-[9px] font-black uppercase tracking-tighter ${isHost ? 'text-orange-500' : 'text-zinc-500'}`}>
                          {displayName} {isHost && '• HOST'}
                        </span>
                      </div>
                      <div className={`max-w-[90%] p-3 rounded-2xl text-xs font-medium leading-relaxed text-left ${
                        isMe 
                          ? 'bg-orange-500 text-white rounded-tr-none' 
                          : 'bg-white/5 text-zinc-300 rounded-tl-none border border-white/5'
                      }`}>
                        {msg.content}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Chat Input Field */}
            <form 
              onSubmit={handleSend}
              className="p-4 border-t border-white/5 bg-[#16161E]/95 backdrop-blur-xl shrink-0"
            >
              <div className="relative">
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Send a message..."
                  className="w-full bg-[#20202A] border border-white/5 rounded-xl py-3 pl-4 pr-12 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-orange-500/50 transition-all font-medium"
                />
                <button
                  type="submit"
                  disabled={!message.trim()}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-orange-500 hover:bg-orange-400 disabled:opacity-50 disabled:bg-zinc-800 rounded-lg text-white transition-all cursor-pointer border-none"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            {/* Large Album Art artwork */}
            <div className="flex-1 flex items-center justify-center px-8 py-2 min-h-0">
              <div className="w-full max-w-[280px] aspect-square rounded-[2rem] overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.8)] border border-white/10 relative shrink-0">
                {currentTrack ? (
                  <AlbumArt src={currentTrack.image} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-[#16161E] flex items-center justify-center text-zinc-750">
                    <Music className="w-16 h-16 text-zinc-700" />
                  </div>
                )}
                {isLoading && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
                    <div className="w-8 h-8 rounded-full border-2 border-orange-500 border-t-transparent animate-spin" />
                  </div>
                )}
              </div>
            </div>

            {/* Track Title and Actions Container */}
            <div className="space-y-6 shrink-0 pb-4">
              <div className="px-8 flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1 text-left">
                  <h2 className="text-xl font-black text-white truncate tracking-tight">
                    {currentTrack ? currentTrack.title : 'No Track Selected'}
                  </h2>
                  <p className="text-sm font-bold text-zinc-400 truncate mt-1">
                    {currentTrack ? currentTrack.artist : 'Choose a song to start listening'}
                  </p>
                </div>
                
                <div className="flex items-center gap-1.5 shrink-0">
                  {currentTrack && (
                    <>
                      <button 
                        onClick={() => onLike(currentTrack.id)} 
                        className={`p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          isLiked 
                            ? 'text-rose-500 border-rose-500/20 bg-rose-500/10' 
                            : 'text-zinc-400 border-white/5 bg-white/5 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                        {(likesCount || 0) > 0 && <span className="text-xs font-bold font-mono">{likesCount}</span>}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Time seeker progress bar */}
              <div className="px-8 space-y-1.5">
                <div className="w-full h-1.5 bg-zinc-800 rounded-full relative overflow-hidden">
                  <div 
                    className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-orange-400 to-rose-500 rounded-full"
                    style={{ width: `${(duration ? (progress / duration) : 0) * 100}%` }}
                  />
                  <input 
                    type="range"
                    min="0"
                    max={duration || 100}
                    value={progress}
                    disabled={!currentTrack || isGuest}
                    onChange={(e) => onSeek(Number(e.target.value))}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full disabled:cursor-not-allowed"
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-zinc-500">
                  <span>{formatTime(progress)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Playback Controls Row */}
              <div className="flex items-center justify-between px-8 py-1">
                <button 
                  onClick={onToggleShuffle}
                  className={`p-2.5 rounded-xl transition-all cursor-pointer ${
                    shuffleMode ? 'text-orange-400 bg-orange-500/10' : 'text-zinc-500 hover:text-zinc-350'
                  }`}
                >
                  <Shuffle className="w-5 h-5" />
                </button>

                <button 
                  onClick={onPrevious}
                  disabled={!currentTrack || isGuest}
                  className="p-2 text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <SkipBack className="w-6 h-6 fill-current" />
                </button>

                <button 
                  onClick={onTogglePlay}
                  disabled={(!currentTrack && queueLength === 0) || isGuest}
                  className="w-16 h-16 flex items-center justify-center rounded-full bg-gradient-to-r from-orange-500 to-rose-500 text-white hover:scale-105 active:scale-95 transition-transform shadow-xl shadow-orange-500/25 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed border-none smooth-gpu"
                >
                  {isPlaying ? (
                    <Pause className="w-7 h-7 fill-current" />
                  ) : (
                    <Play className="w-7 h-7 fill-current ml-1" />
                  )}
                </button>

                <button 
                  onClick={onNext}
                  disabled={(!currentTrack && queueLength === 0) || isGuest}
                  className="p-2 text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <SkipForward className="w-6 h-6 fill-current" />
                </button>

                <button 
                  onClick={onToggleRepeat}
                  className={`p-2.5 rounded-xl transition-all cursor-pointer relative ${
                    repeatMode !== 'none' ? 'text-orange-400 bg-orange-500/10' : 'text-zinc-500 hover:text-zinc-350'
                  }`}
                >
                  <Repeat className="w-5 h-5" />
                  {repeatMode === 'one' && (
                    <span className="absolute top-1.5 right-1.5 bg-orange-500 text-black text-[7px] font-black w-3.5 h-3.5 rounded-full flex items-center justify-center">1</span>
                  )}
                </button>
              </div>
            </div>

            {/* Volume & Queue bottom panel section */}
            <div className="px-8 pb-8 pt-4 space-y-4 border-t border-white/5 bg-white/[0.01] backdrop-blur-md shrink-0">
              <div className="flex items-center gap-3">
                <button 
                  onClick={onToggleMute}
                  className="cursor-pointer text-zinc-400 hover:text-white p-1 rounded transition-colors border-none bg-transparent"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4 text-rose-500" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                
                <input 
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  className="w-full h-1 bg-zinc-800 rounded-full appearance-none cursor-pointer accent-orange-500"
                />
              </div>

              <div className="flex items-center justify-between gap-4" ref={menuRef}>
                <div className="relative">
                  <button 
                    onClick={() => setShowPlaylistMenu(!showPlaylistMenu)}
                    disabled={!currentTrack}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-xs font-semibold rounded-xl text-zinc-300 border border-white/5 disabled:opacity-30 cursor-pointer"
                  >
                    <PlusSquare className="w-4 h-4 text-zinc-450" />
                    Add to Playlist
                  </button>

                  {showPlaylistMenu && currentTrack && (
                    <div className="absolute bottom-12 left-0 w-56 bg-[#1C1C26] border border-white/10 rounded-xl shadow-2xl p-2 z-50 text-left">
                      <p className="px-3 py-1.5 text-[9px] font-semibold text-zinc-500 uppercase tracking-widest font-mono border-b border-white/5 mb-1">
                        Curate into
                      </p>
                      <div className="max-h-36 overflow-y-auto space-y-0.5">
                        {userPlaylists.length === 0 ? (
                          <p className="px-3 py-2 text-xs text-zinc-550 italic">No Playlists</p>
                        ) : (
                          userPlaylists.map(pl => (
                            <button
                              key={pl.id}
                              onClick={() => {
                                onAddTrackToPlaylist(currentTrack.id, pl.id);
                                setShowPlaylistMenu(false);
                              }}
                              className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-orange-500/10 hover:text-orange-400 truncate cursor-pointer transition-colors border-none bg-transparent"
                            >
                              {pl.title}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button 
                  onClick={() => {
                    onClose();
                    onShowQueue();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-xs font-semibold rounded-xl text-zinc-300 border border-white/5 cursor-pointer relative"
                >
                  <ListMusic className="w-4 h-4 text-zinc-450" />
                  View Queue
                  {queueLength > 0 && (
                    <span className="bg-orange-500 text-black text-[9px] font-black min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center">
                      {queueLength}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
});

export default MobilePlayerDrawer;
