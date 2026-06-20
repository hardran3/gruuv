import { Tag } from 'lucide-react';

interface LibraryHeaderProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  isOtherUser: boolean;
  onLibraryModeChange?: (mode: 'personal' | 'community') => void;
  libraryMode: 'personal' | 'community';
}

export default function LibraryHeader({
  searchQuery,
  setSearchQuery,
  isOtherUser,
  onLibraryModeChange,
  libraryMode,
}: LibraryHeaderProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="relative flex-1 max-w-xl group">
        <Tag className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500 group-focus-within:text-orange-500 transition-colors" />
        <input
          type="text"
          placeholder="Search your library..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-[#16161E] border border-white/5 rounded-2xl py-3 pl-12 pr-4 text-white focus:ring-2 focus:ring-orange-500/50 outline-none transition-all shadow-xl font-medium"
        />
      </div>

      {!isOtherUser && onLibraryModeChange && (
        <div className="flex p-1 bg-[#16161E] rounded-xl border border-white/5 shadow-lg shrink-0">
          <button
            onClick={() => onLibraryModeChange('personal')}
            className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer border-none ${
              libraryMode === 'personal' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
            }`}
          >
            Personal
          </button>
          <button
            onClick={() => onLibraryModeChange('community')}
            className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer border-none ${
              libraryMode === 'community' ? 'bg-orange-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'
            }`}
          >
            Community
          </button>
        </div>
      )}
    </div>
  );
}
