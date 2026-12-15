import { NextRequest, NextResponse } from 'next/server';
import { adminDb, FieldValue } from '@/lib/firebase-admin';
import { getAppUrl, isLineConfigured, pushLine } from '@/lib/server/line';
import { LATEST_RELEASE } from '@/lib/release-notes';
import { releaseImageUrl, releaseNoteMessage } from '@/lib/server/release-infographic';

export const dynamic = 'force-dynamic';

/**
 * リリースノートの LINE 配信 API（本番デプロイ後に GitHub Actions から呼び出し）
 * POST /api/line/release-notes            … 未配信の version なら LINE 連携済みの全ユーザーへ送信
 * POST /api/line/release-notes?dry_run=1  … 送信せず、宛先数と画像の URL・メッセージだけを返す
 *
 * Authorization: Bearer <CRON_SECRET> が必要です。
 * 同じ version は release_broadcasts/{version} の作成で排他し、二重配信しません。
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!isLineConfigured()) {
    return NextResponse.json({ success: false, error: 'LINE が未設定です。' }, { status: 503 });
  }

  const dryRun = new URL(request.url).searchParams.get('dry_run') === '1';
  const note = LATEST_RELEASE;
  const appUrl = getAppUrl() || new URL(request.url).origin;
  const imageUrl = releaseImageUrl(note, appUrl);
  const message = releaseNoteMessage(note, appUrl);

  try {
    const profiles = await adminDb.collection('profiles').get();
    const groups = await adminDb.collection('groups').get();
    // LINE 連携済みのユーザーと、連携済みの家族のグループ LINE
    const recipients = [
      ...new Set(
        [
          ...profiles.docs.map((d) => d.data().line_user_id as string | undefined),
          ...groups.docs.map((d) => d.data().line_group_id as string | undefined),
        ].filter((id): id is string => !!id)
      ),
    ];

    if (dryRun) {
      return NextResponse.json({ success: true, dry_run: true, version: note.version, recipients: recipients.length, image_url: imageUrl, message });
    }

    // 画像が開けないまま配信済みにしないよう、記録を作る前に確認する
    const image = await fetch(imageUrl, { cache: 'no-store' });
    if (!image.ok || !image.headers.get('content-type')?.startsWith('image/png')) {
      return NextResponse.json({ success: false, error: `リリースノート画像を取得できません (HTTP ${image.status}): ${imageUrl}` }, { status: 502 });
    }

    const ref = adminDb.collection('release_broadcasts').doc(note.version);
    try {
      await ref.create({ version: note.version, status: 'sending', recipients: recipients.length, created_at: FieldValue.serverTimestamp() });
    } catch {
      return NextResponse.json({ success: true, skipped: true, reason: 'already_sent', version: note.version });
    }

    const results = await Promise.allSettled(recipients.map((to) => pushLine(to, [message])));
    const failed = results.filter((r) => r.status === 'rejected').length;
    await ref.update({ status: 'sent', failed, sent_at: FieldValue.serverTimestamp() });

    return NextResponse.json({ success: true, version: note.version, recipients: recipients.length, failed });
  } catch (error: any) {
    console.error('リリースノート配信エラー:', error);
    return NextResponse.json({ success: false, error: error?.message || String(error) }, { status: 500 });
  }
}
