import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, HttpError, requireGroupUser } from '@/lib/server/auth';
import { assignRide, cancelRide, changePickupPlace, createRide, listRides, unassignRide } from '@/lib/server/rides';

export const dynamic = 'force-dynamic';

/** 送迎依頼の一覧 (GET) */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    return NextResponse.json({ success: true, data: await listRides(ctx.groupId, { uid: ctx.uid, lineUserId: ctx.profile.line_user_id }) });
  } catch (error) {
    return errorResponse(error, '送迎依頼の取得エラー');
  }
}

/** 送迎依頼の作成 (POST) body: { kind: 'dropoff' | 'pickup', pickup_at, pickup_place?, destination?, note? } */
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    const body = await request.json().catch(() => ({}));
    const ride = await createRide({
      groupId: ctx.groupId,
      kind: body.kind,
      pickupAt: new Date(body.pickup_at),
      pickupPlace: body.pickup_place,
      destination: body.destination,
      note: body.note,
      requester: { name: ctx.name, uid: ctx.uid },
      source: 'app',
    });
    return NextResponse.json({ success: true, data: ride });
  } catch (error) {
    return errorResponse(error, '送迎依頼の作成エラー');
  }
}

/**
 * 送迎依頼の操作 (PATCH)
 * body: { id, action: 'assign' | 'unassign' | 'change_place' | 'cancel', vehicle_id?, pickup_place? }
 * - assign: vehicle_id 省略時は空いている車を自動選択
 * - unassign: 担当者本人のみ（依頼は募集中に戻る）
 * - change_place: 「迎え」の担当者本人のみ
 * - cancel: 依頼した本人のみ
 */
export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '');
    switch (body.action) {
      case 'assign':
        return NextResponse.json({
          success: true,
          data: await assignRide({
            rideId: id,
            uid: ctx.uid,
            groupId: ctx.groupId,
            vehicleId: body.vehicle_id || undefined,
          }),
        });
      case 'unassign':
        return NextResponse.json({ success: true, data: await unassignRide({ rideId: id, uid: ctx.uid }) });
      case 'change_place':
        return NextResponse.json({
          success: true,
          data: await changePickupPlace({ rideId: id, uid: ctx.uid, groupId: ctx.groupId, pickupPlace: body.pickup_place }),
        });
      case 'cancel':
        return NextResponse.json({
          success: true,
          data: await cancelRide({ rideId: id, groupId: ctx.groupId, uid: ctx.uid, lineUserId: ctx.profile.line_user_id }),
        });
      default:
        throw new HttpError(400, '操作の種類が不正です。');
    }
  } catch (error) {
    return errorResponse(error, '送迎依頼の更新エラー');
  }
}
