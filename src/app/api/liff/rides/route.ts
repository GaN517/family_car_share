import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { errorResponse, HttpError } from '@/lib/server/auth';
import { findProfileByLineUserId } from '@/lib/server/notifications';
import { findGroupByLineMember, verifyGroupToken, verifyLiffIdToken } from '@/lib/server/liff';
import { createRide } from '@/lib/server/rides';

export const dynamic = 'force-dynamic';

/** LINE の入力画面（LIFF）の宛先グループを決めます */
async function resolveGroup(lineUserId: string, groupToken: string | null) {
  const profile = await findProfileByLineUserId(lineUserId);
  // 1. グループのカードから開いた場合は、署名付きのグループ ID
  // 2. アカウント連携済みなら所属グループ
  // 3. 未連携でも、連携済みの LINE グループのメンバーならそのグループ
  const groupId = verifyGroupToken(groupToken) || (profile?.group_id as string | undefined) || (await findGroupByLineMember(lineUserId));
  if (!groupId) {
    throw new HttpError(403, '家族のグループが見つかりません。家族のグループ LINE のカードから開くか、アプリで LINE 連携をしてください。');
  }
  const group = await adminDb.collection('groups').doc(groupId).get();
  if (!group.exists) throw new HttpError(404, '家族のグループが見つかりません。');
  return { groupId, groupName: (group.data()!.name as string) || 'ファミリー', profile: profile?.group_id === groupId ? profile : null };
}

/** 入力画面の初期表示（グループ名・依頼者名） PUT body: { id_token, g? } */
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { lineUserId, name } = await verifyLiffIdToken(body.id_token);
    const { groupName, profile } = await resolveGroup(lineUserId, body.g || null);
    return NextResponse.json({ success: true, data: { group_name: groupName, requester_name: profile?.name || name } });
  } catch (error) {
    return errorResponse(error, '入力画面の読み込みエラー');
  }
}

/** 送迎依頼の作成 POST body: { id_token, g?, kind: 'dropoff' | 'pickup', pickup_at, pickup_place?, destination?, note? } */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { lineUserId, name } = await verifyLiffIdToken(body.id_token);
    const { groupId, profile } = await resolveGroup(lineUserId, body.g || null);
    const ride = await createRide({
      groupId,
      kind: body.kind,
      pickupAt: new Date(body.pickup_at),
      pickupPlace: body.pickup_place,
      destination: body.destination,
      note: body.note,
      requester: profile
        ? { name: profile.name || name, uid: profile.uid, line_user_id: lineUserId }
        : { name, uid: null, line_user_id: lineUserId },
      source: 'line',
    });
    return NextResponse.json({ success: true, data: ride });
  } catch (error) {
    return errorResponse(error, '送迎依頼の作成エラー');
  }
}
