import { NextRequest, NextResponse } from 'next/server';
import { adminDb, FieldValue } from '@/lib/firebase-admin';
import { errorResponse, HttpError, requireGroupUser } from '@/lib/server/auth';
import { isLineConfigured, NOTIFICATION_KINDS, pushLine } from '@/lib/server/line';
import { normalizeStyle } from '@/lib/server/line-cards';

export const dynamic = 'force-dynamic';

/** 家族のグループ LINE 連携の状態と設定 (GET) */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    const group = (await adminDb.collection('groups').doc(ctx.groupId).get()).data() || {};
    return NextResponse.json({
      success: true,
      data: {
        configured: isLineConfigured(),
        friend_url: process.env.LINE_FRIEND_URL || process.env.NEXT_PUBLIC_LINE_FRIEND_URL || '',
        linked: !!group.line_group_id,
        link_command: `連携 ${group.invite_code || ''}`.trim(),
        message_style: normalizeStyle(group.line_message_style),
        notifications: Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, group.line_group_notifications?.[k] !== false])),
      },
    });
  } catch (error) {
    return errorResponse(error, 'グループ LINE 連携状態の取得エラー');
  }
}

/** 設定の更新 (PATCH) body: { notifications?: {...}, message_style?: 'card' | 'text' } */
export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    const body = await request.json().catch(() => ({}));
    const update: Record<string, unknown> = {};
    for (const key of NOTIFICATION_KINDS) {
      if (typeof body?.notifications?.[key] === 'boolean') update[`line_group_notifications.${key}`] = body.notifications[key];
    }
    if (body?.message_style === 'card' || body?.message_style === 'text') update.line_message_style = body.message_style;
    if (Object.keys(update).length === 0) throw new HttpError(400, '更新する設定がありません。');
    await adminDb.collection('groups').doc(ctx.groupId).update(update);
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'グループ LINE 設定の更新エラー');
  }
}

/** グループ LINE 連携の解除 (DELETE) */
export async function DELETE(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    const ref = adminDb.collection('groups').doc(ctx.groupId);
    const lineGroupId = (await ref.get()).data()?.line_group_id;
    await ref.update({ line_group_id: FieldValue.delete() });
    if (lineGroupId) {
      await pushLine(lineGroupId, [
        { type: 'text', text: `${ctx.name}さんがアプリから連携を解除しました。今後このグループには通知されません。` },
      ]);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'グループ LINE 連携の解除エラー');
  }
}
