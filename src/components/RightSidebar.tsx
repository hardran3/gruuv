/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo, useState, useRef, useEffect } from 'react';
import { 
  Send, 
  MessageSquare,
  X
} from 'lucide-react';
import { LiveRoom, LiveChatMessage, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';

interface RightSidebarProps {
  room: LiveRoom;
  chat: LiveChatMessage[];
  profiles: Record<string, NostrProfile>;
  onSendMessage: (msg: string) => void;
  onClose: () => void;
  userProfile: NostrProfile | null;
}

const RightSidebar = memo(function RightSidebar({
  room,
  chat,
  profiles,
  onSendMessage,
  onClose,
  userProfile
}: RightSidebarProps) {
  const [message, setMessage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chat]);

  useEffect(() => {
    const missingPubkeys = Array.from(new Set(
      chat.map(m => m.pubkey).filter(pk => !profiles[pk] && pk !== userProfile?.pubkey)
    ));
    if (missingPubkeys.length > 0) {
      nostrClient.fetchUserMetadata(missingPubkeys);
    }
  }, [chat, profiles, userProfile]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim()) {
      onSendMessage(message);
      setMessage('');
    }
  };

  const isLocalHost = room.id === userProfile?.pubkey;
  const djName = isLocalHost ? (userProfile?.name || 'Me') : (profiles[room.id]?.name || 'Anon DJ');

  return (
    <div className="w-80 bg-[#12121A] border-l border-white/5 flex flex-col h-full overflow-hidden shadow-2xl relative z-40">
      {/* Header */}
      <div className="p-4 border-b border-white/5 bg-[#16161E] flex items-center justify-between">
        <div className="flex items-center gap-2 overflow-hidden">
          <div className="w-8 h-8 rounded-lg bg-orange-500/20 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-orange-500" />
          </div>
          <div className="truncate">
            <h4 className="text-xs font-black text-white uppercase tracking-wider truncate">
              {room.title}
            </h4>
            <p className="text-[10px] text-zinc-500 font-bold">
              DJ: {djName}
            </p>
          </div>
        </div>
        <button 
          onClick={onClose}
          className="p-2 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-white transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Chat Messages */}
      <div 
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar"
      >
        {chat.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6">
            <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mb-3">
              <MessageSquare className="w-6 h-6 text-zinc-700" />
            </div>
            <p className="text-[11px] text-zinc-600 font-bold uppercase tracking-widest">
              No messages yet.<br/>Start the conversation!
            </p>
          </div>
        ) : (
          chat.map((msg) => {
            const isMe = msg.pubkey === userProfile?.pubkey;
            const isHost = msg.pubkey === room.id;
            const profile = profiles[msg.pubkey];
            const displayName = isMe ? (userProfile?.name || 'Me') : (profile?.name || 'Anon');

            return (
              <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 mb-1 px-1">
                  <span className={`text-[9px] font-black uppercase tracking-tighter ${isHost ? 'text-orange-500' : 'text-zinc-500'}`}>
                    {displayName} {isHost && '• HOST'}
                  </span>
                </div>
                <div className={`max-w-[90%] p-3 rounded-2xl text-xs font-medium leading-relaxed ${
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

      {/* Input */}
      <form 
        onSubmit={handleSend}
        className="p-4 border-t border-white/5 bg-[#16161E]"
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
            className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-orange-500 hover:bg-orange-400 disabled:opacity-50 disabled:bg-zinc-800 rounded-lg text-white transition-all"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
});

export default RightSidebar;
