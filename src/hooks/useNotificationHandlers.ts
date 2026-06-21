import { useEffect, useRef } from 'react';
import { NostrProfile, Track, ActivityTask, AppNotification } from '../types';

interface NotificationHandlersProps {
  userProfile: NostrProfile | null;
  currentTrack: Track | null;
  activeTasks: ActivityTask[];
  addNotification: (notification: Omit<AppNotification, 'id' | 'timestamp'>) => void;
  requestNotificationPermission: () => void;
}

export function useNotificationHandlers({
  userProfile,
  currentTrack,
  activeTasks,
  addNotification,
  requestNotificationPermission,
}: NotificationHandlersProps) {
  // Request OS Notification permission on login
  useEffect(() => {
    if (userProfile && !userProfile.isGuest) {
      requestNotificationPermission();
    }
  }, [userProfile, requestNotificationPermission]);

  // Notify on track change
  const lastNotifiedTrackIdRef = useRef<string | null>(null);
  const isFirstRenderRef = useRef(true);
  useEffect(() => {
    if (!currentTrack) return;

    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      lastNotifiedTrackIdRef.current = currentTrack.id;
      return;
    }

    if (currentTrack.id !== lastNotifiedTrackIdRef.current) {
      lastNotifiedTrackIdRef.current = currentTrack.id;
      addNotification({
        type: 'playback',
        title: 'Now Playing',
        message: `${currentTrack.title} — ${currentTrack.artist}`,
        image: currentTrack.image,
        duration: 3000,
        silent: true,
      });
    }
  }, [currentTrack, addNotification]);

  // Task success/fail notifications
  const lastProcessedTasksRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    activeTasks.forEach((task) => {
      if ((task.status === 'success' || task.status === 'failed') && !lastProcessedTasksRef.current.has(task.id)) {
        lastProcessedTasksRef.current.add(task.id);
        addNotification({
          type: task.status === 'success' ? 'task_success' : 'task_failed',
          title: task.status === 'success' ? 'Task Complete' : 'Task Failed',
          message: task.message || task.label,
          duration: 4000,
        });
      }
    });
  }, [activeTasks, addNotification]);
}
