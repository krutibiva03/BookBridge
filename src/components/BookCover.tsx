import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface BookCoverProps {
  title: string;
  author: string;
  category?: string;
  coverUrl?: string;
  className?: string;
}

const COVER_THEMES = [
  { bg: 'from-slate-900 via-blue-950 to-indigo-950', accent: 'text-violet-300', rule: 'border-violet-400/30' },
  { bg: 'from-indigo-950 via-slate-900 to-violet-950', accent: 'text-sky-300', rule: 'border-sky-400/30' },
  { bg: 'from-blue-950 via-slate-900 to-slate-800', accent: 'text-indigo-200', rule: 'border-indigo-300/30' },
  { bg: 'from-violet-950 via-indigo-950 to-slate-900', accent: 'text-violet-200', rule: 'border-violet-300/30' },
];

function hashTitle(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function BookCover({ title, author, category, coverUrl, className = '' }: BookCoverProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const theme = COVER_THEMES[hashTitle(title) % COVER_THEMES.length];

  if (coverUrl && !imgFailed) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 aspect-[3/4] ${className}`}>
        <img
          src={coverUrl}
          alt={`Book cover for ${title}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden aspect-[3/4] bg-gradient-to-br ${theme.bg} text-white flex flex-col justify-between p-5 select-none ${className}`}
    >
      {/* Subtle hardcover spine groove */}
      <div className="pointer-events-none absolute inset-y-0 left-2.5 w-px bg-white/15" />
      <div className="pointer-events-none absolute inset-y-0 left-3 w-px bg-black/30" />

      <div className="pl-2 flex items-center justify-between gap-2">
        <span className={`text-[11px] font-medium tracking-wide ${theme.accent} truncate`}>
          {category || 'University Press'}
        </span>
        <BookOpen className="w-3.5 h-3.5 text-white/40 shrink-0" />
      </div>

      <div className={`pl-2 my-auto py-4 border-y ${theme.rule}`}>
        <h4 className="font-editorial text-base sm:text-lg font-semibold leading-snug text-white line-clamp-4 text-balance">
          {title}
        </h4>
      </div>

      <div className="pl-2">
        <p className="text-xs text-slate-300 truncate">{author}</p>
        <p className="text-[10px] text-white/45 mt-0.5 tracking-wider font-mono">BOOKBRIDGE EDITION</p>
      </div>
    </div>
  );
}
