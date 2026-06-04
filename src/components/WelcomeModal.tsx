/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  X, Music, Users, ShieldCheck, Play, 
  ChevronRight, ChevronLeft, Zap, Sparkles,
  CloudUpload, UserPlus, Fingerprint
} from 'lucide-react';

interface WelcomeModalProps {
  onClose: () => void;
}

export default function WelcomeModal({ onClose }: WelcomeModalProps) {
  const [currentSlide, setCurrentSlide] = useState(0);

  const slides = [
    {
      title: "Decentralized Music",
      icon: <Music className="w-10 h-10 text-orange-500" />,
      description: "Gruuv is a decentralized music sharing platform powered by Nostr. Unlike traditional apps, there are no central servers. You own your data, your playlists, and your connections.",
      highlights: [
        { icon: <Sparkles className="w-4 h-4" />, text: "No Central Servers" },
        { icon: <Zap className="w-4 h-4" />, text: "Censorship resistant" }
      ]
    },
    {
      title: "Build Your Library",
      icon: <Users className="w-10 h-10 text-rose-500" />,
      description: "Start your collection by uploading your tracks or following other users on the network. You can explore and import entire libraries to build a massive collection of high-quality music.",
      highlights: [
        { icon: <CloudUpload className="w-4 h-4" />, text: "Upload & Share" },
        { icon: <UserPlus className="w-4 h-4" />, text: "Follow & Sync" }
      ]
    },
    {
      title: "Your Secure Identity",
      icon: <ShieldCheck className="w-10 h-10 text-emerald-500" />,
      description: "Your identity is yours alone. Save your private key (nsec) in a safe place. This key is your master passport—it unlocks Gruuv and hundreds of other compatible Nostr apps.",
      highlights: [
        { icon: <Fingerprint className="w-4 h-4" />, text: "One key, every app" },
        { icon: <ShieldCheck className="w-4 h-4" />, text: "Keep it secret, keep it safe" }
      ]
    },
    {
      title: "Master the Player",
      icon: <Play className="w-10 h-10 text-sky-500" />,
      description: "Gruuv uses a queue-style player. Single-click any track to add it to your play queue. Double-click a track to play it immediately and start a new session.",
      highlights: [
        { icon: <Play className="w-4 h-4" />, text: "Double-click to Play" },
        { icon: <Music className="w-4 h-4" />, text: "Single-click to Queue" }
      ]
    }
  ];

  const handleNext = () => {
    if (currentSlide < slides.length - 1) {
      setCurrentSlide(currentSlide + 1);
    } else {
      onClose();
    }
  };

  const handleBack = () => {
    if (currentSlide > 0) {
      setCurrentSlide(currentSlide - 1);
    }
  };

  const slide = slides[currentSlide];

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl animate-fade-in font-sans text-left">
      <div className="relative w-full max-w-xl bg-[#16161E] rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden flex flex-col md:flex-row min-h-[400px]">
        
        {/* Visual Side (Hidden on mobile or simplified) */}
        <div className="hidden md:flex w-2/5 bg-gradient-to-br from-[#1C1C26] to-[#12121A] border-r border-white/5 items-center justify-center relative overflow-hidden">
          <div className="absolute inset-0 opacity-20">
             <div className="absolute top-10 left-10 w-32 h-32 bg-orange-500/20 rounded-full blur-3xl animate-pulse" />
             <div className="absolute bottom-10 right-10 w-32 h-32 bg-rose-500/20 rounded-full blur-3xl animate-pulse delay-700" />
          </div>
          <div className="relative z-10 p-12 bg-white/5 rounded-3xl border border-white/10 shadow-inner backdrop-blur-sm animate-float">
            {slide.icon}
          </div>
        </div>

        {/* Content Side */}
        <div className="flex-1 p-8 md:p-12 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="flex md:hidden mb-4 w-12 h-12 bg-white/5 rounded-xl items-center justify-center">
                {slide.icon}
              </div>
              <p className="text-[10px] font-black text-orange-500 uppercase tracking-[0.3em]">
                Slide {currentSlide + 1} of {slides.length}
              </p>
              <h2 className="text-3xl font-display font-black text-white tracking-tight leading-tight">
                {slide.title}
              </h2>
            </div>

            <p className="text-sm md:text-base text-zinc-400 font-medium leading-relaxed">
              {slide.description}
            </p>

            <div className="grid grid-cols-1 gap-3 pt-2">
              {slide.highlights.map((h, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3 bg-white/5 rounded-2xl border border-white/5">
                  <div className="text-orange-400">{h.icon}</div>
                  <span className="text-[11px] md:text-xs font-bold text-zinc-300 uppercase tracking-wider">{h.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 flex items-center justify-between gap-4">
            <div className="flex gap-1.5">
              {slides.map((_, i) => (
                <div 
                  key={i} 
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === currentSlide ? 'w-8 bg-orange-500' : 'w-1.5 bg-white/10'
                  }`} 
                />
              ))}
            </div>

            <div className="flex gap-3">
              {currentSlide > 0 && (
                <button
                  onClick={handleBack}
                  className="p-3 bg-white/5 hover:bg-white/10 text-zinc-400 rounded-2xl transition-all border-none cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
              )}
              <button
                onClick={handleNext}
                className="px-8 py-3 bg-orange-500 hover:bg-orange-600 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg shadow-orange-500/20 hover:scale-[1.02] transition-all border-none cursor-pointer flex items-center gap-2"
              >
                {currentSlide === slides.length - 1 ? 'Get Started' : 'Next'}
                {currentSlide !== slides.length - 1 && <ChevronRight className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
