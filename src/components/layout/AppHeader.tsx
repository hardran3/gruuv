import { RefreshCw, Sparkle, Key } from 'lucide-react';
import { NostrProfile, ConnectionSettings, ActivityTask } from '../../types';

interface AppHeaderProps {
  stats: {
    label: string;
    numTracks: number;
    durationStr: string;
    uniqueArtists: number;
    numAlbums: number;
    sizeStr: string;
  };
  isScanning: boolean;
  activeTasks: ActivityTask[];
  connectionSettings: ConnectionSettings;
  handleLightScan: () => void;
  userProfile: NostrProfile | null;
  setShowOnboarding: (show: boolean) => void;
  setShowLoginModal: (show: boolean) => void;
}

export default function AppHeader({
  stats,
  isScanning,
  activeTasks,
  connectionSettings,
  handleLightScan,
  userProfile,
  setShowOnboarding,
  setShowLoginModal,
}: AppHeaderProps) {
  return (
    <header className="h-16 border-b border-white/5 px-4 sm:px-8 bg-[#16161E] flex items-center justify-between shrink-0">
      <div className="flex items-center gap-2 sm:gap-3 text-[10px] sm:text-xs text-zinc-400 font-mono select-none">
        <span className="text-[9px] sm:text-[10px] font-black text-orange-500 tracking-wider uppercase bg-orange-500/10 px-2 py-0.5 rounded border border-orange-500/15 shrink-0">
          {stats.label}
        </span>
        <div className="hidden sm:flex items-center gap-1.5 font-bold truncate">
          <span>{stats.numTracks} {stats.numTracks === 1 ? 'track' : 'tracks'}</span>
          <span className="text-zinc-700">•</span>
          <span>{stats.durationStr}</span>
          <span className="text-zinc-700">•</span>
          <span>{stats.uniqueArtists} {stats.uniqueArtists === 1 ? 'artist' : 'artists'}</span>
          <span className="text-zinc-700">•</span>
          <span className="text-zinc-300 font-black">{stats.sizeStr}</span>
        </div>
        <div className="flex sm:hidden items-center gap-1 font-bold text-[9px] truncate">
          <span>{stats.numTracks}t</span>
          <span className="text-zinc-700">•</span>
          <span>{stats.durationStr}</span>
          <span className="text-zinc-700">•</span>
          <span className="text-zinc-300 font-black shrink-0">{stats.sizeStr}</span>
        </div>

        <button
          onClick={handleLightScan}
          disabled={isScanning}
          className={`ml-1 p-1.5 rounded-lg text-zinc-500 hover:text-orange-500 hover:bg-orange-500/10 transition-all cursor-pointer border-none ${isScanning ? 'animate-spin text-orange-500' : ''}`}
          title="Light Scan: Refresh music from default relays"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>

        <div className="lg:hidden flex items-center gap-1.5 ml-1">
          <div className="flex items-center gap-1 px-1.5 py-0.5 bg-white/5 border border-white/5 rounded text-[8px] font-bold text-zinc-400 tracking-tighter" title="Connected Relays count">
            <span className={`h-1 w-1 rounded-full ${connectionSettings.relays.filter((r: any) => r.status === 'connected').length > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
            <span>{connectionSettings.relays.filter((r: any) => r.status === 'connected').length}/{connectionSettings.relays.length}R</span>
          </div>
          {activeTasks.length > 0 && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 bg-orange-500/10 border border-orange-500/10 text-orange-400 rounded text-[8px] font-bold max-w-[80px] truncate" title={activeTasks[0].label}>
              <span className="h-1 w-1 rounded-full bg-orange-500 animate-ping" />
              <span className="truncate">{Math.round(activeTasks[0].progress)}%</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {userProfile && userProfile.isGuest && (
          <button
            onClick={() => setShowOnboarding(true)}
            className="hidden md:flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-orange-500 to-rose-600 hover:from-orange-600 hover:to-rose-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"
          >
            <Sparkle className="w-3.5 h-3.5 fill-current" />
            Complete Profile
          </button>
        )}

        {userProfile ? (
          <button
            onClick={() => setShowLoginModal(true)}
            className="flex items-center gap-2.5 pl-1 pr-4 py-1 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-orange-500/40 rounded-full transition-all cursor-pointer group"
            title="Account Settings"
          >
            <img
              src={userProfile.picture || 'https://api.dicebear.com/7.x/bottts/svg?seed=identity'}
              alt={userProfile.name}
              className="w-7 h-7 rounded-full bg-[#20202A] border border-white/15 group-hover:border-orange-500/60 transition-all shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="text-left hidden sm:block">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-bold text-white leading-none">{userProfile.name}</p>
                {userProfile.isGuest && (
                  <span className="text-[8px] font-black text-orange-400 bg-orange-400/10 px-1.5 py-0.5 rounded border border-orange-400/20 uppercase tracking-tighter">Guest</span>
                )}
              </div>
              <p className="text-[10px] text-zinc-500 mt-0.5 font-mono">{userProfile.pubkey.slice(0, 8)}...</p>
            </div>
          </button>
        ) : (
          <button
            onClick={() => setShowLoginModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-orange-500/20 cursor-pointer border-none"
          >
            <Key className="w-3.5 h-3.5" />
            LOG IN
          </button>
        )}
      </div>
    </header>
  );
}
