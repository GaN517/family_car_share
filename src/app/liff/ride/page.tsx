'use client';

import React, { useEffect, useState } from 'react';
import Script from 'next/script';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, HandHelping, Loader2, MapPin, Flag, MessageSquareText } from 'lucide-react';
import { Button, FieldLabel, Notice } from '@/components/ui/primitives';
import RideKindPicker from '@/components/ride-kind-picker';
import { rideKindLabel, ridePlaceLabels, RIDE_PLACE_MAX, type RideKind } from '@/lib/rides';
import { addDaysYmd, formatJstDate, jstToDate, nextHourSlot, todayJst } from '@/lib/datetime';

/** LIFF SDK（https://static.line-scdn.net/liff/edge/2/sdk.js）のうち使う部分 */
interface Liff {
  init: (config: { liffId: string }) => Promise<void>;
  isLoggedIn: () => boolean;
  login: () => void;
  getIDToken: () => string | null;
  isInClient: () => boolean;
  closeWindow: () => void;
}
declare global {
  interface Window {
    liff?: Liff;
  }
}

const LIFF_ID = process.env.NEXT_PUBLIC_LIFF_ID || '';

type Phase = 'loading' | 'ready' | 'done' | 'error';

/** LINE の中で開く送迎依頼の入力画面（家族のグループ LINE のカード・リッチメニューから開く） */
export default function LiffRidePage() {
  const [phase, setPhase] = useState<Phase>(LIFF_ID ? 'loading' : 'error');
  const [sdkLoaded, setSdkLoaded] = useState(false);
  const [error, setError] = useState(LIFF_ID ? '' : 'LINE の入力画面が設定されていません（管理者向け: NEXT_PUBLIC_LIFF_ID を設定してください）。');
  const [info, setInfo] = useState<{ group_name: string; requester_name: string } | null>(null);
  const [groupToken, setGroupToken] = useState<string | null>(null);

  const [kind, setKind] = useState<RideKind | null>(null);
  const slot = nextHourSlot();
  const [date, setDate] = useState(slot.ymd);
  const [time, setTime] = useState(slot.hm);
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!sdkLoaded) return;
    const liff = window.liff;
    if (!LIFF_ID || !liff) return;
    (async () => {
      try {
        await liff.init({ liffId: LIFF_ID });
        if (!liff.isLoggedIn()) {
          liff.login();
          return;
        }
        const g = new URLSearchParams(window.location.search).get('g');
        setGroupToken(g);
        const res = await fetch('/api/liff/rides', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id_token: liff.getIDToken(), g }),
        }).then((r) => r.json());
        if (!res.success) throw new Error(res.error || '読み込みに失敗しました。');
        setInfo(res.data);
        setPhase('ready');
      } catch (e) {
        setError((e as Error).message || 'LINE との接続に失敗しました。');
        setPhase('error');
      }
    })();
  }, [sdkLoaded]);

  const submit = async () => {
    const liff = window.liff;
    if (!liff || !kind) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/liff/rides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_token: liff.getIDToken(),
          g: groupToken,
          kind,
          pickup_at: jstToDate(date, time).toISOString(),
          pickup_place: pickup,
          destination,
          note,
        }),
      }).then((r) => r.json());
      if (!res.success) throw new Error(res.error || '送迎依頼の作成に失敗しました。');
      setPhase('done');
      // LINE の中で開いていれば、少し待ってトーク画面へ戻る
      if (liff.isInClient()) setTimeout(() => liff.closeWindow(), 1600);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const today = todayJst();
  const quickDays = [
    { label: '今日', ymd: today },
    { label: '明日', ymd: addDaysYmd(today, 1) },
    { label: 'あさって', ymd: addDaysYmd(today, 2) },
  ];

  return (
    <main className="mx-auto min-h-dvh w-full max-w-md px-4 pt-[max(16px,env(safe-area-inset-top))] pb-10" data-testid="liff-ride">
      {LIFF_ID && (
        <Script
          src="https://static.line-scdn.net/liff/edge/2/sdk.js"
          strategy="afterInteractive"
          onLoad={() => setSdkLoaded(true)}
          onError={() => {
            setError('LINE との接続に失敗しました。通信状況を確認して開き直してください。');
            setPhase('error');
          }}
        />
      )}

      <header className="mb-4 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-500 text-white">
          <HandHelping className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-[20px] font-bold text-ink">送迎を依頼する</h1>
          {info && <p className="text-[13px] text-slate-500">{info.group_name} ・ {info.requester_name}さん</p>}
        </div>
      </header>

      <AnimatePresence mode="wait">
        {phase === 'loading' && (
          <motion.div key="loading" exit={{ opacity: 0 }} className="flex justify-center py-20 text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin" />
          </motion.div>
        )}

        {phase === 'error' && (
          <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <Notice kind="error">{error}</Notice>
          </motion.div>
        )}

        {phase === 'done' && (
          <motion.div key="done" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="glass rounded-[28px] p-8 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
            <p className="mt-3 text-[18px] font-bold text-ink">依頼を送りました</p>
            <p className="mt-1 text-[14px] text-slate-500">
              {formatJstDate(date)} {time} の{rideKindLabel(kind)}を家族のグループ LINE にお知らせしました。担当が決まったら通知が届きます。
            </p>
          </motion.div>
        )}

        {phase === 'ready' && (
          <motion.div key="form" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass space-y-4 rounded-[28px] p-5">
            <div>
              <FieldLabel>送り・迎え</FieldLabel>
              <RideKindPicker value={kind} onChange={setKind} />
            </div>

            <div>
              <FieldLabel>日にち</FieldLabel>
              <div className="mb-2 grid grid-cols-3 gap-1.5">
                {quickDays.map((d) => (
                  <button
                    key={d.ymd}
                    type="button"
                    onClick={() => setDate(d.ymd)}
                    className={`h-10 rounded-xl text-[14px] font-bold ${date === d.ymd ? 'bg-teal-500 text-white' : 'bg-white/75 text-slate-600'}`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} className="glass-input px-3" aria-label="日にち" />
            </div>

            <div>
              <FieldLabel>{kind === 'pickup' ? '時刻（迎えに来てほしい時間）' : kind === 'dropoff' ? '時刻（出発したい時間）' : '時刻'}</FieldLabel>
              <input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} className="glass-input px-3" aria-label="時刻" />
            </div>

            <div>
              <FieldLabel>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-rose-500" />
                  {ridePlaceLabels(kind).from}
                </span>
              </FieldLabel>
              <input value={pickup} onChange={(e) => setPickup(e.target.value)} maxLength={RIDE_PLACE_MAX} placeholder={kind === 'dropoff' ? '例：自宅' : '例：〇〇駅 南口'} aria-label={ridePlaceLabels(kind).from} className="glass-input h-12 px-3" />
            </div>

            <div>
              <FieldLabel>
                <span className="inline-flex items-center gap-1">
                  <Flag className="h-3.5 w-3.5 text-teal-600" />
                  {ridePlaceLabels(kind).to}
                </span>
              </FieldLabel>
              <input value={destination} onChange={(e) => setDestination(e.target.value)} maxLength={RIDE_PLACE_MAX} placeholder={kind === 'dropoff' ? '例：〇〇駅 南口' : '例：自宅'} aria-label={ridePlaceLabels(kind).to} className="glass-input h-12 px-3" />
            </div>

            <div>
              <FieldLabel>
                <span className="inline-flex items-center gap-1">
                  <MessageSquareText className="h-3.5 w-3.5 text-slate-500" />
                  メモ（任意）
                </span>
              </FieldLabel>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="例：荷物が多いです" className="glass-input px-3 py-2.5" />
            </div>

            <Notice kind="error">{error}</Notice>

            <Button className="w-full" onClick={submit} loading={submitting} disabled={!kind} data-testid="liff-submit">
              {kind ? `${formatJstDate(date)} ${time} の${rideKindLabel(kind)}を依頼する` : '送り・迎えを選んでください'}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
