/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Track, NostrProfile, LiveRoom, LiveChatMessage } from '../types';
import { nostrClient } from '../utils/nostr';

interface UseLiveRoomHandlersParams {
  userProfile: NostrProfile | null;
  authorityMode: 'local' | 'guest';
  liveStations: Record<string, any>;
  liveChat: LiveChatMessage[];
  activeTab: string;
  isPlaying: boolean;
  queue: Track[];
  audioRef: React.RefObject<HTMLAudioElement>;
  profiles: Record<string, any>;
  setAuthorityMode: (mode: 'local' | 'guest') => void;
  setIsLive: (live: boolean) => void;
  setRepeatMode: (mode: 'none' | 'one' | 'all') => void;
  setShuffleMode: (shuffle: boolean) => void;
  setLiveChat: (fn: (prev: LiveChatMessage[]) => LiveChatMessage[]) => void;
  syncState: (queue: Track[], trackId: string, position: number, status: 'PLAYING' | 'PAUSED') => void;
  handleAddToQueue: (track: Track | Track[]) => void;
  playTrack: (track: Track) => void;
  handlePlayNext: (track: Track) => void;
  addNotification: (n: any) => void;
}

export function useLiveRoomHandlers({
  userProfile,
  authorityMode,
  liveStations,
  liveChat,
  activeTab,
  isPlaying,
  queue,
  audioRef,
  profiles,
  setAuthorityMode,
  setIsLive,
  setRepeatMode,
  setShuffleMode,
  setLiveChat,
  syncState,
  handleAddToQueue,
  playTrack,
  handlePlayNext,
  addNotification,
}: UseLiveRoomHandlersParams) {
  const [activeLiveRoom, setActiveLiveRoom] = useState<LiveRoom | null>(null);
  const [showMobileChat, setShowMobileChat] = useState(false);
  const [handledRequests, setHandledRequests] = useState<Set<string>>(new Set());

  const lastSyncTsRef = useRef<number>(0);
  const lastSyncedTrackIdRef = useRef<string | undefined>(undefined);
  const lastSyncedStatusRef = useRef<string | undefined>(undefined);

  // Guest Mode Sync: Follow DJ's playback state
  useEffect(() => {
    if (authorityMode !== 'guest' || !activeLiveRoom) return;
    const latestRoomState = liveStations[activeLiveRoom.id];
    if (!latestRoomState) return;

    const isNewer = latestRoomState.lastUpdate > lastSyncTsRef.current;
    const trackChanged = latestRoomState.currentTrackId !== lastSyncedTrackIdRef.current;
    const statusChanged = latestRoomState.status !== lastSyncedStatusRef.current;
    const hasNoQueue = !queue || queue.length === 0;

    if (!isNewer && !trackChanged && !statusChanged && !hasNoQueue) return;
    if (!latestRoomState.queue || latestRoomState.queue.length === 0) return;

    lastSyncTsRef.current = latestRoomState.lastUpdate;
    lastSyncedTrackIdRef.current = latestRoomState.currentTrackId;
    lastSyncedStatusRef.current = latestRoomState.status;

    const now = Math.floor(Date.now() / 1000);
    const elapsed = Math.max(0, now - latestRoomState.lastUpdate);
    const correctedPosition = latestRoomState.status === 'PLAYING'
      ? latestRoomState.position + elapsed
      : latestRoomState.position;

    syncState(latestRoomState.queue, latestRoomState.currentTrackId, correctedPosition, latestRoomState.status);
  }, [liveStations, authorityMode, activeLiveRoom, syncState, queue.length]);

  // Chat notification for messages while sidebar is closed
  const lastProcessedChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (liveChat.length === 0) return;
    const latest = liveChat[liveChat.length - 1];
    if (latest.id === lastProcessedChatIdRef.current) return;
    lastProcessedChatIdRef.current = latest.id;
    const isSelf = latest.pubkey.toLowerCase() === userProfile?.pubkey?.toLowerCase();
    if (!isSelf && activeTab !== 'live-session') {
      const profile = profiles[latest.pubkey];
      const displayMessage = latest.request
        ? `Song Request: ${latest.request.title} - ${latest.request.artist}`
        : latest.content;
      addNotification({
        type: 'chat',
        title: `Message from ${profile?.name || 'Anon'}`,
        message: displayMessage,
        image: profile?.picture,
        data: { roomId: latest.roomId },
        silent: true
      });
    }
  }, [liveChat, activeTab, userProfile?.pubkey, profiles, addNotification]);

  const handleJoinRoom = useCallback((room: LiveRoom) => {
    setActiveLiveRoom(room);
    setAuthorityMode('guest');
    setIsLive(true);
    setRepeatMode('none');
    setShuffleMode(false);
    lastSyncTsRef.current = room.lastUpdate;
    const now = Math.floor(Date.now() / 1000);
    const elapsed = Math.max(0, now - room.lastUpdate);
    const correctedPosition = room.status === 'PLAYING' ? room.position + elapsed : room.position;
    syncState(room.queue, room.currentTrackId, correctedPosition, room.status);
  }, [setAuthorityMode, setIsLive, setRepeatMode, setShuffleMode, syncState]);

  const handleSendTrackRequest = useCallback(async (track: Track) => {
    if (authorityMode === 'guest' && activeLiveRoom) {
      const payload = JSON.stringify({
        type: 'track_request',
        track: { id: track.id, title: track.title, artist: track.artist, album: track.album, url: track.url, sha256: track.sha256, image: track.image, duration: track.duration, pubkey: track.pubkey }
      });
      const signed = await nostrClient.publishChatMessage(payload, activeLiveRoom.id);
      if (signed) {
        setLiveChat(prev => {
          if (prev.some(m => m.id === signed.id)) return prev;
          return [...prev, { id: signed.id, pubkey: signed.pubkey, content: signed.content, createdAt: signed.created_at, roomId: activeLiveRoom.id, request: track }].slice(-100);
        });
      }
      addNotification({ id: `req-sent-${Date.now()}`, title: 'Request Sent', message: `Requested "${track.title}" from the DJ.`, type: 'info', timestamp: Date.now() });
    }
  }, [authorityMode, activeLiveRoom, addNotification, setLiveChat]);

  const handleTrackSelectWrapped = useCallback((track: Track) => {
    if (authorityMode === 'guest') handleSendTrackRequest(track);
    else playTrack(track);
  }, [authorityMode, handleSendTrackRequest, playTrack]);

  const handlePlayNextWrapped = useCallback((track: Track) => {
    if (authorityMode === 'guest') handleSendTrackRequest(track);
    else handlePlayNext(track);
  }, [authorityMode, handleSendTrackRequest, handlePlayNext]);

  const handleAddToQueueWrapped = useCallback((trackOrTracks: Track | Track[]) => {
    if (authorityMode === 'guest') {
      if (Array.isArray(trackOrTracks)) trackOrTracks.forEach(t => handleSendTrackRequest(t));
      else handleSendTrackRequest(trackOrTracks);
    } else {
      handleAddToQueue(trackOrTracks);
    }
  }, [authorityMode, handleSendTrackRequest, handleAddToQueue]);

  const onApproveRequest = useCallback((msg: LiveChatMessage) => {
    if (msg.request) {
      handleAddToQueue(msg.request);
      setHandledRequests(prev => new Set([...prev, msg.id]));
      addNotification({ id: `req-appr-${Date.now()}`, title: 'Request Approved', message: `Added "${msg.request.title}" to the queue.`, type: 'info', timestamp: Date.now() });
    }
  }, [handleAddToQueue, addNotification]);

  const onRejectRequest = useCallback((msg: LiveChatMessage) => {
    setHandledRequests(prev => new Set([...prev, msg.id]));
  }, []);

  const handleSendChatMessage = useCallback(async (msg: string) => {
    if (!activeLiveRoom) return;
    const signed = await nostrClient.publishChatMessage(msg, activeLiveRoom.id);
    if (signed) {
      setLiveChat(prev => {
        if (prev.some(m => m.id === signed.id)) return prev;
        return [...prev, { id: signed.id, pubkey: signed.pubkey, content: signed.content, createdAt: signed.created_at, roomId: activeLiveRoom.id }].slice(-100);
      });
    }
  }, [activeLiveRoom, setLiveChat]);

  const handleLeaveRoom = useCallback(() => {
    setShowMobileChat(false);
    setActiveLiveRoom(null);
    setAuthorityMode('local');
    setIsLive(false);
  }, [setAuthorityMode, setIsLive]);

  const handleCloseSidebar = useCallback(() => {
    if (showMobileChat) setShowMobileChat(false);
    else {
      setActiveLiveRoom(null);
      setAuthorityMode('local');
      setIsLive(false);
    }
  }, [showMobileChat, setAuthorityMode, setIsLive]);

  const handleToggleLive = useCallback((isLive: boolean, setIsLive: (v: boolean) => void) => {
    const newLive = !isLive;
    setIsLive(newLive);
    if (newLive && userProfile) {
      setActiveLiveRoom({
        id: userProfile.pubkey,
        host: userProfile.pubkey,
        title: `${userProfile.name}'s Station`,
        queue,
        status: isPlaying ? 'PLAYING' : 'PAUSED',
        position: audioRef.current?.currentTime || 0,
        lastUpdate: Math.floor(Date.now() / 1000)
      });
    } else if (!newLive && activeLiveRoom?.host === userProfile?.pubkey) {
      setActiveLiveRoom(null);
    }
  }, [userProfile, queue, isPlaying, audioRef, activeLiveRoom]);

  return {
    activeLiveRoom,
    setActiveLiveRoom,
    showMobileChat,
    setShowMobileChat,
    handledRequests,
    handleJoinRoom,
    handleSendTrackRequest,
    handleTrackSelectWrapped,
    handlePlayNextWrapped,
    handleAddToQueueWrapped,
    onApproveRequest,
    onRejectRequest,
    handleSendChatMessage,
    handleLeaveRoom,
    handleCloseSidebar,
    handleToggleLive,
  };
}
