import crypto from 'crypto';
import { adminDb } from '@/lib/firebase-admin';
import { HttpError } from './auth';

/**
 * LIFF（LINE の中で開く Web 画面）
 *
 * 必要な環境変数:
 *   NEXT_PUBLIC_LIFF_ID … LINE Developers の LINE ログインチャネルで作成した LIFF アプリの ID
 *                          （先頭の数字がそのチャネル ID。ID トークンの検証に使います）
 * LINE ログインチャネルは Messaging API チャネルと「同じプロバイダー」に作成してください。
 * 同じプロバイダーでないと LINE のユーザー ID が一致せず、アカウント連携済みのメンバーを特定できません。
 */

export const getLiffId = () => process.env.NEXT_PUBLIC_LIFF_ID || '';
export const isLiffConfigured = () => !!getLiffId();

/** グループ ID を改ざんできないよう署名したトークン（LIFF の URL に付ける） */
// 署名鍵はチャネルシークレット。未設定のときは署名付きトークンを発行・受け付けない（固定鍵だと偽造できるため）
const sign = (value: string): string | null => {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret) return null;
  return crypto.createHmac('sha256', secret).update(`liff-group:${value}`).digest('base64url').slice(0, 22);
};

export const signGroupToken = (groupId: string): string | null => {
  const sig = sign(groupId);
  return sig ? `${groupId}.${sig}` : null;
};

export function verifyGroupToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const [groupId, sig] = token.split('.');
  if (!groupId || !sig) return null;
  const expected = sign(groupId);
  if (!expected) return null;
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? groupId : null;
}

/** 送迎依頼の入力画面（LIFF）の URL。groupId を渡すとそのグループ宛ての依頼になる */
export function rideFormUrl(groupId?: string): string {
  const liffId = getLiffId();
  if (!liffId) return '';
  const token = groupId ? signGroupToken(groupId) : null;
  return `https://liff.line.me/${liffId}${token ? `?g=${encodeURIComponent(token)}` : ''}`;
}

/** LIFF から送られた ID トークンを LINE のサーバーで検証し、LINE ユーザー ID と表示名を返します */
export async function verifyLiffIdToken(idToken: string): Promise<{ lineUserId: string; name: string }> {
  const channelId = getLiffId().split('-')[0];
  if (!channelId) throw new HttpError(503, 'LINE の入力画面が設定されていません。');
  if (!idToken) throw new HttpError(401, 'LINE の認証情報がありません。LINE から開き直してください。');

  const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
  });
  if (!res.ok) throw new HttpError(401, 'LINE の認証の有効期限が切れました。画面を閉じて開き直してください。');
  const payload = (await res.json()) as { sub?: string; name?: string };
  if (!payload.sub) throw new HttpError(401, 'LINE のユーザーを確認できませんでした。');
  return { lineUserId: payload.sub, name: payload.name || 'メンバー' };
}

/**
 * LINE ユーザーが参加している家族グループを探します（アカウント未連携の家族向け）。
 * 連携済みの LINE グループに、そのユーザーがメンバーとして参加しているかを LINE に問い合わせます。
 * 複数の家族グループに参加している場合は、どちらか判断できないためエラーにします。
 */
export async function findGroupByLineMember(lineUserId: string): Promise<string | null> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return null;
  const snap = await adminDb.collection('groups').where('line_group_id', '!=', null).limit(50).get();
  const found: string[] = [];
  for (const doc of snap.docs) {
    const lineGroupId = doc.data().line_group_id as string;
    const res = await fetch(`https://api.line.me/v2/bot/group/${lineGroupId}/member/${lineUserId}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (res?.ok) found.push(doc.id);
  }
  if (found.length > 1) {
    throw new HttpError(409, '複数の家族グループに参加しているため、依頼先を決められません。依頼したいグループ LINE の「送迎」カードから開いてください。');
  }
  return found[0] || null;
}
