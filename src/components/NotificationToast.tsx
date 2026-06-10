/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  MessageSquare, 
  Music, 
  CheckCircle2, 
  AlertCircle, 
  Info,
  X
} from 'lucide-react';
import { AppNotification } from '../types';
import AlbumArt from './AlbumArt';

interface NotificationToastProps {
  notifications: AppNotification[];
  onDismiss: (id: string) => void;
}

const NotificationToast: React.FC<NotificationToastProps> = ({ notifications, onDismiss }) => {
  const getIcon = (type: string) => {
    switch (type) {
      case 'chat': return <MessageSquare className="w-4 h-4 text-orange-500" />;
      case 'playback': return <Music className="w-4 h-4 text-cyan-400" />;
      case 'task_success': return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      case 'task_failed': return <AlertCircle className="w-4 h-4 text-rose-500" />;
      default: return <Info className="w-4 h-4 text-zinc-400" />;
    }
  };

  return (
    <div className="fixed bottom-24 lg:bottom-28 right-4 sm:right-8 z-[100] flex flex-col gap-3 pointer-events-none max-w-[320px] w-full">
      <AnimatePresence mode="popLayout">
        {notifications.map((n) => (
          <motion.div
            key={n.id}
            layout
            initial={{ opacity: 0, x: 50, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 20, scale: 0.9, transition: { duration: 0.2 } }}
            className={`pointer-events-auto group relative overflow-hidden bg-[#1A1A24]/90 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl shadow-black/50 p-4 flex gap-4`}
          >
            {/* Type Accent Line */}
            <div className={`absolute top-0 bottom-0 left-0 w-1 ${
              n.type === 'chat' ? 'bg-orange-500' :
              n.type === 'playback' ? 'bg-cyan-500' :
              n.type === 'task_success' ? 'bg-emerald-500' :
              n.type === 'task_failed' ? 'bg-rose-500' : 'bg-zinc-500'
            }`} />

            {/* Content */}
            {n.image ? (
              <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-white/5">
                <AlbumArt src={n.image} className="w-full h-full object-cover" />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center shrink-0 border border-white/5">
                {getIcon(n.type)}
              </div>
            )}

            <div className="flex-1 min-w-0 py-0.5">
              <h4 className="text-[11px] font-black text-white uppercase tracking-wider truncate mb-0.5">
                {n.title}
              </h4>
              <p className="text-xs font-medium text-zinc-400 line-clamp-2 leading-snug">
                {n.message}
              </p>
            </div>

            {/* Dismiss */}
            <button
              onClick={() => onDismiss(n.id)}
              className="absolute top-2 right-2 p-1.5 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-white/5 text-zinc-500 hover:text-white transition-all border-none bg-transparent cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

export default NotificationToast;
