/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import { Track, Playlist, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';
import { savePlaylist } from '../utils/db';

interface UsePlaylistHandlersParams {
  userProfile: NostrProfile | null;
  tracks: Track[];
  playlists: Playlist[];
  selectedPlaylist: Playlist | null;
  setPlaylists: (fn: (prev: Playlist[]) => Playlist[]) => void;
  setSelectedPlaylist: (p: Playlist | null) => void;
  setActiveTab: (tab: string) => void;
  setNavAlbum: (album: string | null) => void;
  setNavArtist: (artist: string | null) => void;
  setNavYear: (year: string | null) => void;
  setShowLoginModal: (show: boolean) => void;
  setEditingPlaylist: (p: Playlist | null) => void;
  completeTask: (id: string, message?: string) => void;
  failTask: (id: string, message?: string) => void;
  setActiveTasks: (fn: (prev: any[]) => any[]) => void;
  playCollection: (tracks: Track[], index: number) => void;
  queue: Track[];
}

export function usePlaylistHandlers({
  userProfile,
  tracks,
  playlists,
  selectedPlaylist,
  setPlaylists,
  setSelectedPlaylist,
  setActiveTab,
  setNavAlbum,
  setNavArtist,
  setNavYear,
  setShowLoginModal,
  setEditingPlaylist,
  completeTask,
  failTask,
  setActiveTasks,
  playCollection,
  queue,
}: UsePlaylistHandlersParams) {

  const handleCreatePlaylist = useCallback(() => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const defaultName = `Playlist #${playlists.length + 1}`;
    const title = prompt('Enter a title for your curated playlist:', defaultName);
    if (!title) return;

    const desc = prompt('Enter a short description summarizing the mood:', 'Standard Decentralized Playlist Draft');
    const newPlaylist: Playlist = {
      id: `local-plist-${Math.random().toString(36).substr(2, 9)}`,
      title,
      description: desc || '',
      trackIds: [],
      creator: userProfile.pubkey,
      creatorName: userProfile.name,
      createdAt: Math.floor(Date.now() / 1000),
      isPublic: false
    };

    nostrClient.publishPlaylist(newPlaylist).then((savedPlaylist) => {
      setPlaylists(prev => [...prev, savedPlaylist]);
      setSelectedPlaylist(savedPlaylist);
      setActiveTab('playlist-detail');
    });
  }, [userProfile, playlists.length, setPlaylists, setSelectedPlaylist, setActiveTab, setShowLoginModal]);

  const handleSelectPlaylist = useCallback((playlist: Playlist) => {
    setSelectedPlaylist(playlist);
    setActiveTab('playlist-detail');
  }, [setSelectedPlaylist, setActiveTab]);

  const handleSelectPlaylistFromSidebar = useCallback((playlist: Playlist) => {
    setSelectedPlaylist(playlist);
    setActiveTab('playlist-detail');
    setNavAlbum(null);
    setNavArtist(null);
    setNavYear(null);
  }, [setSelectedPlaylist, setActiveTab, setNavAlbum, setNavArtist, setNavYear]);

  const handleAddTrackToPlaylist = useCallback((trackId: string, playlistId: string) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;

    const track = tracks.find(t => t.id === trackId);
    const identifier = (track?.pubkey && track?.dTag) ? `36787:${track.pubkey}:${track.dTag}` : (track?.sha256 || trackId);

    if (pl.trackIds.includes(identifier)) { alert('Track already exists in this playlist!'); return; }

    const updatedPl = { ...pl, trackIds: [...pl.trackIds, identifier] };
    nostrClient.publishPlaylist(updatedPl, tracks).then((savedPlaylist) => {
      setPlaylists(prev => prev.map(p => p.id === playlistId ? savedPlaylist : p));
      if (selectedPlaylist?.id === playlistId) setSelectedPlaylist(savedPlaylist);
      alert(`Song curation completed for "${pl.title}"!`);
    });
  }, [userProfile, playlists, tracks, selectedPlaylist?.id, setPlaylists, setSelectedPlaylist, setShowLoginModal]);

  const handleRemoveTrackFromPlaylist = useCallback((trackId: string, playlistId: string) => {
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;

    const track = tracks.find(t => t.id === trackId);
    const identifier = (track?.pubkey && track?.dTag) ? `36787:${track.pubkey}:${track.dTag}` : (track?.sha256 || trackId);
    const updatedPl = { ...pl, trackIds: pl.trackIds.filter(id => id !== identifier && id !== trackId && id !== track?.sha256) };

    nostrClient.publishPlaylist(updatedPl, tracks).then((savedPlaylist) => {
      setPlaylists(prev => prev.map(p => p.id === playlistId ? savedPlaylist : p));
      if (selectedPlaylist?.id === playlistId) setSelectedPlaylist(savedPlaylist);
    });
  }, [playlists, tracks, selectedPlaylist?.id, setPlaylists, setSelectedPlaylist]);

  const handleDeletePlaylist = useCallback(async (playlistId: string) => {
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;
    try {
      const tombstone = { ...pl, deleted: true, createdAt: Math.floor(Date.now() / 1000) };
      if (pl.dTag) await nostrClient.deletePlaylist(tombstone);
      await savePlaylist(tombstone);
      setPlaylists(prev => {
        const idx = prev.findIndex(p => p.id === playlistId);
        if (idx === -1) return prev;
        const copy = [...prev];
        copy[idx] = tombstone;
        return copy;
      });
      if (selectedPlaylist?.id === playlistId) {
        setSelectedPlaylist(null);
        setActiveTab('library');
      }
    } catch (err) {
      console.error('Failed to delete playlist:', err);
      alert('Failed to delete playlist from the network.');
    }
  }, [playlists, selectedPlaylist?.id, setPlaylists, setSelectedPlaylist, setActiveTab]);

  const handleEditPlaylistSave = useCallback((updatedPlaylist: Playlist) => {
    setPlaylists(prev => prev.map(p => p.id === updatedPlaylist.id ? updatedPlaylist : p));
    if (selectedPlaylist?.id === updatedPlaylist.id) setSelectedPlaylist(updatedPlaylist);
    setEditingPlaylist(null);
  }, [selectedPlaylist?.id, setPlaylists, setSelectedPlaylist, setEditingPlaylist]);

  const handlePlayPlaylist = useCallback((playlist: Playlist) => {
    const playlistTracks = playlist.trackIds
      .map(id => {
        if (id.startsWith('36787:')) {
          const parts = id.split(':');
          return tracks.find(t => t.dTag === parts[2] && t.pubkey === parts[1] && !t.deleted);
        }
        const found = tracks.find(t => t.sha256 === id && !t.deleted);
        if (found) return found;
        return tracks.find(t => t.id === id && !t.deleted);
      })
      .filter((t): t is Track => !!t);

    if (playlistTracks.length === 0) return;
    playCollection(playlistTracks, 0);
  }, [tracks, playCollection]);

  const handleClonePlaylist = useCallback(async (playlist: Playlist) => {
    if (!userProfile) { setShowLoginModal(true); return; }
    const taskId = `import-playlist-${playlist.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, { id: taskId, type: 'import', label: `Importing Playlist: ${playlist.title}`, progress: 10, status: 'working' }]);
    try {
      const clonedPlaylist = await nostrClient.clonePlaylistToLibrary(playlist, tracks, userProfile);
      setPlaylists(prev => [...prev, clonedPlaylist]);
      savePlaylist(clonedPlaylist).catch(err => console.error('Failed to cache cloned playlist:', err));
      completeTask(taskId, `Imported Playlist "${playlist.title}"`);
    } catch (err) {
      console.error("Failed to clone playlist", err);
      failTask(taskId, `Failed to import playlist "${playlist.title}"`);
    }
  }, [userProfile, tracks, setPlaylists, setShowLoginModal, setActiveTasks, completeTask, failTask]);

  const handleSaveQueueAsPlaylist = useCallback(() => {
    if (!userProfile) { setShowLoginModal(true); return; }
    if (queue.length === 0) return;

    const title = prompt('Enter a title for this playlist from queue:', `Queue ${new Date().toLocaleDateString()}`);
    if (!title) return;

    const newPlaylist: Playlist = {
      id: `local-plist-${Math.random().toString(36).substr(2, 9)}`,
      title,
      description: 'Saved from play queue',
      trackIds: queue.map(t => (t.pubkey && t.dTag) ? `36787:${t.pubkey}:${t.dTag}` : t.id),
      creator: userProfile.pubkey,
      creatorName: userProfile.name,
      createdAt: Math.floor(Date.now() / 1000),
      isPublic: false
    };

    nostrClient.publishPlaylist(newPlaylist).then((savedPlaylist) => {
      setPlaylists(prev => [...prev, savedPlaylist]);
      alert(`Queue saved as playlist "${title}"!`);
    });
  }, [userProfile, queue, setPlaylists, setShowLoginModal]);

  return {
    handleCreatePlaylist,
    handleSelectPlaylist,
    handleSelectPlaylistFromSidebar,
    handleAddTrackToPlaylist,
    handleRemoveTrackFromPlaylist,
    handleDeletePlaylist,
    handleEditPlaylistSave,
    handlePlayPlaylist,
    handleClonePlaylist,
    handleSaveQueueAsPlaylist,
  };
}
