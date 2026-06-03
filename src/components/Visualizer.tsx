import React, { useEffect, useRef, useState } from 'react';
import { Track } from '../types';
import { X } from 'lucide-react';
import butterchurn from 'butterchurn';

interface VisualizerProps {
  analyzerNode: AnalyserNode | null;
  audioContext: AudioContext | null;
  currentTrack: Track | null;
  onClose: () => void;
  isPlaying: boolean;
}

export default function Visualizer({ analyzerNode, audioContext, currentTrack, onClose, isPlaying }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number | null>(null);
  const visualizerRef = useRef<any>(null);
  const [presets, setPresets] = useState<Record<string, any>>({});
  const [currentPresetKey, setCurrentPresetKey] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

  // Load presets dynamically to save initial bundle size
  useEffect(() => {
    let mounted = true;
    const loadPresets = async () => {
      try {
        const butterchurnPresets = await import('butterchurn-presets');
        if (!mounted) return;
        const loadedPresets = butterchurnPresets.default.getPresets();
        setPresets(loadedPresets);
        
        // Pick a random preset to start
        const presetKeys = Object.keys(loadedPresets);
        if (presetKeys.length > 0) {
          const randomPreset = presetKeys[Math.floor(Math.random() * presetKeys.length)];
          setCurrentPresetKey(randomPreset);
        }
        setIsLoading(false);
      } catch (err) {
        console.error('Failed to load butterchurn presets', err);
        if (mounted) setIsLoading(false);
      }
    };
    loadPresets();
    return () => { mounted = false; };
  }, []);

  // Initialize and run visualizer
  useEffect(() => {
    if (!canvasRef.current || !audioContext || !analyzerNode || isLoading) return;

    if (!visualizerRef.current) {
      visualizerRef.current = butterchurn.createVisualizer(audioContext, canvasRef.current, {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      visualizerRef.current.connectAudio(analyzerNode);
    }

    const visualizer = visualizerRef.current;

    if (currentPresetKey && presets[currentPresetKey]) {
      visualizer.loadPreset(presets[currentPresetKey], 2.0); // 2.0 seconds transition
    }

    const handleResize = () => {
      visualizer.setRendererSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    let animationFrameId: number | null = null;
    let isLooping = false;

    const renderLoop = () => {
      if (!isLooping) return;
      visualizer.render();
      animationFrameId = requestAnimationFrame(renderLoop);
    };

    const startLoop = () => {
      if (!isLooping && isPlaying && document.visibilityState === 'visible') {
        isLooping = true;
        renderLoop();
      }
    };

    const stopLoop = () => {
      isLooping = false;
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startLoop();
      } else {
        stopLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Initial check
    if (isPlaying && document.visibilityState === 'visible') {
      startLoop();
    }

    // Auto-cycle preset every 15 seconds
    const interval = setInterval(() => {
      if (isPlaying && document.visibilityState === 'visible') {
        const keys = Object.keys(presets);
        if (keys.length > 0) {
          const nextKey = keys[Math.floor(Math.random() * keys.length)];
          setCurrentPresetKey(nextKey);
        }
      }
    }, 15000);

    return () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopLoop();
      clearInterval(interval);
    };
  }, [audioContext, analyzerNode, currentPresetKey, presets, isLoading, isPlaying]);

  return (
    <div className="fixed inset-0 z-[100] bg-black overflow-hidden flex items-center justify-center animate-fade-in">
      <canvas
        ref={canvasRef}
        width={window.innerWidth}
        height={window.innerHeight}
        className="absolute inset-0 w-full h-full object-cover"
      />
      
      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-80" />
      
      <div className="absolute bottom-10 left-10 pointer-events-auto flex items-center gap-6 max-w-2xl bg-black/40 p-4 rounded-3xl backdrop-blur-md border border-white/10 hover:bg-black/60 transition-colors">
        {currentTrack?.image ? (
          <img 
            src={currentTrack.image} 
            alt={currentTrack.title} 
            className="w-24 h-24 rounded-2xl shadow-2xl object-cover animate-pulse-slow"
          />
        ) : (
          <div className="w-24 h-24 rounded-2xl shadow-2xl bg-[#20202A] flex items-center justify-center border border-white/5">
            <span className="text-zinc-600 text-xs">No Art</span>
          </div>
        )}
        
        <div className="flex flex-col text-left">
          <h2 className="text-2xl font-black text-white truncate drop-shadow-lg leading-tight">
            {currentTrack?.title || 'Unknown Title'}
          </h2>
          <p className="text-lg text-orange-400 font-bold truncate drop-shadow-md">
            {currentTrack?.artist || 'Unknown Artist'}
          </p>
          <p className="text-sm text-zinc-300 font-medium truncate drop-shadow-md mt-1 opacity-80">
            {currentTrack?.album || 'Unknown Album'}
          </p>
        </div>
      </div>

      <button
        onClick={onClose}
        className="absolute top-10 right-10 pointer-events-auto w-12 h-12 bg-black/40 hover:bg-rose-500/80 rounded-full flex items-center justify-center border border-white/10 backdrop-blur-md transition-colors text-white hover:scale-110 shadow-xl"
        title="Close Visualizer"
      >
        <X className="w-6 h-6" />
      </button>
      
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-white/50 text-sm font-mono tracking-widest uppercase animate-pulse">
            Loading Visualizer Core...
          </div>
        </div>
      )}
    </div>
  );
}
