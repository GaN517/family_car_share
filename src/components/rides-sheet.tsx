'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HandHelping, MapPin, Clock, Car, Plus, Undo2, X, Pencil, MessageCircle } from 'lucide-react';
import Sheet from '@/components/ui/sheet';
import { Avatar, Button, FieldLabel, Notice, vehicleColor } from '@/components/ui/primitives';
import RideKindPicker from '@/components/ride-kind-picker';
import { rideKindLabel, ridePlaceLabels, RIDE_KIND_LABEL, RIDE_PLACE_MAX, type RideKind } from '@/lib/rides';
import { apiFetch } from '@/lib/api-client';
import { jstToDate, nextHourSlot, relativeDayLabel, toJstHm } from '@/lib/datetime';
import type { RideView, Vehicle } from '@/lib/types';

interface RidesSheetProps {
  open: boolean;
  onClose: () => void;
  rides: RideView[];
  vehicles: Vehicle[];
  currentUserId: string | null;
  /** 現在時刻（ミリ秒・親から渡して描画を純粋に保つ） */
  now: number;
  onChanged: () => void;
}


/** 送迎依頼（家族のグループ LINE とアプリ共通の募集・アサイン） */
export default function RidesSheet({ open, onClose, rides, vehicles, currentUserId, now, onChanged }: RidesSheetProps) {
  const [mode, setMode] = useState<'list' | 'create'>('list');
  const [assigning, setAssigning] = useState<RideView | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // 閉じるときに一覧表示へ戻す（次に開いたときは常に一覧から）
  const close = () => {
    onClose();
    setMode('list');
    setAssigning(null);
    setError('');
  };

  const openCount = rides.filter((r) => r.status === 'open').length;

  const act = async (ride: RideView, action: 'unassign' | 'cancel') => {
    const ask = action === 'cancel' ? 'この送迎依頼を取り消しますか？' : '担当を辞退しますか？家族に再募集をお知らせします。';
    if (!confirm(ask)) return;
    setBusyId(ride.id);
    setError('');
    const res = await apiFetch('/api/rides', { method: 'PATCH', body: { id: ride.id, action } });
    setBusyId(null);
    if (!res.success) setError(res.error || '操作に失敗しました。');
    onChanged();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      testId="rides-sheet"
      icon={<HandHelping className="h-5 w-5 text-teal-600" />}
      title={assigning ? '送迎を引き受ける' : mode === 'create' ? '送迎を依頼する' : '送迎依頼'}
    >
      <AnimatePresence mode="wait" initial={false}>
        {assigning ? (
          <motion.div key="assign" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
            <AssignForm
              ride={assigning}
              vehicles={vehicles}
              onCancel={() => setAssigning(null)}
              onDone={() => {
                setAssigning(null);
                onChanged();
              }}
            />
          </motion.div>
        ) : mode === 'create' ? (
          <motion.div key="create" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
            <CreateForm
              onCancel={() => setMode('list')}
              onDone={() => {
                setMode('list');
                onChanged();
              }}
            />
          </motion.div>
        ) : (
          <motion.div key="list" initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }} className="space-y-3">
            <p className="flex items-start gap-2 rounded-2xl bg-teal-500/8 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-teal-800">
              <MessageCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              家族のグループ LINE で「送迎 迎え 12/20 15:00 駅」と送っても依頼できます。
            </p>

            <Notice kind="error">{error}</Notice>

            <Button variant="primary" className="w-full" icon={<Plus className="h-4.5 w-4.5" />} onClick={() => setMode('create')} data-testid="ride-new">
              送迎を依頼する
            </Button>

            {rides.length === 0 ? (
              <div className="py-8 text-center text-[14px] font-medium text-slate-400">予定されている送迎依頼はありません</div>
            ) : (
              <>
                {openCount > 0 && (
                  <p className="px-1 pt-1 text-[13px] font-semibold text-slate-500">募集中 {openCount}件</p>
                )}
                <motion.ul layout className="space-y-2.5">
                  <AnimatePresence initial={false}>
                    {rides.map((r) => (
                      <motion.li key={r.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                        <RideCard
                          ride={r}
                          currentUserId={currentUserId}
                          now={now}
                          busy={busyId === r.id}
                          onAssign={() => setAssigning(r)}
                          onUnassign={() => act(r, 'unassign')}
                          onCancel={() => act(r, 'cancel')}
                          onChanged={onChanged}
                        />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </motion.ul>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}

function RideCard({
  ride,
  currentUserId,
  now,
  busy,
  onAssign,
  onUnassign,
  onCancel,
  onChanged,
}: {
  ride: RideView;
  currentUserId: string | null;
  now: number;
  busy: boolean;
  onAssign: () => void;
  onUnassign: () => void;
  onCancel: () => void;
  onChanged: () => void;
}) {
  const [editingPlace, setEditingPlace] = useState(false);
  const labels = ridePlaceLabels(ride.kind);
  const isOpen = ride.status === 'open';
  const mine = ride.assignee_uid === currentUserId;
  const past = new Date(ride.pickup_at).getTime() < now;

  return (
    <div className={`rounded-[22px] border bg-white/70 p-4 ${isOpen ? 'border-teal-300/60' : 'border-slate-900/5'} ${past ? 'opacity-60' : ''}`} data-testid="ride-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-slate-500">{relativeDayLabel(ride.pickup_at)}</p>
          <p className="flex items-center gap-2 text-[22px] font-bold leading-tight tabular-nums text-ink">
            {toJstHm(ride.pickup_at)}
            {ride.kind && (
              <span
                className={`rounded-lg px-2 py-0.5 text-[14px] font-bold ${ride.kind === 'pickup' ? 'bg-rose-500/12 text-rose-700' : 'bg-blue-500/12 text-blue-700'}`}
                data-testid="ride-kind"
              >
                {RIDE_KIND_LABEL[ride.kind]}
              </span>
            )}
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${
            isOpen ? 'bg-teal-500/12 text-teal-700' : 'bg-emerald-500/12 text-emerald-700'
          }`}
        >
          {isOpen ? '募集中' : mine ? 'あなたが担当' : '担当決定'}
        </span>
      </div>

      <div className="mt-2.5 space-y-1.5 text-[14px] text-slate-700">
        <p className="flex items-center gap-2">
          <Avatar name={ride.requester_name} size={22} />
          <span className="font-semibold">{ride.requester_name}さん</span>
          <span className="text-slate-400">の依頼</span>
          {ride.source === 'line' && <span className="rounded-md bg-[#06C755]/12 px-1.5 py-0.5 text-[12px] font-semibold text-[#06a347]">LINE</span>}
        </p>
        {(ride.pickup_place || ride.destination) && (
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-500" />
            <div className="min-w-0 break-words" data-testid="ride-places">
              {ride.pickup_place && (
                <p>
                  <span className="text-slate-500">{labels.from}：</span>
                  {ride.pickup_place}
                </p>
              )}
              {ride.destination && (
                <p>
                  <span className="text-slate-500">{labels.to}：</span>
                  {ride.destination}
                </p>
              )}
            </div>
          </div>
        )}
        {ride.note && <p className="rounded-xl bg-slate-900/4 px-3 py-2 text-[13px] text-slate-600">「{ride.note}」</p>}
        {!isOpen && (
          <p className="flex items-center gap-2">
            <Avatar name={ride.assignee_name} size={22} />
            <span className="font-semibold">{ride.assignee_name}さん</span>
            <span className="text-slate-400">が担当</span>
            {ride.vehicle_name && (
              <span className="inline-flex items-center gap-1 text-[13px] text-slate-500">
                <Car className="h-3.5 w-3.5" />
                {ride.vehicle_name}
                <span className="tabular-nums">
                  {toJstHm(new Date(new Date(ride.pickup_at).getTime() - 30 * 60 * 1000))}〜
                  {toJstHm(new Date(new Date(ride.pickup_at).getTime() + 30 * 60 * 1000))}
                </span>
              </span>
            )}
          </p>
        )}
      </div>

      {!past && mine && ride.kind === 'pickup' && editingPlace && (
        <PlaceForm
          ride={ride}
          onCancel={() => setEditingPlace(false)}
          onDone={() => {
            setEditingPlace(false);
            onChanged();
          }}
        />
      )}

      {!past && !editingPlace && (
        <div className="mt-3 flex flex-wrap gap-2">
          {isOpen && (
            <Button size="sm" variant="primary" className="flex-1" onClick={onAssign} disabled={busy} data-testid="ride-assign">
              引き受ける
            </Button>
          )}
          {mine && ride.kind === 'pickup' && (
            <Button size="sm" variant="primary" className="flex-1" onClick={() => setEditingPlace(true)} disabled={busy} icon={<Pencil className="h-4 w-4" />} data-testid="ride-change-place">
              迎え場所を変更
            </Button>
          )}
          {mine && (
            <Button size="sm" variant="secondary" className="flex-1" onClick={onUnassign} loading={busy} icon={<Undo2 className="h-4 w-4" />}>
              担当を辞退
            </Button>
          )}
          {ride.can_cancel && (
            <Button size="sm" variant="ghost" data-testid="ride-cancel" onClick={onCancel} disabled={busy} icon={<X className="h-4 w-4" />}>
              依頼を取り消す
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** 迎え場所の変更（「迎え」の担当者のみ） */
function PlaceForm({ ride, onCancel, onDone }: { ride: RideView; onCancel: () => void; onDone: () => void }) {
  const [place, setPlace] = useState(ride.pickup_place);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    const res = await apiFetch('/api/rides', { method: 'PATCH', body: { id: ride.id, action: 'change_place', pickup_place: place } });
    setBusy(false);
    if (res.success) onDone();
    else setError(res.error || '迎え場所の変更に失敗しました。');
  };

  return (
    <div className="mt-3 space-y-2 rounded-2xl bg-slate-900/4 p-3">
      <FieldLabel htmlFor={`ride-place-${ride.id}`}>新しい迎え場所</FieldLabel>
      <input
        id={`ride-place-${ride.id}`}
        value={place}
        onChange={(e) => setPlace(e.target.value)}
        maxLength={RIDE_PLACE_MAX}
        placeholder="例：駅の北口"
        className="glass-input h-12 px-3"
        data-testid="ride-place-input"
      />
      <p className="text-[13px] text-slate-500">変更すると{ride.requester_name}さんと家族にお知らせします。</p>
      <Notice kind="error">{error}</Notice>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={busy} className="flex-1">
          やめる
        </Button>
        <Button size="sm" variant="primary" onClick={submit} loading={busy} disabled={!place.trim() || place.trim() === ride.pickup_place} className="flex-1" data-testid="ride-place-submit">
          変更する
        </Button>
      </div>
    </div>
  );
}

function CreateForm({ onCancel, onDone }: { onCancel: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<RideKind | null>(null);
  const labels = ridePlaceLabels(kind);
  const slot = nextHourSlot();
  const [date, setDate] = useState(slot.ymd);
  const [time, setTime] = useState(slot.hm);
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!kind) return;
    setBusy(true);
    setError('');
    const res = await apiFetch('/api/rides', {
      method: 'POST',
      body: { kind, pickup_at: jstToDate(date, time).toISOString(), pickup_place: pickup, destination, note },
    });
    setBusy(false);
    if (res.success) onDone();
    else setError(res.error || '送迎依頼の作成に失敗しました。');
  };

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel>送り・迎え</FieldLabel>
        <RideKindPicker value={kind} onChange={setKind} />
      </div>
      <div className="grid grid-cols-[1.4fr_1fr] gap-2">
        <div>
          <FieldLabel>日付</FieldLabel>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="glass-input px-3" />
        </div>
        <div>
          <FieldLabel>時刻</FieldLabel>
          <input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} className="glass-input px-3" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <FieldLabel htmlFor="ride-from">{labels.from}（任意）</FieldLabel>
          <input id="ride-from" value={pickup} onChange={(e) => setPickup(e.target.value)} maxLength={RIDE_PLACE_MAX} placeholder={kind === 'dropoff' ? '例：自宅' : '例：駅'} className="glass-input h-12 px-3" />
        </div>
        <div>
          <FieldLabel htmlFor="ride-to">{labels.to}（任意）</FieldLabel>
          <input id="ride-to" value={destination} onChange={(e) => setDestination(e.target.value)} maxLength={RIDE_PLACE_MAX} placeholder={kind === 'dropoff' ? '例：駅' : '例：自宅'} className="glass-input h-12 px-3" />
        </div>
      </div>
      <div>
        <FieldLabel>メモ（任意）</FieldLabel>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="例：部活の荷物が多いです" className="glass-input px-3 py-2.5" />
      </div>
      <Notice kind="error">{error}</Notice>
      <p className="text-[13px] text-slate-500">依頼すると家族のグループ LINE とアプリに通知され、引き受けた人が担当になります。</p>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onCancel} className="flex-1">
          戻る
        </Button>
        <Button variant="primary" onClick={submit} loading={busy} disabled={!kind} className="flex-[2]" data-testid="ride-submit">
          {kind ? `${RIDE_KIND_LABEL[kind]}を依頼する` : '送り・迎えを選択'}
        </Button>
      </div>
    </div>
  );
}

function AssignForm({ ride, vehicles, onCancel, onDone }: { ride: RideView; vehicles: Vehicle[]; onCancel: () => void; onDone: () => void }) {
  // '' = 空いている車を自動で選ぶ
  const [vehicleId, setVehicleId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // 送迎時刻の前後30分を担当者の名義で予約
  const range = useMemo(() => {
    const pickup = new Date(ride.pickup_at).getTime();
    return `${toJstHm(new Date(pickup - 30 * 60 * 1000))}〜${toJstHm(new Date(pickup + 30 * 60 * 1000))}`;
  }, [ride.pickup_at]);

  const submit = async () => {
    setBusy(true);
    setError('');
    const res = await apiFetch('/api/rides', {
      method: 'PATCH',
      body: { id: ride.id, action: 'assign', ...(vehicleId ? { vehicle_id: vehicleId } : {}) },
    });
    setBusy(false);
    if (res.success) {
      if (res.data?.reserve_note) alert(res.data.reserve_note);
      onDone();
    } else setError(res.error || '引き受けに失敗しました。');
  };

  const chip = (on: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[14px] font-semibold ${
      on ? 'border-accent bg-accent/10 text-accent' : 'border-slate-900/8 bg-white/60 text-slate-600'
    }`;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white/70 p-4">
        <p className="text-[13px] font-semibold text-slate-500">{relativeDayLabel(ride.pickup_at)}</p>
        <p className="flex items-center gap-2 text-[20px] font-bold text-ink tabular-nums">
          <Clock className="h-5 w-5 text-teal-600" />
          {toJstHm(ride.pickup_at)}
        </p>
        <p className="mt-1 text-[14px] text-slate-600">{ride.requester_name}さんの{rideKindLabel(ride.kind)}</p>
        {(ride.pickup_place || ride.destination) && (
          <p className="mt-1 text-[14px] text-slate-600">{[ride.pickup_place, ride.destination].filter(Boolean).join(' → ')}</p>
        )}
      </div>

      <div>
        <FieldLabel>使う車</FieldLabel>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setVehicleId('')} className={chip(vehicleId === '')}>
            空いている車を自動で
          </button>
          {vehicles.map((v) => {
            const c = vehicleColor(v.color);
            return (
              <button key={v.id} type="button" onClick={() => setVehicleId(v.id)} className={chip(vehicleId === v.id)}>
                <span className={`h-2 w-2 rounded-full ${c.dot}`} />
                {v.name}
              </button>
            );
          })}
        </div>
        <p className="mt-2 flex items-center gap-1.5 px-1 text-[13px] text-slate-500">
          <Car className="h-4 w-4" />
          引き受けると {range}（送迎の前後30分）をあなたの名義で予約します
        </p>
      </div>

      <Notice kind="error">{error}</Notice>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onCancel} className="flex-1">
          戻る
        </Button>
        <Button variant="primary" onClick={submit} loading={busy} className="flex-[2]" data-testid="ride-assign-submit">
          引き受ける
        </Button>
      </div>
    </div>
  );
}
