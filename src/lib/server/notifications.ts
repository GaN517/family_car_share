import { adminDb, Timestamp } from '@/lib/firebase-admin';
import { addDaysYmd, formatJstDate, jstDayRange, toJstHm, todayJst } from '@/lib/datetime';
import { getGroupMembers, describeRange, type TimeRange } from './reservations';
import { notifyUsers, notifyGroup, openAppNoticeAction, isLineConfigured } from './line';
import type { Notice } from './line-cards';

/** 新規予約をグループの他メンバーと家族のグループ LINE へ通知します */
export async function notifyNewReservation(params: {
  groupId: string;
  creatorUid: string;
  creatorName: string;
  vehicleName: string;
  occurrences: TimeRange[];
  recurrenceText?: string;
  destination?: string;
  purpose?: string;
}) {
  if (!isLineConfigured() || params.occurrences.length === 0) return;
  const members = await getGroupMembers(params.groupId);
  const targets = members.map((m) => m.uid).filter((uid) => uid !== params.creatorUid);

  const first = params.occurrences[0];
  const rows: [string, string][] = [['車両', params.vehicleName], ['予約者', `${params.creatorName}さん`]];
  if (params.occurrences.length > 1) {
    rows.push(['繰り返し', `${params.recurrenceText || '繰り返し予約'}（全${params.occurrences.length}回）`]);
    rows.push(['初回', describeRange(first)]);
    rows.push(['最終', describeRange(params.occurrences[params.occurrences.length - 1])]);
  } else {
    rows.push(['日時', describeRange(first)]);
  }
  if (params.destination) rows.push(['行き先', params.destination]);
  if (params.purpose) rows.push(['目的', params.purpose]);

  const notice: Notice = {
    emoji: '🚗',
    title: '新しい予約',
    accent: 'blue',
    lead: `${params.creatorName}さんが「${params.vehicleName}」を予約しました。`,
    rows,
    actions: openAppNoticeAction('予約状況を見る'),
  };
  await Promise.all([
    targets.length ? notifyUsers(targets, 'new_reservation', notice) : Promise.resolve(),
    notifyGroup(params.groupId, 'new_reservation', notice),
  ]);
}

/** 予約の変更・取消を家族のグループ LINE へ通知します */
export async function notifyReservationChanged(params: {
  groupId: string;
  kind: 'updated' | 'deleted';
  userName: string;
  vehicleName: string;
  range: TimeRange;
  previous?: TimeRange;
  count?: number;
}) {
  if (!isLineConfigured()) return;
  const updated = params.kind === 'updated';
  const rows: [string, string][] = [['車両', params.vehicleName], ['予約者', `${params.userName}さん`]];
  if (updated && params.previous) rows.push(['変更前', describeRange(params.previous)]);
  rows.push([updated ? '変更後' : '日時', describeRange(params.range)]);
  if (!updated && (params.count || 1) > 1) rows.push(['件数', `繰り返し予約 ${params.count}件`]);

  await notifyGroup(params.groupId, 'new_reservation', {
    emoji: updated ? '✏️' : '🗑',
    title: updated ? '予約が変更されました' : '予約が取り消されました',
    accent: updated ? 'orange' : 'gray',
    rows,
    actions: openAppNoticeAction('予約状況を見る'),
  });
}

/**
 * 予約リマインドを送信します。
 * - upcoming: 開始まで leadMinutes 分以内の予約（各予約につき1回）
 * - daily:    明日 (JST) の予約をまとめて前日に通知
 */
export async function sendReminders(mode: 'upcoming' | 'daily', leadMinutes = 120) {
  if (!isLineConfigured()) return { sent: 0, skipped: 'LINE が未設定です' };

  let rangeStart: Date;
  let rangeEnd: Date;
  const flag = mode === 'daily' ? 'day_before_reminder_sent' : 'reminder_sent';
  if (mode === 'daily') {
    ({ start: rangeStart, end: rangeEnd } = jstDayRange(addDaysYmd(todayJst(), 1)));
  } else {
    rangeStart = new Date();
    rangeEnd = new Date(Date.now() + leadMinutes * 60 * 1000);
  }

  // start_time の単一フィールド範囲クエリ（複合インデックス不要）
  const snap = await adminDb
    .collection('reservations')
    .where('start_time', '>=', Timestamp.fromDate(rangeStart))
    .where('start_time', '<', Timestamp.fromDate(rangeEnd))
    .get();

  const targets = snap.docs.filter((d) => d.data()[flag] !== true);
  if (targets.length === 0) return { sent: 0 };

  const vehicleNames = new Map<string, string>();
  const vehicleName = async (id: string) => {
    if (!vehicleNames.has(id)) {
      const v = await adminDb.collection('vehicles').doc(id).get();
      vehicleNames.set(id, (v.data()?.name as string) || '車両');
    }
    return vehicleNames.get(id)!;
  };

  // ユーザーごとにまとめて送信
  const byUser = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  targets.forEach((d) => {
    const uid = d.data().user_id as string;
    byUser.set(uid, [...(byUser.get(uid) || []), d]);
  });

  const title = mode === 'daily' ? `明日 ${formatJstDate(rangeStart)} の予約` : 'まもなく予約の時間です';
  const rowOf = async (r: FirebaseFirestore.DocumentData): Promise<[string, string]> => {
    const range = `${toJstHm(r.start_time.toDate())}〜${toJstHm(r.end_time.toDate())}`;
    return [await vehicleName(r.vehicle_id), `${range}${r.destination ? `（${r.destination}）` : ''}`];
  };
  const byStart = (a: FirebaseFirestore.QueryDocumentSnapshot, b: FirebaseFirestore.QueryDocumentSnapshot) =>
    a.data().start_time.toMillis() - b.data().start_time.toMillis();

  let sent = 0;
  for (const [uid, docs] of byUser) {
    const rows = await Promise.all(docs.sort(byStart).map((d) => rowOf(d.data())));
    await notifyUsers([uid], 'reminder', {
      emoji: '🔔',
      title,
      accent: 'violet',
      rows,
      note: '不要になった場合はアプリから取り消しまたは譲渡をお願いします。',
      actions: openAppNoticeAction(),
    });
    await Promise.all(docs.map((d) => d.ref.update({ [flag]: true })));
    sent += docs.length;
  }

  // 家族のグループ LINE へは、グループ単位でまとめて1通
  const vehicleGroups = new Map<string, string>();
  const groupOfVehicle = async (id: string) => {
    if (!vehicleGroups.has(id)) {
      const v = await adminDb.collection('vehicles').doc(id).get();
      vehicleGroups.set(id, (v.data()?.group_id as string) || '');
    }
    return vehicleGroups.get(id)!;
  };
  const byGroup = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  for (const d of targets) {
    const gid = await groupOfVehicle(d.data().vehicle_id);
    if (gid) byGroup.set(gid, [...(byGroup.get(gid) || []), d]);
  }
  for (const [gid, docs] of byGroup) {
    const members = new Map((await getGroupMembers(gid)).map((m) => [m.uid, (m.name as string) || 'メンバー']));
    const rows = await Promise.all(
      docs.sort(byStart).map(async (d) => {
        const [vehicle, time] = await rowOf(d.data());
        return [vehicle, `${time} ${members.get(d.data().user_id) || ''}さん`] as [string, string];
      })
    );
    await notifyGroup(gid, 'reminder', { emoji: '🔔', title, accent: 'violet', rows, actions: openAppNoticeAction() });
  }
  return { sent };
}

/** LINE ユーザー ID からアプリのユーザーを探します */
export async function findProfileByLineUserId(lineUserId: string): Promise<({ uid: string } & Record<string, any>) | null> {
  const snap = await adminDb.collection('profiles').where('line_user_id', '==', lineUserId).limit(1).get();
  if (snap.empty) return null;
  return { uid: snap.docs[0].id, ...(snap.docs[0].data() as Record<string, any>) };
}

/** 自分の今後の予約一覧テキスト（LINE で「予約」と送信したとき） */
export async function upcomingReservationsText(uid: string): Promise<string> {
  const snap = await adminDb.collection('reservations').where('user_id', '==', uid).get();
  const now = Date.now();
  const upcoming = snap.docs
    .map((d) => d.data())
    .filter((r) => r.end_time?.toDate().getTime() > now)
    .sort((a, b) => a.start_time.toMillis() - b.start_time.toMillis())
    .slice(0, 10);
  if (upcoming.length === 0) return '📭 今後の予約はありません。';

  const names = new Map<string, string>();
  const rows: string[] = [];
  for (const r of upcoming) {
    if (!names.has(r.vehicle_id)) {
      const v = await adminDb.collection('vehicles').doc(r.vehicle_id).get();
      names.set(r.vehicle_id, (v.data()?.name as string) || '車両');
    }
    rows.push(`・${names.get(r.vehicle_id)} ${describeRange({ start: r.start_time.toDate(), end: r.end_time.toDate() })}`);
  }
  return `📅 あなたの今後の予約（最大10件）\n\n${rows.join('\n')}`;
}
