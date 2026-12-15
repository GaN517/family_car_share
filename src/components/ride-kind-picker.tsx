'use client';

import { Home, Navigation } from 'lucide-react';
import { RIDE_KIND_LABEL, type RideKind } from '@/lib/rides';

const OPTIONS: { kind: RideKind; desc: string; Icon: typeof Home }[] = [
  { kind: 'dropoff', desc: '送っていってほしい', Icon: Navigation },
  { kind: 'pickup', desc: '迎えに来てほしい', Icon: Home },
];

/** 送り / 迎えの選択（アプリと LINE の入力画面で共通） */
export default function RideKindPicker({ value, onChange }: { value: RideKind | null; onChange: (kind: RideKind) => void }) {
  return (
    <div role="radiogroup" aria-label="送り・迎え" className="grid grid-cols-2 gap-2">
      {OPTIONS.map(({ kind, desc, Icon }) => {
        const on = value === kind;
        return (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(kind)}
            data-testid={`ride-kind-${kind}`}
            className={`flex flex-col items-center gap-0.5 rounded-2xl border px-3 py-3 ${
              on ? 'border-teal-500 bg-teal-500 text-white' : 'border-slate-900/8 bg-white/75 text-slate-600'
            }`}
          >
            <span className="flex items-center gap-1.5 text-[16px] font-bold">
              <Icon className="h-4.5 w-4.5" />
              {RIDE_KIND_LABEL[kind]}
            </span>
            <span className={`text-[12px] font-medium ${on ? 'text-white/90' : 'text-slate-500'}`}>{desc}</span>
          </button>
        );
      })}
    </div>
  );
}
