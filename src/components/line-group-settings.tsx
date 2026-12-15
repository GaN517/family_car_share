'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, Link2Off, MessagesSquare } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { Button, Notice } from '@/components/ui/primitives';
import { MessageStyleToggle } from '@/components/line-settings';

type Kind = 'new_reservation' | 'reminder' | 'transfer' | 'ride';

interface GroupLineStatus {
  configured: boolean;
  friend_url: string;
  linked: boolean;
  link_command: string;
  message_style: 'card' | 'text';
  notifications: Record<Kind, boolean>;
}

const KINDS: { key: Kind; label: string }[] = [
  { key: 'new_reservation', label: '予約の追加・変更・取消' },
  { key: 'reminder', label: '予約リマインド' },
  { key: 'transfer', label: '譲渡の依頼・成立' },
  { key: 'ride', label: '送迎依頼' },
];

/** 家族のグループ LINE 連携（LINE 公式アカウントをグループに招待して使う） */
export default function LineGroupSettings() {
  const [status, setStatus] = useState<GroupLineStatus | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<GroupLineStatus>('/api/line/group');
    if (res.success && res.data) setStatus(res.data);
    else setError(res.error || 'グループ LINE の状態を取得できませんでした。');
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // 未連携のあいだは、グループでの連携完了を自動で検知
  useEffect(() => {
    if (!status || status.linked || !status.configured) return;
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [status, load]);

  const patch = async (body: Record<string, unknown>, optimistic: GroupLineStatus) => {
    setStatus(optimistic);
    const res = await apiFetch('/api/line/group', { method: 'PATCH', body });
    if (!res.success) {
      setError(res.error || '設定の保存に失敗しました。');
      load();
    }
  };

  const unlink = async () => {
    if (!confirm('家族のグループ LINE との連携を解除しますか？')) return;
    setBusy(true);
    const res = await apiFetch('/api/line/group', { method: 'DELETE' });
    setBusy(false);
    if (res.success) load();
    else setError(res.error || '解除に失敗しました。');
  };

  const copy = () => {
    if (!status) return;
    navigator.clipboard.writeText(status.link_command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <motion.section
      variants={{ hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0 } }}
      transition={{ type: 'spring', stiffness: 280, damping: 28 }}
      className="glass space-y-3 rounded-[26px] p-5"
      data-testid="line-group-settings"
    >
      <h2 className="flex items-center gap-2 text-[16px] font-bold text-ink">
        <MessagesSquare className="h-4.5 w-4.5 text-[#06C755]" />
        家族のグループ LINE
      </h2>
      <p className="text-[13px] leading-relaxed text-slate-500">
        家族の LINE グループに公式アカウントを招待すると、すべての通知がグループにも届き、グループから送迎を依頼できます。
      </p>

      <Notice kind="error">{error}</Notice>

      {!status ? (
        <div className="skeleton h-24 rounded-2xl" />
      ) : !status.configured ? (
        <p className="text-[13px] text-slate-400">未設定（管理者が LINE チャネルを設定すると利用できます）</p>
      ) : status.linked ? (
        <div className="space-y-2">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[#06C755]/10 px-3 py-1 text-[13px] font-semibold text-[#06a347]">
            <Check className="h-4 w-4" />
            グループと連携済み
          </p>
          <div className="rounded-2xl bg-white/60 px-4 py-2">
            <p className="py-1 text-[13px] font-semibold text-slate-500">グループに送る通知</p>
            {KINDS.map(({ key, label }) => {
              const on = status.notifications[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => patch({ notifications: { [key]: !on } }, { ...status, notifications: { ...status.notifications, [key]: !on } })}
                  className="flex w-full items-center justify-between py-2.5 text-left"
                >
                  <span className="text-[14px] font-medium text-ink">{label}</span>
                  <span className={`relative h-7 w-12 flex-shrink-0 rounded-full transition-colors ${on ? 'bg-[#06C755]' : 'bg-slate-900/12'}`}>
                    <motion.span
                      layout
                      transition={{ type: 'spring', stiffness: 600, damping: 32 }}
                      className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow ${on ? 'right-0.5' : 'left-0.5'}`}
                    />
                  </span>
                </button>
              );
            })}
          </div>
          <MessageStyleToggle value={status.message_style} onChange={(v) => patch({ message_style: v }, { ...status, message_style: v })} />
          <p className="px-1 text-[12px] leading-relaxed text-slate-500">
            グループで「送迎 迎え 12/20 15:00 駅」と送ると送迎を依頼できます。「引き受ける」ボタンは、個人の LINE 連携をしたメンバーが押せます。
          </p>
          <Button variant="secondary" size="sm" className="w-full" onClick={unlink} disabled={busy} icon={<Link2Off className="h-4 w-4" />}>
            グループとの連携を解除
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-[14px] text-slate-600">
            <li>公式アカウントを友だち追加</li>
            <li>家族の LINE グループに公式アカウントを招待</li>
            <li>グループに次の文言を送信</li>
          </ol>
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/75 px-4 py-3">
            <span className="text-[20px] font-bold tracking-wider text-ink" data-testid="group-link-command">
              {status.link_command}
            </span>
            <motion.button
              whileTap={{ scale: 0.85 }}
              onClick={copy}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/5 text-slate-500"
              aria-label="コピー"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
            </motion.button>
          </div>
          {status.friend_url && (
            <a
              href={status.friend_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#06C755] text-[15px] font-semibold text-white"
            >
              友だち追加
            </a>
          )}
        </div>
      )}
    </motion.section>
  );
}
