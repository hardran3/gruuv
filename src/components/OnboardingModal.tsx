/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { X, User, Camera, Upload, Link, Loader, Check } from 'lucide-react';
import { NostrProfile } from '../types';
import { nostrClient } from '../utils/nostr';

interface OnboardingModalProps {
  userProfile: NostrProfile;
  onComplete: (updatedProfile: NostrProfile) => void;
  onClose: () => void;
}

export default function OnboardingModal({
  userProfile,
  onComplete,
  onClose
}: OnboardingModalProps) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState(userProfile.name || '');
  const [about, setAbout] = useState(userProfile.about || '');
  const [picture, setPicture] = useState(userProfile.picture || '');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      // Compute SHA256 for Blossom
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const sha256Hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

      const report = await nostrClient.uploadToBlossom(file, sha256Hex);
      setPicture(report.url);
    } catch (err) {
      console.error('Failed to upload avatar:', err);
      alert('Failed to upload image to Blossom.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUrlUpload = async () => {
    if (!picture || !picture.startsWith('http')) {
      alert('Please enter a valid image URL.');
      return;
    }

    if (picture.includes('gruuv.app') || picture.includes('blossom')) {
      // Already on a Blossom server or similar, maybe skip
      setStep(3);
      return;
    }

    setIsUploading(true);
    try {
      const blossomUrl = await nostrClient.fetchAndUploadToBlossom(picture);
      setPicture(blossomUrl);
      setStep(3);
    } catch (err) {
      console.error('Failed to migrate image to Blossom:', err);
      alert('Failed to save image to Blossom. We will use the direct link instead.');
      setStep(3);
    } finally {
      setIsUploading(false);
    }
  };

  const handleFinish = async () => {
    const updated: NostrProfile = {
      ...userProfile,
      name,
      about,
      picture: picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${name || 'G-Identity'}`,
      isGuest: false
    };

    setIsUploading(true);
    try {
      await nostrClient.updateProfile(updated);

      // Publish initial relays and Blossom server configurations to Nostr
      const relays = nostrClient.getSettings().relays.map(r => r.url);
      const servers = nostrClient.getSettings().blossomServers;

      try {
        await nostrClient.publishRelayList(relays);
      } catch (rErr) {
        console.error('Failed to publish initial relay list on onboarding:', rErr);
      }

      try {
        await nostrClient.publishBlossomList(servers);
      } catch (bErr) {
        console.error('Failed to publish initial Blossom server list on onboarding:', bErr);
      }

      onComplete(updated);
    } catch (err) {
      console.error('Failed to update network profile:', err);
      onComplete(updated); // Still update locally
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div className="relative w-full max-w-md bg-[#16161E] rounded-3xl border border-white/10 shadow-2xl overflow-hidden">
        <button 
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-zinc-500 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="p-8 space-y-8">
          {/* Header */}
          <div className="text-center space-y-2">
            <div className="w-16 h-16 bg-orange-500/10 rounded-2xl flex items-center justify-center text-orange-500 mx-auto mb-4">
              <User className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-display font-black text-white">Welcome to Gruuv</h2>
            <p className="text-sm text-zinc-500 font-medium">Let's set up your user profile on the network.</p>
          </div>

          {/* Steps */}
          <div className="flex items-center justify-center gap-2">
            {[1, 2, 3].map(s => (
              <div 
                key={s} 
                className={`h-1.5 rounded-full transition-all ${
                  s === step ? 'w-8 bg-orange-500' : 
                  s < step ? 'w-4 bg-orange-500/40' : 
                  'w-4 bg-white/5'
                }`} 
              />
            ))}
          </div>

          {/* Step 1: Name & Bio */}
          {step === 1 && (
            <div className="space-y-6 animate-slide-up">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest ml-1">Display Name</label>
                <input
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="How should people call you?"
                  className="w-full bg-[#20202A] text-sm text-zinc-100 p-4 rounded-2xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none transition-all font-bold"
                />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest ml-1">Bio</label>
                <textarea
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  placeholder="Tell us about your style..."
                  rows={3}
                  className="w-full bg-[#20202A] text-sm text-zinc-100 p-4 rounded-2xl border-none focus:ring-2 focus:ring-orange-500/50 outline-none transition-all font-semibold resize-none"
                />
              </div>
              <button
                onClick={() => setStep(2)}
                disabled={!name.trim()}
                className="w-full py-4 bg-orange-500 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg shadow-orange-500/20 hover:bg-orange-600 transition-all disabled:opacity-50 border-none cursor-pointer"
              >
                Continue
              </button>
            </div>
          )}

          {/* Step 2: Avatar */}
          {step === 2 && (
            <div className="space-y-6 animate-slide-up">
              <div className="flex flex-col items-center gap-6">
                <div className="relative group">
                  <div className="w-32 h-32 rounded-3xl bg-[#20202A] border-2 border-dashed border-white/10 overflow-hidden flex items-center justify-center transition-all group-hover:border-orange-500/50">
                    {picture ? (
                      <img src={picture} alt="Avatar Preview" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-10 h-10 text-zinc-700" />
                    )}
                  </div>
                  {isUploading && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center rounded-3xl">
                      <Loader className="w-8 h-8 text-orange-500 animate-spin" />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 w-full">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-col items-center gap-2 p-4 bg-white/5 hover:bg-white/10 rounded-2xl transition-all border-none cursor-pointer"
                  >
                    <Upload className="w-5 h-5 text-orange-400" />
                    <span className="text-[10px] font-black uppercase text-zinc-400">Upload File</span>
                  </button>
                  <button
                    onClick={() => {
                      const url = prompt('Enter Image URL:');
                      if (url) setPicture(url);
                    }}
                    className="flex flex-col items-center gap-2 p-4 bg-white/5 hover:bg-white/10 rounded-2xl transition-all border-none cursor-pointer"
                  >
                    <Link className="w-5 h-5 text-zinc-400" />
                    <span className="text-[10px] font-black uppercase text-zinc-400">Image URL</span>
                  </button>
                </div>
                <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="image/*" className="hidden" />
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setStep(1)}
                  className="flex-1 py-4 bg-white/5 text-zinc-400 font-black text-xs uppercase tracking-widest rounded-2xl hover:bg-white/10 transition-all border-none cursor-pointer"
                >
                  Back
                </button>
                <button
                  onClick={handleUrlUpload}
                  disabled={isUploading}
                  className="flex-[2] py-4 bg-orange-500 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg shadow-orange-500/20 hover:bg-orange-600 transition-all border-none cursor-pointer flex items-center justify-center gap-2"
                >
                  {isUploading && <Loader className="w-4 h-4 animate-spin" />}
                  {picture ? 'Save to Blossom' : 'Skip Photo'}
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Confirmation */}
          {step === 3 && (
            <div className="space-y-6 text-center animate-slide-up">
              <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center text-emerald-500 mx-auto">
                <Check className="w-10 h-10" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-white">All Set!</h3>
                <p className="text-sm text-zinc-500">Your profile is ready to be published to the Nostr network.</p>
              </div>
              
              <div className="p-4 bg-white/5 rounded-2xl flex items-center gap-4 text-left border border-white/5">
                <img 
                  src={picture || `https://api.dicebear.com/7.x/bottts/svg?seed=${name}`} 
                  className="w-12 h-12 rounded-xl object-cover" 
                  alt={name} 
                />
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{name}</p>
                  <p className="text-[10px] text-zinc-500 font-mono truncate">{userProfile.pubkey.slice(0, 16)}...</p>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setStep(2)}
                  className="flex-1 py-4 bg-white/5 text-zinc-400 font-black text-xs uppercase tracking-widest rounded-2xl hover:bg-white/10 transition-all border-none cursor-pointer"
                >
                  Edit
                </button>
                <button
                  onClick={handleFinish}
                  disabled={isUploading}
                  className="flex-[2] py-4 bg-gradient-to-r from-orange-500 to-rose-600 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg shadow-orange-500/20 hover:scale-[1.02] transition-all border-none cursor-pointer flex items-center justify-center gap-2"
                >
                  {isUploading && <Loader className="w-4 h-4 animate-spin" />}
                  Finalize & Publish
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
