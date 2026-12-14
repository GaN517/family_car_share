import { NextRequest, NextResponse } from 'next/server';
import { getAppUrl, isLineConfigured } from '@/lib/server/line';
import { isLiffConfigured, rideFormUrl } from '@/lib/server/liff';

export const dynamic = 'force-dynamic';

const API = 'https://api.line.me/v2/bot';
const DATA_API = 'https://api-data.line.me/v2/bot';

/**
 * 公式アカウントとの1対1トークに常駐するリッチメニュー（送迎を依頼 / 送迎一覧）を登録します。
 * POST /api/line/rich-menu  （Authorization: Bearer <CRON_SECRET>）
 *
 * LINE の仕様でリッチメニューはグループトークには表示されません。
 * グループでは「送迎」で返るカードを「アナウンス」に固定して使います。
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!isLineConfigured()) return NextResponse.json({ success: false, error: 'LINE が未設定です。' }, { status: 503 });
  if (!isLiffConfigured()) return NextResponse.json({ success: false, error: 'NEXT_PUBLIC_LIFF_ID が未設定です。' }, { status: 503 });

  const headers = { Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}` };
  const fail = async (step: string, res: Response) =>
    NextResponse.json({ success: false, step, status: res.status, error: await res.text() }, { status: 502 });

  // 1. 作成
  const created = await fetch(`${API}/richmenu`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      size: { width: 2500, height: 843 },
      selected: true,
      name: 'family-car-share-rides',
      chatBarText: '送迎メニュー',
      areas: [
        { bounds: { x: 0, y: 0, width: 1250, height: 843 }, action: { type: 'uri', label: '送迎を依頼', uri: rideFormUrl() } },
        { bounds: { x: 1250, y: 0, width: 1250, height: 843 }, action: { type: 'message', label: '送迎一覧', text: '送迎一覧' } },
      ],
    }),
  });
  if (!created.ok) return fail('create', created);
  const { richMenuId } = (await created.json()) as { richMenuId: string };

  // 2. 画像のアップロード（public/rich-menu.png）
  const origin = getAppUrl() || new URL(request.url).origin;
  const image = await fetch(`${origin}/rich-menu.png`);
  if (!image.ok) return fail('image', image);
  const uploaded = await fetch(`${DATA_API}/richmenu/${richMenuId}/content`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'image/png' },
    body: Buffer.from(await image.arrayBuffer()),
  });
  if (!uploaded.ok) return fail('upload', uploaded);

  // 3. 既定のリッチメニューに設定し、古いものは削除
  const previous: { richMenuId?: string } = await fetch(`${API}/user/all/richmenu`, { headers })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  const setDefault = await fetch(`${API}/user/all/richmenu/${richMenuId}`, { method: 'POST', headers });
  if (!setDefault.ok) return fail('set_default', setDefault);
  if (previous.richMenuId && previous.richMenuId !== richMenuId) {
    await fetch(`${API}/richmenu/${previous.richMenuId}`, { method: 'DELETE', headers }).catch(() => {});
  }

  return NextResponse.json({ success: true, richMenuId, replaced: previous.richMenuId || null });
}
