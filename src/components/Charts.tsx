import { useState } from 'react';
import type { CategoryStat, MonthlyStat } from '../types/library.ts';

export function MonthlyCirculationChart({ data }: { data: MonthlyStat[] }) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const maxVal = Math.max(4, ...data.flatMap((d) => [d.issued, d.returned]));

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-5 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-900" />
            Issued
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-violet-600" />
            Returned
          </span>
        </div>
        {hoveredIndex !== null && data[hoveredIndex] && (
          <div className="text-xs text-slate-700 font-mono tabular-nums">
            {data[hoveredIndex].label}: {data[hoveredIndex].issued} issued / {data[hoveredIndex].returned} returned
          </div>
        )}
      </div>

      <div className="grid grid-cols-6 gap-3 items-end h-52 pt-4 border-b border-slate-200 pb-2">
        {data.map((item, idx) => {
          const issuedPct = Math.round((item.issued / maxVal) * 100);
          const returnedPct = Math.round((item.returned / maxVal) * 100);
          const isHovered = hoveredIndex === idx;
          return (
            <div
              key={item.month}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className={`flex flex-col items-center h-full justify-end rounded-lg px-1 transition-colors ${
                isHovered ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-end gap-1.5 w-full justify-center h-40">
                <div className="w-4 sm:w-5 flex flex-col justify-end h-full">
                  <div
                    style={{ height: `${Math.max(item.issued > 0 ? 8 : 2, issuedPct)}%` }}
                    className="w-full rounded-t bg-slate-900 transition-all duration-200"
                    title={`${item.label} Issued: ${item.issued}`}
                  />
                </div>
                <div className="w-4 sm:w-5 flex flex-col justify-end h-full">
                  <div
                    style={{ height: `${Math.max(item.returned > 0 ? 8 : 2, returnedPct)}%` }}
                    className="w-full rounded-t bg-violet-600 transition-all duration-200"
                    title={`${item.label} Returned: ${item.returned}`}
                  />
                </div>
              </div>
              <div className="mt-2 text-center">
                <span className="block text-xs font-medium text-slate-700">{item.label}</span>
                <span className="block text-[11px] font-mono tabular-nums text-slate-400">
                  {item.issued}/{item.returned}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CategoryCapacityChart({ data }: { data: CategoryStat[] }) {
  const maxCopies = Math.max(1, ...data.map((d) => d.totalCopies));

  return (
    <div className="space-y-3.5">
      {data.map((cat) => {
        const totalWidth = Math.round((cat.totalCopies / maxCopies) * 100);
        const availWidth = cat.totalCopies > 0 ? Math.round((cat.availableCopies / cat.totalCopies) * 100) : 0;

        return (
          <div key={cat.name} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800 truncate pr-2">{cat.name}</span>
              <span className="font-mono tabular-nums text-slate-500 shrink-0">
                {cat.availableCopies}/{cat.totalCopies} avail · {cat.bookCount} titles
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                style={{ width: `${totalWidth}%` }}
                className="h-full bg-slate-300 rounded-full overflow-hidden"
              >
                <div
                  style={{ width: `${availWidth}%` }}
                  className="h-full bg-gradient-to-r from-blue-900 to-violet-700 rounded-full"
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
