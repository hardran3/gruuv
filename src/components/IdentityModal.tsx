/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  X, Key, UserPlus, ShieldCheck, Loader, Copy, Eye, EyeOff, 
  RefreshCcw, Camera, Sparkle, LogOut, CheckCircle, AlertTriangle 
} from 'lucide-react';
import { NostrProfile, ConnectionSettings } from '../types';
import * as nip19 from 'nostr-tools/nip19';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { bytesToHex, hexToBytes, nostrClient } from '../utils/nostr';

interface IdentityModalProps {
  userProfile: NostrProfile | null;
  setUserProfile: (profile: NostrProfile | null) => void;
  connectionSettings: ConnectionSettings;
  onSaveConnectionSettings: (settings: ConnectionSettings) => void;
  onShowOnboarding?: () => void;
  onClose: () => void;
}

export default function IdentityModal({
  userProfile,
  setUserProfile,
  connectionSettings,
  onSaveConnectionSettings,
  onShowOnboarding,
  onClose
}: IdentityModalProps) {
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreKey, setRestoreKey] = useState('');

  // Profile details states
  const [profileName, setProfileName] = useState(userProfile?.name || '');
  const [profileAbout, setProfileAbout] = useState(userProfile?.about || '');
  const [profilePicture, setProfilePicture] = useState(userProfile?.picture || '');
  const [profileLud16, setProfileLud16] = useState(userProfile?.lud16 || '');
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setProfileName(userProfile?.name || '');
    setProfileAbout(userProfile?.about || '');
    setProfilePicture(userProfile?.picture || '');
    setProfileLud16(userProfile?.lud16 || '');
  }, [userProfile]);

  const handleExtensionLogin = async () => {
    setIsConnecting(true);
    setError(null);

    const ext = await new Promise<any>((resolve) => {
      if ((window as any).nostr) return resolve((window as any).nostr);
      let attempts = 0;
      const interval = setInterval(() => {
        attempts++;
        if ((window as any).nostr) {
          clearInterval(interval);
          resolve((window as any).nostr);
        } else if (attempts >= 20) {
          clearInterval(interval);
          resolve(null);
        }
      }, 100);
    });

    if (!ext) {
      setError('Identity extension not found. Please install Alby or another NIP-07 provider.');
      setIsConnecting(false);
      return;
    }

    try {
      const pubkey = await ext.getPublicKey();
      let metadata: any = {};
      try {
        if (ext.getMetadata) {
          metadata = await ext.getMetadata();
        }
      } catch (e) {
        console.warn('Failed to fetch metadata from extension:', e);
      }

      let outboxRelays: string[] | undefined;
      try {
        if (typeof ext.getRelays === 'function') {
          const extRelays = await ext.getRelays();
          if (extRelays) {
            const writes = Object.keys(extRelays).filter(url => extRelays[url].write);
            if (writes.length > 0) outboxRelays = writes;
          }
        }
      } catch (e) {
        console.warn('Failed to fetch relays from extension:', e);
      }

      const profile: NostrProfile = {
        pubkey,
        npub: nip19.npubEncode(pubkey),
        name: metadata?.name || metadata?.display_name || '',
        picture: metadata?.picture || '',
        about: metadata?.about,
        lud16: metadata?.lud16 || metadata?.nip05,
        outboxRelays,
        isGuest: false
      };

      nostrClient.setActiveProfile(profile);
      setUserProfile(profile);
      onSaveConnectionSettings({
        ...connectionSettings,
        useExtensionIfAvailable: true
      });
    } catch (err: any) {
      setError(err?.message || 'Extension connection failed.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleCreateNewUser = () => {
    setIsConnecting(true);
    try {
      const profile = nostrClient.generateNewProfile();
      setUserProfile(profile);
    } catch (err: any) {
      setError('Failed to generate new profile.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleRestoreAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreKey.trim()) return;

    setIsConnecting(true);
    setError(null);

    try {
      let privkeyHex = '';
      const input = restoreKey.trim();

      if (input.startsWith('nsec1')) {
        const decoded = nip19.decode(input) as any;
        if (decoded.type === 'nsec') {
          privkeyHex = bytesToHex(decoded.data);
        } else {
          throw new Error('Invalid nsec key format.');
        }
      } else if (input.match(/^[0-9a-fA-F]{64}$/)) {
        privkeyHex = input;
      } else {
        throw new Error('Please enter a valid nsec or 64-character hex private key.');
      }

      const privkeyBytes = hexToBytes(privkeyHex);
      const pubkey = getPublicKey(privkeyBytes);
      
      const profile: NostrProfile = {
        pubkey,
        privkey: privkeyHex,
        npub: nip19.npubEncode(pubkey),
        name: '',
        picture: '',
        isGuest: false
      };

      nostrClient.setActiveProfile(profile);
      setUserProfile(profile);
      
      // Mark onboarding as complete for restored accounts
      localStorage.setItem(`gruuv_onboarding_done_${pubkey}`, 'true');
      
      // Attempt to fetch metadata for this account
      nostrClient.fetchUserMetadata([pubkey]);

      // Close modal and let background discovery handle the UI updates
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to restore account. Check your key format.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleLogout = () => {
    if (confirm('Are you sure you want to log out? Your local session keys will be cleared.')) {
      nostrClient.logout();
      setUserProfile(null);
      onClose();
    }
  };

  const handleAvatarFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUpdatingProfile(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const sha256Hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

      const report = await nostrClient.uploadToBlossom(file, sha256Hex);
      setProfilePicture(report.url);
    } catch (err) {
      console.error('Failed to upload avatar:', err);
      alert('Failed to upload image to Blossom.');
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;

    setIsUpdatingProfile(true);
    try {
      let finalPicture = profilePicture;
      
      if (profilePicture && profilePicture.startsWith('http') && 
          !profilePicture.includes('gruuv.app') && !profilePicture.includes('blossom') &&
          profilePicture !== userProfile.picture) {
        try {
          finalPicture = await nostrClient.fetchAndUploadToBlossom(profilePicture);
          setProfilePicture(finalPicture);
        } catch (_) {
          console.warn('Migration to Blossom failed, using direct link instead.');
        }
      }

      const updated = {
        ...userProfile,
        name: profileName,
        about: profileAbout,
        picture: finalPicture || `https://api.dicebear.com/7.x/bottts/svg?seed=${profileName || 'G-Identity'}`,
        lud16: profileLud16
      };

      const report = await nostrClient.updateProfile(updated);
      nostrClient.setActiveProfile(updated);
      setUserProfile(updated);

      if (report && report.results.some(r => r.status === 'ok')) {
        alert('Profile updated and published to the network!');
      } else {
        alert('Profile updated locally, but failed to reach some relays.');
      }
    } catch (err) {
      console.error('Failed to update profile:', err);
      alert('An error occurred during profile update.');
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-lg bg-[#16161E] border border-white/10 rounded-3xl shadow-2xl overflow-hidden relative max-h-[90vh] flex flex-col font-sans">
        
        {/* Header */}
        <div className="p-6 border-b border-white/5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-orange-500/10 flex items-center justify-center text-orange-500">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-black text-base text-white">
                {userProfile ? 'Your Identity' : 'Join the Groove'}
              </h2>
              <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">
                {userProfile ? 'Decentralized profile details' : 'Choose how to connect'}
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content body with scrolling */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs font-bold text-center animate-shake">
              {error}
            </div>
          )}

          {!userProfile ? (
            /* UNAUTHENTICATED FLOW */
            <div className="space-y-4 py-4">
              {!isRestoring ? (
                <>
                  <button
                    disabled={isConnecting}
                    onClick={handleExtensionLogin}
                    className="w-full group p-4 bg-[#20202A] hover:bg-[#2A2A38] border border-white/5 hover:border-orange-500/30 rounded-2xl transition-all text-left flex items-center gap-4 cursor-pointer disabled:opacity-50"
                  >
                    <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-400 group-hover:scale-110 transition-transform">
                      {isConnecting ? <Loader className="w-6 h-6 animate-spin" /> : <Key className="w-6 h-6" />}
                    </div>
                    <div>
                      <h3 className="font-bold text-white text-sm">Browser Extension</h3>
                      <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">Compatible Extension (Alby, etc.)</p>
                    </div>
                  </button>

                  <button
                    disabled={isConnecting}
                    onClick={handleCreateNewUser}
                    className="w-full group p-4 bg-[#20202A] hover:bg-[#2A2A38] border border-white/5 hover:border-orange-500/30 rounded-2xl transition-all text-left flex items-center gap-4 cursor-pointer disabled:opacity-50"
                  >
                    <div className="w-12 h-12 rounded-xl bg-rose-500/10 flex items-center justify-center text-rose-400 group-hover:scale-110 transition-transform">
                      <UserPlus className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-bold text-white text-sm">Create New Identity</h3>
                      <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">Local keypair generation</p>
                    </div>
                  </button>

                  <button
                    disabled={isConnecting}
                    onClick={() => setIsRestoring(true)}
                    className="w-full group p-4 bg-[#20202A] hover:bg-[#2A2A38] border border-white/5 hover:border-emerald-500/30 rounded-2xl transition-all text-left flex items-center gap-4 cursor-pointer disabled:opacity-50"
                  >
                    <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 group-hover:scale-110 transition-transform">
                      <RefreshCcw className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-bold text-white text-sm">Restore Account</h3>
                      <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">Import via Private Key (nsec)</p>
                    </div>
                  </button>
                </>
              ) : (
                <form onSubmit={handleRestoreAccount} className="space-y-6 animate-slide-up">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest ml-1">Private Key (nsec or hex)</label>
                    <div className="relative">
                      <input
                        type={showSecretKey ? "text" : "password"}
                        autoFocus
                        value={restoreKey}
                        onChange={(e) => setRestoreKey(e.target.value)}
                        placeholder="nsec1..."
                        className="w-full bg-[#20202A] text-sm text-zinc-100 p-4 rounded-2xl border-none focus:ring-2 focus:ring-emerald-500/50 outline-none transition-all font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecretKey(!showSecretKey)}
                        className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 text-zinc-500 hover:text-zinc-300 transition-colors border-none bg-transparent cursor-pointer"
                      >
                        {showSecretKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-[9px] text-zinc-600 font-medium px-1">
                      Your key is stored only in your browser's local storage and is never sent to our servers.
                    </p>
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setIsRestoring(false)}
                      className="flex-1 py-4 bg-white/5 text-zinc-400 font-black text-xs uppercase tracking-widest rounded-2xl hover:bg-white/10 transition-all border-none cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={isConnecting || !restoreKey.trim()}
                      className="flex-[2] py-4 bg-emerald-600 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg shadow-emerald-600/20 hover:bg-emerald-700 transition-all disabled:opacity-50 border-none cursor-pointer flex items-center justify-center gap-2"
                    >
                      {isConnecting ? <Loader className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                      Restore Account
                    </button>
                  </div>
                </form>
              )}

              {!isRestoring && (
                <button
                  onClick={onClose}
                  className="w-full py-3 text-zinc-500 hover:text-zinc-300 text-[10px] font-bold uppercase tracking-[0.2em] transition-colors cursor-pointer border-none bg-transparent"
                >
                  Browse for now
                </button>
              )}
            </div>
          ) : (
            /* AUTHENTICATED PROFILE & KEYS EDITOR */
            <div className="space-y-6">
              {/* Top Summary / Status */}
              <div className="flex items-center justify-between p-4 bg-black/20 rounded-2xl border border-white/5">
                <div className="flex items-center gap-3">
                  <img
                    src={userProfile.picture || 'https://api.dicebear.com/7.x/bottts/svg?seed=identity'}
                    alt={userProfile.name}
                    className="w-10 h-10 rounded-full bg-[#20202A] border border-white/10 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div>
                    <p className="text-sm font-bold text-white leading-none">{userProfile.name}</p>
                    <p className="text-[10px] text-zinc-500 mt-1.5 font-mono">{userProfile.pubkey.slice(0, 14)}...</p>
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/20 text-rose-400 text-[9px] font-bold uppercase tracking-wider rounded-xl transition-all cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Log Out
                </button>
              </div>

              {/* Guest Warning */}
              {userProfile.isGuest && (
                <div className="p-4 bg-orange-500/10 border border-orange-500/20 rounded-2xl space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-orange-500/20 rounded-lg text-orange-400 shrink-0">
                      <Sparkle className="w-4 h-4 animate-pulse" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-white">Temporary Guest Identity</p>
                      <p className="text-[10px] text-zinc-400 font-medium leading-relaxed mt-0.5">
                        You're using a local guest key. Your library and playlists are saved, but your profile isn't visible to others on the network yet.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
                      onShowOnboarding?.();
                    }}
                    className="w-full py-2.5 bg-orange-500 hover:bg-orange-600 text-white font-black text-[10px] uppercase tracking-widest rounded-xl transition-all shadow-lg border-none cursor-pointer"
                  >
                    Finalize & Publish to Network
                  </button>
                </div>
              )}

              {/* Keys Display Box */}
              <div className="bg-black/30 rounded-2xl p-4 space-y-3 border border-white/5">
                <div className="space-y-1">
                  <p className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">Public Key (NPUB / Hex)</p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-zinc-300 font-mono truncate">{userProfile.npub || userProfile.pubkey}</p>
                    <button 
                      onClick={() => navigator.clipboard.writeText(userProfile.npub || userProfile.pubkey)}
                      className="p-1 hover:bg-white/5 rounded transition-colors text-zinc-500 hover:text-orange-400 cursor-pointer border-none bg-transparent shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {userProfile.privkey && (
                  <div className="space-y-1 pt-2 border-t border-white/5">
                    <div className="flex items-center justify-between">
                      <p className="text-[9px] font-bold text-rose-500/70 uppercase tracking-widest">
                        Secret Key (nsec)
                      </p>
                      <button 
                        onClick={() => setShowSecretKey(!showSecretKey)}
                        className="text-[9px] font-bold text-zinc-550 hover:text-white uppercase border-none bg-transparent cursor-pointer"
                      >
                        {showSecretKey ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-zinc-300 font-mono truncate">
                        {showSecretKey ? (userProfile.privkey.startsWith('nsec') ? userProfile.privkey : nip19.nsecEncode(hexToBytes(userProfile.privkey))) : '••••••••••••••••••••••••••••••••'}
                      </p>
                      <button 
                        onClick={() => {
                          const nsec = userProfile.privkey!.startsWith('nsec') ? userProfile.privkey! : nip19.nsecEncode(hexToBytes(userProfile.privkey!));
                          navigator.clipboard.writeText(nsec);
                        }}
                        className="p-1 hover:bg-white/5 rounded transition-colors text-zinc-500 hover:text-orange-400 cursor-pointer border-none bg-transparent shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Profile Fields Form */}
              <form onSubmit={handleUpdateProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest ml-1">Display Name</label>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      placeholder="Name"
                      className="w-full bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-1 focus:ring-orange-500/50 outline-none transition-all shadow-inner font-bold"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest ml-1">Lightning Address</label>
                    <input
                      type="text"
                      value={profileLud16}
                      onChange={(e) => setProfileLud16(e.target.value)}
                      placeholder="name@getalby.com"
                      className="w-full bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-1 focus:ring-orange-500/50 outline-none transition-all shadow-inner font-mono font-bold"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest ml-1">Avatar Image URL</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={profilePicture}
                      onChange={(e) => setProfilePicture(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-1 focus:ring-orange-500/50 outline-none transition-all shadow-inner font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUpdatingProfile}
                      className="px-4 bg-[#20202A] hover:bg-white/5 text-orange-400 rounded-xl transition-all cursor-pointer border-none flex items-center justify-center disabled:opacity-50"
                      title="Upload from device"
                    >
                      <Camera className="w-4.5 h-4.5" />
                    </button>
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      onChange={handleAvatarFileUpload} 
                      accept="image/*" 
                      className="hidden" 
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-zinc-500 uppercase tracking-widest ml-1">About / Bio</label>
                  <textarea
                    value={profileAbout}
                    onChange={(e) => setProfileAbout(e.target.value)}
                    placeholder="Tell the world about your style..."
                    rows={3}
                    className="w-full bg-[#20202A] text-xs text-zinc-100 p-3 rounded-xl border-none focus:ring-1 focus:ring-orange-500/50 outline-none transition-all shadow-inner font-semibold resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isUpdatingProfile}
                  className="w-full py-3 bg-gradient-to-r from-orange-500 to-rose-600 text-white font-black text-xs uppercase tracking-widest rounded-xl hover:scale-[1.01] active:scale-[0.99] transition-all border-none cursor-pointer flex items-center justify-center gap-2"
                >
                  {isUpdatingProfile && <RefreshCcw className="w-3.5 h-3.5 animate-spin" />}
                  {isUpdatingProfile ? 'Publishing Updates...' : 'Save Profile Changes'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
