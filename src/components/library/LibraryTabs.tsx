import { Star, Users, Disc, Layers, Music } from 'lucide-react';

export type LibraryTab = 'profile' | 'artists' | 'albums' | 'playlists' | 'tracks';

interface LibraryTabsProps {
  activeTab: LibraryTab;
  setActiveTab: (tab: LibraryTab) => void;
  setSelectedAlbum: (album: string | null) => void;
  setSelectedArtist: (artist: string | null) => void;
  setSelectedYear: (year: string | null) => void;
  setPreviousTab: (tab: LibraryTab | null) => void;
  selectedAlbum: string | null;
  selectedArtist: string | null;
}

export default function LibraryTabs({
  activeTab,
  setActiveTab,
  setSelectedAlbum,
  setSelectedArtist,
  setSelectedYear,
  setPreviousTab,
  selectedAlbum,
  selectedArtist,
}: LibraryTabsProps) {
  const tabs = [
    { id: 'profile' as LibraryTab, label: 'Profile', icon: Star },
    { id: 'artists' as LibraryTab, label: 'Artists', icon: Users },
    { id: 'albums' as LibraryTab, label: 'Albums', icon: Disc },
    { id: 'playlists' as LibraryTab, label: 'Playlists', icon: Layers },
    { id: 'tracks' as LibraryTab, label: 'Tracks', icon: Music },
  ];

  return (
    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => {
            setActiveTab(tab.id);
            setSelectedAlbum(null);
            setSelectedArtist(null);
            setSelectedYear(null);
            setPreviousTab(null);
          }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all shrink-0 border-none cursor-pointer ${
            activeTab === tab.id && !selectedAlbum && !selectedArtist
              ? 'bg-white/10 text-white shadow-lg border border-white/10'
              : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
          }`}
        >
          <tab.icon className={`w-4 h-4 ${activeTab === tab.id && !selectedAlbum && !selectedArtist ? 'text-orange-500' : ''}`} />
          {tab.label}
        </button>
      ))}
    </div>
  );
}
