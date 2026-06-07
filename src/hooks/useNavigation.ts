/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Playlist } from '../types';

export function useNavigation(playlists: Playlist[]) {
  const [activeTab, setActiveTab] = useState<string>('explore');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [viewingPubkey, setViewingPubkey] = useState<string | null>(null);
  const [navAlbum, setNavAlbum] = useState<string | null>(null);
  const [navArtist, setNavArtist] = useState<string | null>(null);
  const [navYear, setNavYear] = useState<string | null>(null);

  const isPopStateRef = useRef(false);

  // Initial URL Parsing
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab) {
      isPopStateRef.current = true;
      setActiveTab(tab);
      setViewingPubkey(params.get('pubkey'));
      setNavAlbum(params.get('album'));
      setNavArtist(params.get('artist'));
      setNavYear(params.get('year'));
    }
  }, []);

  // Sync state to URL
  useEffect(() => {
    if (isPopStateRef.current) { isPopStateRef.current = false; return; }
    const params = new URLSearchParams();
    params.set('tab', activeTab);
    if (viewingPubkey) params.set('pubkey', viewingPubkey);
    if (selectedPlaylist) params.set('playlist', selectedPlaylist.id);
    if (navAlbum) params.set('album', navAlbum);
    if (navArtist) params.set('artist', navArtist);
    if (navYear) params.set('year', navYear);
    const searchStr = params.toString();
    if (window.location.search !== `?${searchStr}`) {
      window.history.pushState({}, '', `?${searchStr}`);
    }
  }, [activeTab, viewingPubkey, selectedPlaylist, navAlbum, navArtist, navYear]);

  // Handle browser navigation (Back/Forward)
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      isPopStateRef.current = true;
      setActiveTab(params.get('tab') || 'explore');
      setViewingPubkey(params.get('pubkey'));
      setNavAlbum(params.get('album'));
      setNavArtist(params.get('artist'));
      setNavYear(params.get('year'));
      const plId = params.get('playlist');
      setSelectedPlaylist(plId ? playlists.find(p => p.id === plId) || null : null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [playlists]);

  // Ensure playlist is selected if direct loading
  useEffect(() => {
    if (playlists.length > 0 && activeTab === 'playlist-detail' && !selectedPlaylist) {
      const plId = new URLSearchParams(window.location.search).get('playlist');
      if (plId) {
        const pl = playlists.find(p => p.id === plId);
        if (pl) setSelectedPlaylist(pl);
      }
    }
  }, [playlists, activeTab, selectedPlaylist]);

  const handleSetActiveTab = useCallback((tab: string) => {
    setActiveTab(tab);
    setNavAlbum(null);
    setNavArtist(null);
    setNavYear(null);
    setViewingPubkey(null);
  }, []);

  return {
    activeTab,
    selectedPlaylist,
    viewingPubkey,
    navAlbum,
    navArtist,
    navYear,
    setActiveTab,
    setSelectedPlaylist,
    setViewingPubkey,
    setNavAlbum,
    setNavArtist,
    setNavYear,
    handleSetActiveTab
  };
}
