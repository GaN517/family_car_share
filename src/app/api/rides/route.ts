import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, HttpError, requireGroupUser } from '@/lib/server/auth';
import { assignRide, cancelRide, createRide, listRides, unassignRide } from '@/lib/server/rides';

export const dynamic = 'force-dynamic';

/** 送迎依頼の一覧 (GET) */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    return NextResponse.json({ success: true, data: await listRides(ctx.groupId) });
  } catch (error) {
    return errorResponse(error, '送迎依頼の取得エラー');
  }
}

/** 送迎依頼の作成 (POST) body: { pickup_at, pickup_place?, destination?, note? } */
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireGroupUser(request);
    const body = await request.json().catch(() => ({}));
    const ride = await createRide({
      groupId: ctx.groupId,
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
 * body: { id, action: 'assign' | 'unassign' | 'cancel', vehicle_id?, duration_minutes? }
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
            vehicleId: body.vehicle_id || null,
            durationMinutes: Number(body.duration_minutes) || 60,
          }),
        });
      case 'unassign':
        return NextResponse.json({ success: true, data: await unassignRide({ rideId: id, uid: ctx.uid }) });
      case 'cancel':
        return NextResponse.json({
          success: true,
          data: await cancelRide({ rideId: id, groupId: ctx.groupId, uid: ctx.uid, actorName: ctx.name }),
        });
      default:
        throw new HttpError(400, '操作の種類が不正です。');
    }
  } catch (error) {
    return errorResponse(error, '送迎依頼の更新エラー');
  }
}
