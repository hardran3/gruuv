/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { NostrProfile, ConnectionSettings } from '../types';
import { nostrClient } from '../utils/nostr';

export function useIdentity() {
  const [userProfile, setUserProfile] = useState<NostrProfile | null>(null);
  const [connectionSettings, setConnectionSettings] = useState<ConnectionSettings>(nostrClient.getSettings());
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);

  const isIdentityInitializedRef = useRef(false);

  // Check for first-time welcome slideshow
  useEffect(() => {
    if (!localStorage.getItem('gruuv_welcome_seen')) {
      setShowWelcomeModal(true);
    }
  }, []);

  // One-time Identity Initialization
  useEffect(() => {
    if (isIdentityInitializedRef.current) return;
    isIdentityInitializedRef.current = true;

    let activeProfile = nostrClient.getSavedProfile();
    if (!activeProfile) {
      const init = async () => {
        let extFound = !!(window as any).nostr;
        if (!extFound) {
          let attempts = 0;
          await new Promise<void>(resolve => {
            const interval = setInterval(() => {
              attempts++;
              if ((window as any).nostr) { extFound = true; clearInterval(interval); resolve(); }
              else if (attempts >= 5) { clearInterval(interval); resolve(); }
            }, 100);
          });
        }

        if (extFound) setShowLoginModal(true);
        else {
          activeProfile = nostrClient.generateNewProfile(true);
          setUserProfile(activeProfile);
          nostrClient.setActiveProfile(activeProfile);
        }
      };
      init();
    } else {
      setUserProfile(activeProfile);
      nostrClient.setActiveProfile(activeProfile);
    }
  }, []);

  // Sync with nostrClient
  useEffect(() => {
    if (userProfile?.pubkey) {
      nostrClient.setActiveProfile(userProfile);
    }
  }, [userProfile]);

  // Onboarding Logic
  useEffect(() => {
    if (userProfile && userProfile.pubkey && userProfile.privkey && !userProfile.isGuest) {
      if (!localStorage.getItem(`gruuv_onboarding_done_${userProfile.pubkey}`)) {
        const isDefaultName = ['New Artist', 'Anon Gruuv\'r', 'New Groover'].includes(userProfile.name) || userProfile.name.startsWith('npub1');
        const isDefaultPicture = !userProfile.picture || userProfile.picture.includes('dicebear.com');
        if (isDefaultName || isDefaultPicture) setShowOnboarding(true);
      }
    }
  }, [userProfile]);

  // Synchronize settings updates from nostrClient in real-time
  useEffect(() => {
    nostrClient.registerSettingsCallback((newSettings) => {
      setConnectionSettings(newSettings);
    });
  }, []);

  const handleSaveConnectionSettings = useCallback((settings: ConnectionSettings) => {
    setConnectionSettings(settings);
    nostrClient.saveSettings(settings);
  }, []);

  return {
    userProfile,
    connectionSettings,
    showLoginModal,
    showOnboarding,
    showWelcomeModal,
    setUserProfile,
    setConnectionSettings,
    setShowLoginModal,
    setShowOnboarding,
    setShowWelcomeModal,
    handleSaveConnectionSettings
  };
}
