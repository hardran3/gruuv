/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, Dispatch, SetStateAction } from 'react';
import { Track, Playlist, NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';
import { saveTrack, savePlaylist } from '../utils/db';
import { mergeTrackBatches } from '../utils/grouping';

const upsertTrack = (newTrack: Track, prevTracks: Track[], currentPubkey: string | undefined) => {
  return mergeTrackBatches([newTrack], prevTracks, currentPubkey);
};

interface NostrActionsProps {
  userProfile: NostrProfile | null;
  tracks: Track[];
  setTracks: Dispatch<SetStateAction<Track[]>>;
  setPlaylists: Dispatch<SetStateAction<Playlist[]>>;
  setCommunityPubkeys: (pubkeys: string[]) => void;
  setShowLoginModal: (show: boolean) => void;
  setActiveTasks: Dispatch<SetStateAction<any[]>>;
  updateTask: (id: string, updates: any) => void;
  completeTask: (id: string, msg: string) => void;
  failTask: (id: string, msg: string) => void;
}

export function useNostrActions({
  userProfile,
  tracks,
  setTracks,
  setPlaylists,
  setCommunityPubkeys,
  setShowLoginModal,
  setActiveTasks,
  updateTask,
  completeTask,
  failTask
}: NostrActionsProps) {
  
  const handleToggleFollow = useCallback(async (pubkey: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    try {
      const newList = await nostrClient.toggleFollowUser(pubkey);
      setCommunityPubkeys(newList);
      nostrClient.fetchUserMetadata([pubkey]);
    } catch (err: any) {
      console.error('Failed to toggle follow user:', err);
    }
  }, [userProfile, setCommunityPubkeys, setShowLoginModal]);

  const handleLikeTrack = useCallback(async (trackId: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const track = tracks.find(t => t.id === trackId);
    if (!track) return;
    if (track.userLiked) return;

    // 1. Optimistic Update: instantly update React state
    setTracks(prev => prev.map(t => t.id === trackId ? {
      ...t,
      likesCount: t.likesCount + 1,
      userLiked: true
    } : t));

    // 2. Publish and persist asynchronously in the background
    (async () => {
      try {
        const likedCounts = await nostrClient.likeTrack(track);
        
        // Update with finalized count and ID list from relays
        setTracks(prev => {
          const updated = prev.map(t => t.id === trackId ? {
            ...t,
            likesCount: likedCounts,
            userLiked: true,
            likedEventIds: track.likedEventIds || t.likedEventIds
          } : t);
          
          const updatedTrack = updated.find(t => t.id === trackId);
          if (updatedTrack) {
            setTimeout(() => {
              saveTrack(updatedTrack, userProfile.pubkey)
                .catch(err => console.error('Failed to cache liked track:', err));
            }, 0);
          }
          return updated;
        });
      } catch (err) {
        console.error('Failed to publish like to relays:', err);
        // Revert optimistic update
        setTracks(prev => prev.map(t => t.id === trackId ? {
          ...t,
          likesCount: Math.max(0, t.likesCount - 1),
          userLiked: false
        } : t));
      }
    })();
  }, [userProfile, tracks, setTracks, setShowLoginModal]);

  const handleZapArtist = useCallback(async (trackId: string, amount: number, comment: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    await nostrClient.zapArtist(trackId, amount, comment, userProfile);
    // Refresh track stats
    setTracks(prev => {
      const updated = prev.map(t => {
        if (t.id === trackId) {
          return { ...t, zapsCount: t.zapsCount + amount };
        }
        return t;
      });
      const track = updated.find(t => t.id === trackId);
      if (track) saveTrack(track, userProfile.pubkey).catch(err => console.error('Failed to cache zapped track:', err));
      return updated;
    });
    alert(`Success! Broadcasted Zap Event of ${amount} Sats to creator.`);
  }, [userProfile, setTracks, setShowLoginModal]);

  const handlePostReview = useCallback((trackId: string, content: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    nostrClient.addComment(trackId, content, userProfile).then(() => {
      setTracks(prev => {
        const updated = prev.map(t => {
          if (t.id === trackId) {
            return { ...t, commentsCount: t.commentsCount + 1 };
          }
          return t;
        });
        const track = updated.find(t => t.id === trackId);
        if (track) saveTrack(track, userProfile.pubkey).catch(err => console.error('Failed to cache commented track:', err));
        return updated;
      });
    });
  }, [userProfile, setTracks, setShowLoginModal]);

  const handlePinTrack = useCallback((track: Track) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const trackId = track.dTag ? `36787:${track.pubkey}:${track.dTag}` : track.id;
    const isPinned = current.pinnedTracks.includes(trackId);
    
    const newProfile = {
      ...current,
      pinnedTracks: isPinned ? current.pinnedTracks.filter(id => id !== trackId) : [...current.pinnedTracks, trackId]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile, setShowLoginModal]);

  const handlePinAlbum = useCallback((title: string, artist: string) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const isPinned = current.pinnedAlbums.some(a => a.title === title && a.artist === artist);
    
    const newProfile = {
      ...current,
      pinnedAlbums: isPinned 
        ? current.pinnedAlbums.filter(a => !(a.title === title && a.artist === artist))
        : [...current.pinnedAlbums, { title, artist }]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile, setShowLoginModal]);

  const handlePinArtist = useCallback((artist: string) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const isPinned = current.pinnedArtists.includes(artist);
    
    const newProfile = {
      ...current,
      pinnedArtists: isPinned 
        ? current.pinnedArtists.filter(a => a !== artist)
        : [...current.pinnedArtists, artist]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile, setShowLoginModal]);

  const handlePinPlaylist = useCallback((dTag: string) => {
    if (!userProfile?.pubkey) {
      setShowLoginModal(true);
      return;
    }
    const current = nostrClient.getMusicalProfile || { 
      pubkey: userProfile.pubkey, 
      pinnedTracks: [], 
      pinnedAlbums: [], 
      pinnedArtists: [],
      pinnedPlaylists: []
    };
    const isPinned = current.pinnedPlaylists.includes(dTag);
    
    const newProfile = {
      ...current,
      pinnedPlaylists: isPinned 
        ? current.pinnedPlaylists.filter(id => id !== dTag)
        : [...current.pinnedPlaylists, dTag]
    };
    nostrClient.publishMusicalProfile(newProfile);
  }, [userProfile, setShowLoginModal]);

  const handleCloneTrack = useCallback(async (track: Track) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const taskId = `import-track-${track.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing "${track.title}"`,
      progress: 10,
      status: 'working'
    }]);

    try {
      const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
      await saveTrack(clonedTrack, userProfile.pubkey);
      setTracks(prev => {
        return upsertTrack(clonedTrack, prev, userProfile.pubkey);
      });
      completeTask(taskId, `Imported "${track.title}"`);
    } catch (err) {
      console.error("Failed to clone track", err);
      failTask(taskId, `Failed to import "${track.title}"`);
    }
  }, [userProfile, setTracks, setShowLoginModal, setActiveTasks, completeTask, failTask]);

  const handleCloneAlbum = useCallback(async (albumTracks: Track[], albumName: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }

    // Only clone tracks that we don't already own (check by pubkey)
    const tracksToClone = albumTracks.filter(t => t.pubkey !== userProfile.pubkey);
    
    if (tracksToClone.length === 0) {
      return;
    }

    const taskId = `import-album-${albumName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing Album: ${albumName}`,
      progress: 0,
      status: 'working'
    }]);

    let successCount = 0;
    let failCount = 0;
    const clonedBatch: Track[] = [];

    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          await saveTrack(clonedTrack, userProfile.pubkey);
          clonedBatch.push(clonedTrack);
          
          successCount++;
          const progress = ((i + 1) / tracksToClone.length) * 100;
          updateTask(taskId, { progress });

          // Small delay between clones to avoid overwhelming the extension/relays
          await nostrClient.sleep(1500);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }

      // Single batched state update — one re-render instead of N
      if (clonedBatch.length > 0) {
        setTracks(prev => mergeTrackBatches(clonedBatch, prev, userProfile.pubkey));
      }

      if (failCount === 0) {
        completeTask(taskId, `Imported Album "${albumName}" (${successCount} tracks)`);
      } else {
        completeTask(taskId, `Partial Import: ${successCount} tracks of "${albumName}" added.`);
      }
    } catch (err) {
      console.error("Failed to clone album", err);
      failTask(taskId, `Failed to import album "${albumName}"`);
    }
  }, [userProfile, setTracks, setShowLoginModal, setActiveTasks, updateTask, completeTask, failTask]);

  const handleCloneArtist = useCallback(async (artistTracks: Track[], artistName: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }

    // Only clone tracks that we don't already own (check by pubkey)
    const tracksToClone = artistTracks.filter(t => t.pubkey !== userProfile.pubkey);
    
    if (tracksToClone.length === 0) {
      return;
    }

    const taskId = `import-artist-${artistName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing Artist: ${artistName}`,
      progress: 0,
      status: 'working'
    }]);

    let successCount = 0;
    let failCount = 0;
    const clonedBatch: Track[] = [];

    try {
      for (let i = 0; i < tracksToClone.length; i++) {
        const track = tracksToClone[i];
        try {
          const clonedTrack = await nostrClient.cloneTrackToLibrary(track, userProfile);
          await saveTrack(clonedTrack, userProfile.pubkey);
          clonedBatch.push(clonedTrack);
          
          successCount++;
          const progress = ((i + 1) / tracksToClone.length) * 100;
          updateTask(taskId, { progress });

          await nostrClient.sleep(1500);
        } catch (err) {
          console.error(`Failed to clone track "${track.title}":`, err);
          failCount++;
        }
      }

      // Single batched state update — one re-render instead of N
      if (clonedBatch.length > 0) {
        setTracks(prev => mergeTrackBatches(clonedBatch, prev, userProfile.pubkey));
      }

      if (failCount === 0) {
        completeTask(taskId, `Imported all tracks by "${artistName}" (${successCount})`);
      } else {
        completeTask(taskId, `Partial Import: ${successCount} tracks by "${artistName}" added.`);
      }
    } catch (err) {
      console.error("Failed to clone artist", err);
      failTask(taskId, `Failed to import artist "${artistName}"`);
    }
  }, [userProfile, setTracks, setShowLoginModal, setActiveTasks, updateTask, completeTask, failTask]);

  const handleClonePlaylist = useCallback(async (playlist: Playlist) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const taskId = `import-playlist-${playlist.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'import',
      label: `Importing Playlist: ${playlist.title}`,
      progress: 10,
      status: 'working'
    }]);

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

  const handleRemoveFromLibrary = useCallback(async (track: Track) => {
    if (!userProfile) return;
    try {
      const deletedTrack = await nostrClient.softDeleteTrack(track);
      setTracks(prev => {
        return upsertTrack(deletedTrack, prev, userProfile.pubkey);
      });
      saveTrack(deletedTrack, userProfile.pubkey).catch(err => console.error('Failed to cache deleted track tombstone:', err));
    } catch (err) {
      console.error('Failed to remove track from library:', err);
      alert('Failed to remove track from library.');
    }
  }, [userProfile, setTracks]);

  const handleBroadcastTrack = useCallback(async (track: Track) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const taskId = `broadcast-track-${track.id}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'broadcast',
      label: `Broadcasting: ${track.title}`,
      progress: 20,
      status: 'working'
    }]);

    try {
      const report = await nostrClient.broadcastExistingTrack(track, userProfile);
      if (report) {
        const successCount = report.results.filter(r => r.status === 'ok').length;
        // Update local state to include the new report
        setTracks(prev => prev.map(t => t.id === track.id ? { ...t, lastPublishReport: report } : t));
        completeTask(taskId, `Broadcast complete! (${successCount} relays)`);
      } else {
        failTask(taskId, `Relays rejected broadcast for "${track.title}"`);
      }
    } catch (err) {
      console.error('Failed to broadcast track:', err);
      failTask(taskId, `Failed to broadcast track to network.`);
    }
  }, [userProfile, setTracks, setShowLoginModal, setActiveTasks, completeTask, failTask]);

  const handleBroadcastAlbum = useCallback(async (albumName: string, albumArtist: string) => {
    if (!userProfile) {
      setShowLoginModal(true);
      return;
    }
    const albumTracks = tracks.filter(t => !t.deleted && t.album === albumName && t.artist === albumArtist && t.pubkey === userProfile.pubkey);
    if (albumTracks.length === 0) return;

    const taskId = `broadcast-album-${albumName}-${Date.now()}`;
    setActiveTasks(prev => [...prev, {
      id: taskId,
      type: 'broadcast',
      label: `Broadcasting Album: ${albumName}`,
      progress: 0,
      status: 'working'
    }]);

    let successCount = 0;
    try {
      for (let i = 0; i < albumTracks.length; i++) {
        const track = albumTracks[i];
        try {
          const report = await nostrClient.broadcastExistingTrack(track, userProfile);
          if (report && report.results.some(r => r.status === 'ok')) {
            successCount++;
          }
          
          const progress = ((i + 1) / albumTracks.length) * 100;
          updateTask(taskId, { progress });

          // Small delay to prevent extension rate limiting
          await nostrClient.sleep(1500);
        } catch (e) {
          console.warn(`Failed to broadcast track ${track.title}`, e);
        }
      }
      completeTask(taskId, `Broadcast finished. Propagated ${successCount} of ${albumTracks.length} tracks.`);
    } catch (err) {
      console.error("Failed to broadcast album", err);
      failTask(taskId, `Failed to broadcast album "${albumName}"`);
    }
  }, [userProfile, tracks, setShowLoginModal, setActiveTasks, updateTask, completeTask, failTask]);

  return {
    handleToggleFollow,
    handleLikeTrack,
    handleZapArtist,
    handlePostReview,
    handlePinTrack,
    handlePinAlbum,
    handlePinArtist,
    handlePinPlaylist,
    handleCloneTrack,
    handleCloneAlbum,
    handleCloneArtist,
    handleClonePlaylist,
    handleRemoveFromLibrary,
    handleBroadcastTrack,
    handleBroadcastAlbum
  };
}
