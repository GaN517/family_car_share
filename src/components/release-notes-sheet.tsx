'use client';

import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import Sheet from '@/components/ui/sheet';
import { Button } from '@/components/ui/primitives';
import { APP_VERSION, RELEASE_NOTES } from '@/lib/release-notes';

const SEEN_KEY = 'fcs:seenVersion';

/** 更新後の初回表示で一度だけ新着リリースノートを開くためのフック */
export function useReleaseNotesAutoOpen(enabled: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    try {
      const seen = window.localStorage.getItem(SEEN_KEY);
      if (seen !== APP_VERSION) {
        // 初めて使う人には出さず、既存ユーザーのアップデート時だけ表示
        if (seen || window.localStorage.getItem('fcs:everOpened')) setOpen(true);
        window.localStorage.setItem(SEEN_KEY, APP_VERSION);
      }
      window.localStorage.setItem('fcs:everOpened', '1');
    } catch {
      // ストレージが使えない環境では自動表示しない
    }
  }, [enabled]);
  return [open, setOpen];
}

/** リリースノート（新しい順） */
export default function ReleaseNotesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      testId="release-notes"
      icon={<Sparkles className="h-5 w-5 text-amber-500" />}
      title={`リリースノート`}
      footer={
        <Button className="w-full" onClick={onClose}>
          閉じる
        </Button>
      }
    >
      <div className="space-y-5">
        {RELEASE_NOTES.map((note, i) => (
          <section key={note.version} className={i === 0 ? 'rounded-[22px] bg-white/75 p-4' : 'px-1'}>
            <div className="flex items-baseline gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums ${i === 0 ? 'bg-accent text-white' : 'bg-slate-900/6 text-slate-600'}`}>
                v{note.version}
              </span>
              <span className="text-[12px] text-slate-400 tabular-nums">{note.date.replace(/-/g, '.')}</span>
              {i === 0 && <span className="text-[12px] font-semibold text-amber-600">最新</span>}
            </div>
            <h4 className="mt-1.5 text-[16px] font-bold text-ink">{note.title}</h4>
            <ul className="mt-2 space-y-1.5">
              {note.items.map((item) => (
                <li key={item} className="flex gap-2 text-[14px] leading-relaxed text-slate-700">
                  <span className="mt-[9px] h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent/60" />
                  {item}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
