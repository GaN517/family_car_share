'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarRange, MapPin, Repeat } from 'lucide-react';
import { formatJstDate, relativeDayLabel, toJstHm, toJstYmd } from '@/lib/datetime';
import type { ReservationView, Vehicle } from '@/lib/types';
import { Avatar, vehicleColor } from '@/components/ui/primitives';

interface UpcomingListProps {
  reservations: ReservationView[];
  vehicles: Vehicle[];
  currentUserId: string | null;
  now: number;
  onSelect: (res: ReservationView) => void;
}

type Filter = 'all' | 'mine' | string;

const PAGE = 30;

/** 先の予約まで日付ごとにまとめて一覧表示（全車両・自分のみ・車両別で絞り込み） */
export default function UpcomingList({ reservations, vehicles, currentUserId, now, onSelect }: UpcomingListProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);

  const upcoming = useMemo(
    () =>
      reservations
        .filter((r) => new Date(r.end_time).getTime() > now)
        .filter((r) => (filter === 'all' ? true : filter === 'mine' ? r.user_id === currentUserId : r.vehicle_id === filter)),
    [reservations, now, filter, currentUserId]
  );

  const groups = useMemo(() => {
    const map = new Map<string, ReservationView[]>();
    upcoming.slice(0, limit).forEach((r) => {
      const ymd = toJstYmd(new Date(Math.max(new Date(r.start_time).getTime(), now)));
      map.set(ymd, [...(map.get(ymd) || []), r]);
    });
    return [...map.entries()];
  }, [upcoming, limit, now]);

  const vehicleOf = (id: string) => vehicles.find((v) => v.id === id);
  const chips: { key: Filter; label: string }[] = [
    { key: 'all', label: 'すべて' },
    { key: 'mine', label: '自分' },
    ...(vehicles.length > 1 ? vehicles.map((v) => ({ key: v.id, label: v.name })) : []),
  ];

  return (
    <div className="space-y-3" data-testid="upcoming-list">
      <div className="-mx-4 flex gap-1.5 overflow-x-auto scrollbar-none px-4">
        {chips.map((c) => (
          <button
            key={c.key}
            onClick={() => {
              setFilter(c.key);
              setLimit(PAGE);
            }}
            className={`flex-shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
              filter === c.key ? 'bg-ink text-white' : 'bg-white/70 text-slate-600 border border-slate-900/5'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="glass flex flex-col items-center gap-2 rounded-[24px] px-6 py-10 text-center">
          <CalendarRange className="h-8 w-8 text-slate-300" />
          <p className="text-[14px] font-medium text-slate-500">今後の予約はありません</p>
        </div>
      ) : (
        groups.map(([ymd, list]) => (
          <section key={ymd} className="space-y-1.5">
            <h3 className="sticky top-0 z-10 -mx-1 px-1 py-1 text-[13px] font-semibold text-slate-500 backdrop-blur-sm">
              {relativeDayLabel(ymd, now)}
              {relativeDayLabel(ymd, now) !== formatJstDate(ymd) && <span className="ml-1.5 font-normal text-slate-400">{formatJstDate(ymd)}</span>}
            </h3>
            <ul className="glass divide-y divide-slate-900/5 overflow-hidden rounded-[22px]">
              {list.map((r) => {
                const v = vehicleOf(r.vehicle_id);
                const c = vehicleColor(v?.color);
                const multiDay = toJstYmd(r.start_time) !== toJstYmd(r.end_time);
                const mine = r.user_id === currentUserId;
                return (
                  <motion.li key={r.id} whileTap={{ scale: 0.985 }}>
                    <button onClick={() => onSelect(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left" data-testid="upcoming-item">
                      <span className={`h-9 w-1 flex-shrink-0 rounded-full ${c.dot}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold tabular-nums text-ink">
                          {toJstHm(r.start_time)}〜{multiDay ? `${relativeDayLabel(r.end_time, now)} ` : ''}
                          {toJstHm(r.end_time)}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-slate-500">
                          <span className={`font-medium ${c.text}`}>{v?.name || '車両'}</span>
                          {r.destination && (
                            <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
                              <MapPin className="h-3 w-3 flex-shrink-0" />
                              {r.destination}
                            </span>
                          )}
                          {r.series_id && <Repeat className="h-3 w-3 flex-shrink-0" />}
                        </p>
                      </div>
                      <span className="flex flex-shrink-0 items-center gap-1.5 text-[13px] font-medium text-slate-600">
                        <Avatar name={r.profiles?.name || '?'} seed={r.user_id} size={26} />
                        {mine ? '自分' : r.profiles?.name}
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {upcoming.length > limit && (
        <button
          onClick={() => setLimit((n) => n + PAGE)}
          className="w-full rounded-2xl bg-white/70 py-3 text-[14px] font-semibold text-accent border border-slate-900/5"
        >
          さらに表示（残り {upcoming.length - limit}件）
        </button>
      )}
    </div>
  );
}
