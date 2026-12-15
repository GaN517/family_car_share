import { adminDb, FieldValue, Timestamp } from '@/lib/firebase-admin';
import { formatJstDate, toJstHm, toJstYmd } from '@/lib/datetime';
import { parseRideKind, rideKindLabel, ridePlaceLabels, RIDE_KIND_LABEL, RIDE_PLACE_MAX, type RideKind } from '@/lib/rides';
import { HttpError } from './auth';
import { findConflicts, getGroupMembers, getGroupVehicle, loadVehicleReservations } from './reservations';
import { notifyGroup, notifyUsers, openAppNoticeAction } from './line';
import { cancelTransfersForReservations } from './transfers';
import type { Notice, NoticeAction } from './line-cards';

/**
 * 送迎依頼（マッチング）
 *
 * 1. 家族のグループ LINE（またはアプリ）から「送り」か「迎え」かを選んで「◯月◯日◯時に送迎してほしい」と依頼する
 * 2. グループ LINE にカードが届き、アプリのアカウントを持つメンバーが「引き受ける」で担当登録（アサイン）
 * 3. アプリから引き受けた場合は、車両を選んでそのまま予約を確保することもできる
 * 4. 「迎え」の場合は、担当者が迎え場所を変更できる
 * 5. 依頼の取り消しは依頼した本人のみ（担当者は「辞退」で募集中に戻す）
 *
 * ride_requests はサーバー（Admin SDK）経由でのみ読み書きします。
 */

export type RideStatus = 'open' | 'assigned' | 'cancelled';

export interface RideRequester {
  name: string;
  uid?: string | null;
  line_user_id?: string | null;
}

export interface RideDoc {
  group_id: string;
  /** 送り / 迎え（v1.4.0 以前の依頼にはない） */
  kind?: RideKind | null;
  pickup_at: FirebaseFirestore.Timestamp;
  pickup_place: string;
  destination: string;
  note: string;
  status: RideStatus;
  requester: RideRequester;
  assignee_uid: string | null;
  assignee_name: string;
  vehicle_id: string | null;
  vehicle_name: string;
  reservation_id: string | null;
  source: 'line' | 'app';
  created_at: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp;
  assigned_at?: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp | null;
}

export interface RideView {
  id: string;
  kind: RideKind | null;
  pickup_at: string;
  pickup_place: string;
  destination: string;
  note: string;
  status: RideStatus;
  requester_name: string;
  requester_uid: string | null;
  assignee_uid: string | null;
  assignee_name: string;
  vehicle_id: string | null;
  vehicle_name: string;
  reservation_id: string | null;
  source: 'line' | 'app';
}

const ridesCol = () => adminDb.collection('ride_requests');
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** 依頼から「完了扱い」にするまでの猶予（送迎時刻の何時間後まで一覧に残すか） */
const KEEP_AFTER_MS = 6 * 60 * 60 * 1000;

export const describeRideTime = (d: Date) => `${formatJstDate(d)} ${toJstHm(d)}`;

const serialize = (id: string, r: RideDoc): RideView => ({
  id,
  kind: parseRideKind(r.kind),
  pickup_at: r.pickup_at.toDate().toISOString(),
  pickup_place: r.pickup_place || '',
  destination: r.destination || '',
  note: r.note || '',
  status: r.status,
  requester_name: r.requester?.name || 'メンバー',
  requester_uid: r.requester?.uid || null,
  assignee_uid: r.assignee_uid || null,
  assignee_name: r.assignee_name || '',
  vehicle_id: r.vehicle_id || null,
  vehicle_name: r.vehicle_name || '',
  reservation_id: r.reservation_id || null,
  source: r.source,
});

/** 操作する人（アプリのユーザー ID・LINE のユーザー ID） */
export interface RideActor {
  uid?: string | null;
  lineUserId?: string | null;
}

/** 依頼した本人か（アプリのアカウントか LINE のユーザー ID のどちらかが一致） */
const isRequester = (requester: RideRequester | undefined, actor: RideActor) =>
  (!!requester?.uid && requester.uid === actor.uid) || (!!requester?.line_user_id && requester.line_user_id === actor.lineUserId);

/** 送迎のために確保した予約の「行き先」。迎えは迎え場所へ車を出すため、迎え場所を優先する */
const reservationPlace = (r: Pick<RideDoc, 'kind' | 'pickup_place' | 'destination'>) =>
  (r.kind === 'pickup' ? r.pickup_place || r.destination : r.destination || r.pickup_place) || '';

const rideRows = (r: RideView): [string, string][] => {
  const labels = ridePlaceLabels(r.kind);
  const rows: [string, string][] = [
    ...(r.kind ? ([['種別', RIDE_KIND_LABEL[r.kind]]] as [string, string][]) : []),
    ['日時', describeRideTime(new Date(r.pickup_at))],
    ['依頼者', `${r.requester_name}さん`],
  ];
  if (r.pickup_place) rows.push([labels.from, r.pickup_place]);
  if (r.destination) rows.push([labels.to, r.destination]);
  if (r.assignee_name) rows.push(['担当', `${r.assignee_name}さん`]);
  if (r.note) rows.push([r.kind ? 'メモ' : '場所・メモ', r.note]);
  if (r.vehicle_name) {
    const { start, end } = rideReserveRange(new Date(r.pickup_at));
    rows.push(['車両', `${r.vehicle_name}（${toJstHm(start)}〜${toJstHm(end)} 予約済み）`]);
  }
  return rows;
};

/** カードを見る人の立場（グループ宛てのカードは全員が見るため指定しない） */
export interface RideViewer {
  isRequester: boolean;
  isAssignee: boolean;
}

/**
 * 送迎依頼の LINE カード（状態に応じたボタン付き）。
 * viewer を渡すと、その人が操作できるボタンだけを付けます（操作の可否は押されたときにサーバーで検証します）。
 */
export function rideNotice(r: RideView, overrides: Partial<Notice> = {}, viewer?: RideViewer): Notice {
  const word = rideKindLabel(r.kind);
  const actions: NoticeAction[] = [];
  if (r.status === 'open') {
    actions.push({ label: '引き受ける', data: `action=ride_assign&id=${r.id}`, displayText: `${word}を引き受けます`, primary: true });
  } else if (r.status === 'assigned' && (!viewer || viewer.isAssignee)) {
    actions.push({ label: viewer ? '担当を辞退する' : '担当を辞退する（担当者）', data: `action=ride_unassign&id=${r.id}`, displayText: '担当を辞退します' });
  }
  if (!viewer || viewer.isRequester) {
    actions.push({ label: viewer ? '依頼を取り消す' : '依頼を取り消す（依頼者）', data: `action=ride_cancel&id=${r.id}`, displayText: '送迎依頼を取り消します' });
  }
  const canChangePlace = r.status === 'assigned' && r.kind === 'pickup' && !!viewer?.isAssignee;
  actions.push(...openAppNoticeAction(canChangePlace ? 'アプリで迎え場所を変更' : 'アプリで開く', '/?view=rides'));

  return {
    emoji: r.status === 'assigned' ? '✅' : r.status === 'cancelled' ? '↩️' : '🙋',
    title: r.status === 'assigned' ? `${word}の担当が決まりました` : r.status === 'cancelled' ? `${word}の依頼が取り消されました` : `${word}の依頼`,
    accent: r.status === 'assigned' ? 'green' : r.status === 'cancelled' ? 'gray' : 'teal',
    rows: rideRows(r),
    actions: r.status === 'cancelled' ? [] : actions,
    ...overrides,
  };
}

/** 見る人に合わせた送迎カード（1対1トークの「送迎一覧」用） */
export const rideNoticeFor = (r: RideListItem) =>
  rideNotice(r, {}, { isRequester: r.can_cancel, isAssignee: r.is_assignee });

/** グループのメンバー（操作した本人を除く）とグループ LINE へ送迎の通知 */
async function broadcastRide(
  groupId: string,
  r: RideView,
  requester: RideRequester | undefined,
  overrides: Partial<Notice>,
  excludeUids: (string | null | undefined)[]
) {
  const members = await getGroupMembers(groupId);
  const exclude = new Set(excludeUids.filter(Boolean));
  await Promise.all([
    ...members
      .filter((m) => !exclude.has(m.uid))
      .map((m) =>
        notifyUsers(
          [m.uid],
          'ride',
          rideNotice(r, overrides, {
            isRequester: isRequester(requester, { uid: m.uid, lineUserId: m.line_user_id }),
            isAssignee: m.uid === r.assignee_uid,
          })
        )
      ),
    notifyGroup(groupId, 'ride', rideNotice(r, overrides)),
  ]);
}

async function loadRide(id: string) {
  const snap = await ridesCol().doc(id || '-').get();
  if (!snap.exists) throw new HttpError(404, '送迎依頼が見つかりません。');
  return { ref: snap.ref, ride: snap.data() as RideDoc };
}

/**
 * 送迎のために確保した予約を削除します。
 * 譲渡などで持ち主が変わった予約や、別の用途の予約は削除しません。
 */
async function releaseRideReservation(rideId: string, ride: RideDoc, batch: FirebaseFirestore.WriteBatch) {
  if (!ride.reservation_id) return null;
  const ref = adminDb.collection('reservations').doc(ride.reservation_id);
  const snap = await ref.get();
  const r = snap.data();
  if (!snap.exists || r?.ride_id !== rideId || r?.user_id !== ride.assignee_uid) return null;
  batch.delete(ref);
  return ref.id;
}

async function profileName(uid: string) {
  const snap = await adminDb.collection('profiles').doc(uid).get();
  return (snap.data()?.name as string) || 'メンバー';
}

/** 送迎依頼を作成します（LINE / アプリ共通） */
export async function createRide(input: {
  groupId: string;
  kind: unknown;
  pickupAt: Date;
  pickupPlace?: string;
  destination?: string;
  note?: string;
  requester: RideRequester;
  source: 'line' | 'app';
}): Promise<RideView> {
  const kind = parseRideKind(input.kind);
  if (!kind) throw new HttpError(400, '「送り」か「迎え」を選択してください。');
  if (isNaN(input.pickupAt.getTime())) throw new HttpError(400, '送迎の日時が正しくありません。');
  if (input.pickupAt.getTime() < Date.now() - 10 * 60 * 1000) {
    throw new HttpError(400, '過去の日時は指定できません。');
  }
  const ref = ridesCol().doc();
  const doc: RideDoc = {
    group_id: input.groupId,
    kind,
    pickup_at: Timestamp.fromDate(input.pickupAt),
    pickup_place: clean(input.pickupPlace, RIDE_PLACE_MAX),
    destination: clean(input.destination, RIDE_PLACE_MAX),
    note: clean(input.note, 200),
    status: 'open',
    requester: {
      name: clean(input.requester.name, 40) || 'メンバー',
      uid: input.requester.uid || null,
      line_user_id: input.requester.line_user_id || null,
    },
    assignee_uid: null,
    assignee_name: '',
    vehicle_id: null,
    vehicle_name: '',
    reservation_id: null,
    source: input.source,
    created_at: FieldValue.serverTimestamp(),
    assigned_at: null,
  };
  await ref.set(doc);
  const view = serialize(ref.id, doc);
  await broadcastRide(
    input.groupId,
    view,
    doc.requester,
    { lead: `${view.requester_name}さんから「${RIDE_KIND_LABEL[kind]}」の依頼です。対応できる人は「引き受ける」を押してください。` },
    [doc.requester.uid]
  );
  return view;
}

/** 送迎のために確保する時間（送迎時刻の前後30分） */
export const RIDE_RESERVE_MARGIN_MS = 30 * 60 * 1000;
export const rideReserveRange = (pickupAt: Date) => ({
  start: new Date(pickupAt.getTime() - RIDE_RESERVE_MARGIN_MS),
  end: new Date(pickupAt.getTime() + RIDE_RESERVE_MARGIN_MS),
});

/** グループの車両（登録順） */
async function listGroupVehicles(groupId: string) {
  const snap = await adminDb.collection('vehicles').where('group_id', '==', groupId).get();
  return snap.docs
    .map((d) => ({ id: d.id, name: (d.data().name as string) || '車両', created: d.data().created_at?.toMillis?.() || 0 }))
    .sort((a, b) => a.created - b.created);
}

/**
 * 送迎を引き受けます（アサイン登録）。
 * 担当が決まった時点で、送迎時刻の前後30分を担当者の名義で自動的に予約します。
 * vehicleId を省略すると、登録順で最初に空いている車両を選びます（空きがなければ予約なしで担当のみ登録）。
 */
export async function assignRide(params: {
  rideId: string;
  uid: string;
  groupId: string;
  vehicleId?: string | null;
}): Promise<RideView & { reserve_note?: string }> {
  const { ref, ride } = await loadRide(params.rideId);
  if (ride.group_id !== params.groupId) throw new HttpError(403, '別のグループの送迎依頼です。');
  if (ride.status === 'cancelled') throw new HttpError(409, 'この送迎依頼は取り消されています。');
  if (ride.status === 'assigned') {
    throw new HttpError(409, ride.assignee_uid === params.uid ? 'すでにあなたが担当しています。' : `すでに${ride.assignee_name}さんが担当しています。`);
  }

  const name = await profileName(params.uid);
  const range = rideReserveRange(ride.pickup_at.toDate());

  // 車両の自動確保
  let vehicle: { id: string; name: string } | null = null;
  let reserveNote = '';
  if (params.vehicleId) {
    const chosen = await getGroupVehicle(params.vehicleId, params.groupId);
    if (findConflicts(await loadVehicleReservations(chosen.id), [range]).length > 0) {
      throw new HttpError(409, `${chosen.name}はその時間帯にすでに予約が入っています。別の車両を選んでください。`);
    }
    vehicle = chosen;
  } else {
    for (const v of await listGroupVehicles(params.groupId)) {
      if (findConflicts(await loadVehicleReservations(v.id), [range]).length === 0) {
        vehicle = { id: v.id, name: v.name };
        break;
      }
    }
    if (!vehicle) reserveNote = 'その時間に空いている車がないため、車の予約は確保していません。';
  }
  const reservationRef = vehicle ? adminDb.collection('reservations').doc() : null;

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.data() as RideDoc;
    if (current.status !== 'open') throw new HttpError(409, 'ほかのメンバーが先に引き受けました。');
    if (reservationRef && vehicle) {
      tx.set(reservationRef, {
        vehicle_id: vehicle.id,
        user_id: params.uid,
        start_time: Timestamp.fromDate(range.start),
        end_time: Timestamp.fromDate(range.end),
        invited_emails: [],
        destination: reservationPlace(ride),
        purpose: `${rideKindLabel(parseRideKind(ride.kind))}（${ride.requester?.name || 'メンバー'}さん）`,
        series_id: null,
        recurrence_text: null,
        ride_id: ref.id,
        created_at: FieldValue.serverTimestamp(),
      });
    }
    tx.update(ref, {
      status: 'assigned',
      assignee_uid: params.uid,
      assignee_name: name,
      vehicle_id: vehicle?.id || null,
      vehicle_name: vehicle?.name || '',
      reservation_id: reservationRef?.id || null,
      assigned_at: FieldValue.serverTimestamp(),
    });
  });

  const view = serialize(ref.id, {
    ...ride,
    status: 'assigned',
    assignee_uid: params.uid,
    assignee_name: name,
    vehicle_id: vehicle?.id || null,
    vehicle_name: vehicle?.name || '',
    reservation_id: reservationRef?.id || null,
  });
  await broadcastRide(
    params.groupId,
    view,
    ride.requester,
    {
      lead: vehicle
        ? `${name}さんが${rideKindLabel(view.kind)}を引き受けました。${vehicle.name}を送迎時刻の前後30分で予約しました。`
        : `${name}さんが${rideKindLabel(view.kind)}を引き受けました。${reserveNote}`,
    },
    [params.uid]
  );
  return { ...view, reserve_note: reserveNote || undefined };
}

/** 担当を辞退して、依頼を「募集中」に戻します（担当者のみ） */
export async function unassignRide(params: { rideId: string; uid: string }): Promise<RideView> {
  const { ref, ride } = await loadRide(params.rideId);
  if (ride.status !== 'assigned') throw new HttpError(409, 'この送迎依頼は担当者が決まっていません。');
  if (ride.assignee_uid !== params.uid) throw new HttpError(403, '担当者本人のみ辞退できます。');

  const batch = adminDb.batch();
  const releasedId = await releaseRideReservation(ref.id, ride, batch);
  batch.update(ref, {
    status: 'open',
    assignee_uid: null,
    assignee_name: '',
    vehicle_id: null,
    vehicle_name: '',
    reservation_id: null,
    assigned_at: null,
  });
  await batch.commit();
  if (releasedId) await cancelTransfersForReservations([releasedId]);

  const prevName = ride.assignee_name;
  const view = serialize(ref.id, { ...ride, status: 'open', assignee_uid: null, assignee_name: '', vehicle_id: null, vehicle_name: '', reservation_id: null });
  await broadcastRide(
    ride.group_id,
    view,
    ride.requester,
    {
      emoji: '🙏',
      title: `${rideKindLabel(view.kind)}の担当者を再募集しています`,
      accent: 'orange',
      lead: `${prevName}さんが担当を辞退しました。対応できる人は「引き受ける」を押してください。`,
    },
    [params.uid]
  );
  return view;
}

/**
 * 迎え場所を変更します（「迎え」の担当者のみ）。
 * 送迎のために確保した予約の行き先も合わせて更新し、依頼者・家族に知らせます。
 */
export async function changePickupPlace(params: { rideId: string; uid: string; groupId: string; pickupPlace: unknown }): Promise<RideView> {
  const place = clean(params.pickupPlace, RIDE_PLACE_MAX);
  const { ref } = await loadRide(params.rideId);

  const { ride, changed } = await adminDb.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data() as RideDoc;
    if (current.group_id !== params.groupId) throw new HttpError(403, '別のグループの送迎依頼です。');
    if (current.status === 'cancelled') throw new HttpError(409, 'この送迎依頼は取り消されています。');
    if (parseRideKind(current.kind) !== 'pickup') throw new HttpError(400, '場所を変更できるのは「迎え」の依頼だけです。');
    if (current.status !== 'assigned' || current.assignee_uid !== params.uid) {
      throw new HttpError(403, '迎え場所を変更できるのは、引き受けた担当者だけです。');
    }
    if (!place) throw new HttpError(400, '迎え場所を入力してください。');
    if (current.pickup_place === place) return { ride: current, changed: false };

    // 譲渡などで持ち主が変わった予約や、別の用途の予約は変更しない
    const reservationRef = current.reservation_id ? adminDb.collection('reservations').doc(current.reservation_id) : null;
    const reservation = reservationRef ? (await tx.get(reservationRef)).data() : null;
    const next = { ...current, pickup_place: place };
    if (reservationRef && reservation?.ride_id === ref.id && reservation?.user_id === params.uid) {
      tx.update(reservationRef, { destination: reservationPlace(next) });
    }
    tx.update(ref, { pickup_place: place });
    return { ride: current, changed: true };
  });

  const view = serialize(ref.id, { ...ride, pickup_place: place });
  if (changed) {
    await broadcastRide(
      ride.group_id,
      view,
      ride.requester,
      {
        emoji: '📍',
        title: '迎え場所が変更されました',
        accent: 'orange',
        lead: `${ride.assignee_name}さんが迎え場所を${ride.pickup_place ? `「${ride.pickup_place}」から` : ''}「${place}」に変更しました。`,
      },
      [params.uid]
    );
  }
  return view;
}

/**
 * 送迎依頼を取り消します（依頼した本人のみ）。
 * アプリからの依頼はアカウント、LINE からの依頼は LINE のユーザー ID でも本人確認します。
 */
export async function cancelRide(params: { rideId: string; groupId: string } & RideActor) {
  const { ref, ride } = await loadRide(params.rideId);
  if (ride.group_id !== params.groupId) throw new HttpError(403, '別のグループの送迎依頼です。');
  if (!isRequester(ride.requester, params)) {
    throw new HttpError(
      403,
      ride.assignee_uid && ride.assignee_uid === params.uid
        ? '依頼を取り消せるのは依頼した本人だけです。担当をやめる場合は「担当を辞退」を選んでください。'
        : '依頼を取り消せるのは依頼した本人だけです。'
    );
  }
  if (ride.status === 'cancelled') throw new HttpError(409, 'この送迎依頼はすでに取り消されています。');

  const batch = adminDb.batch();
  const releasedId = await releaseRideReservation(ref.id, ride, batch);
  batch.update(ref, { status: 'cancelled', cancelled_at: FieldValue.serverTimestamp() });
  await batch.commit();
  if (releasedId) await cancelTransfersForReservations([releasedId]);

  const view = serialize(ref.id, { ...ride, status: 'cancelled' });
  await broadcastRide(ride.group_id, view, ride.requester, { lead: `${view.requester_name}さんが依頼を取り消しました。` }, [params.uid]);
  return view;
}

export interface RideListItem extends RideView {
  /** 見ている人が依頼した本人か（取り消しできるか） */
  can_cancel: boolean;
  /** 見ている人が担当者か */
  is_assignee: boolean;
}

/** グループの送迎依頼一覧（取り消し済みを除く、送迎時刻の6時間後まで表示） */
export async function listRides(groupId: string, viewer: RideActor = {}): Promise<RideListItem[]> {
  const snap = await ridesCol().where('group_id', '==', groupId).get();
  const cutoff = Date.now() - KEEP_AFTER_MS;
  return snap.docs
    .map((d) => {
      const ride = d.data() as RideDoc;
      return {
        ...serialize(d.id, ride),
        can_cancel: isRequester(ride.requester, viewer),
        is_assignee: !!ride.assignee_uid && ride.assignee_uid === viewer.uid,
      };
    })
    .filter((r) => r.status !== 'cancelled' && new Date(r.pickup_at).getTime() >= cutoff)
    .sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));
}

/** LINE のグループ ID から、連携されているアプリのグループを探します */
export async function findGroupByLineGroupId(lineGroupId: string) {
  const snap = await adminDb.collection('groups').where('line_group_id', '==', lineGroupId).limit(1).get();
  if (snap.empty) return null;
  return { id: snap.docs[0].id, ...(snap.docs[0].data() as Record<string, any>) };
}

/**
 * 文中の「送り」「迎え」を見つけて種別を判定し、その語を除いた残りを返します。
 * 例:「迎え 駅」→ 迎え・「駅」、「駅まで迎えに来てほしい」→ 迎え・「駅」
 * どちらも書かれていない、または両方書かれている場合は kind を null にします（送り・迎えを選んでもらう）。
 */
export function extractRideKind(text: string): { kind: RideKind | null; rest: string } {
  const tail = '(?:に(?:来て|きて|行って|いって))?(?:ほしい|欲しい|ください|下さい)?(?:です)?(?:を?お願い(?:します)?)?';
  const pickup = new RegExp(`(?:まで|[のにへ])?(?<!出)お?迎え${tail}`);
  const dropoff = new RegExp(`(?:まで|[のにへ])?(?<!見)お?送(?:り|って)${tail}`);
  const isPickup = pickup.test(text);
  if (isPickup === dropoff.test(text)) return { kind: null, rest: text.trim() };
  const rest = text.replace(isPickup ? pickup : dropoff, ' ').replace(/[（(]\s*[）)]/g, ' ').replace(/\s+/g, ' ').trim();
  return { kind: isPickup ? 'pickup' : 'dropoff', rest };
}

/** LINE の文に書かれた場所を、種別に合わせて迎え場所・送り先に振り分けます（長い文はメモ扱い） */
export function placesFromText(kind: RideKind, text = ''): { pickupPlace?: string; destination?: string; note?: string } {
  const body = text.trim();
  if (!body) return {};
  if (body.length > RIDE_PLACE_MAX) return { note: body };
  const strip = (s: string) => s.replace(/(?:まで|へ)$/, '').trim();
  const m = body.match(/^(.+?)から(?:[\s、]*(.+))?$/);
  if (m) return { pickupPlace: m[1].trim(), destination: strip(m[2] || '') };
  return kind === 'pickup' ? { pickupPlace: strip(body) } : { destination: strip(body) };
}

/**
 * 「送迎 迎え 12/20 15:00 駅」「送迎依頼 12月20日 15時 塾」のような文から種別・日時・場所を取り出します（JST）。
 * 日付を省略した場合は今日（時刻を過ぎていれば明日）とみなします。
 */
export function parseRideText(text: string, now = new Date()): { pickupAt: Date; note: string; kind: RideKind | null } | null {
  const { kind, rest: body } = extractRideKind(
    text
    .replace(/[０-９：／]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/^\s*送迎(依頼)?(お願い(します)?)?\s*/, '')
  );
  // 日時は文中のどこに書いてもよい（例:「送迎 駅まで 15:00」「送迎 12/20 15時 駅」）
  const m = body.match(
    /(?:(今日|明日|あした|あさって)|(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?)?\s*(?:\([^)]*\)|（[^）]*）)?\s*(\d{1,2})\s*(?::|時)\s*(\d{1,2}|半)?\s*分?/
  );
  if (!m || m.index === undefined) return null;
  const [matched, rel, mon, day, hh, mm] = m;
  const rest = `${body.slice(0, m.index)} ${body.slice(m.index + matched.length)}`;
  const hour = Number(hh);
  const minute = mm === '半' ? 30 : Number(mm || 0);
  if (hour > 23 || minute > 59) return null;

  const today = toJstYmd(now);
  const [y] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hm = `${pad(hour)}:${pad(minute)}`;
  const at = (ymd: string) => new Date(`${ymd}T${hm}:00+09:00`);
  const addDays = (n: number) => toJstYmd(new Date(at(today).getTime() + n * 86400000));

  let pickupAt: Date;
  if (mon && day) {
    let candidate = at(`${y}-${pad(Number(mon))}-${pad(Number(day))}`);
    if (isNaN(candidate.getTime())) return null;
    // すでに過ぎた日付なら来年とみなす
    if (candidate.getTime() < now.getTime() - 24 * 3600 * 1000) candidate = at(`${y + 1}-${pad(Number(mon))}-${pad(Number(day))}`);
    pickupAt = candidate;
  } else if (rel) {
    pickupAt = at(addDays(rel === '今日' ? 0 : rel === 'あさって' ? 2 : 1));
  } else {
    pickupAt = at(today);
    if (pickupAt.getTime() < now.getTime()) pickupAt = at(addDays(1));
  }
  return { pickupAt, kind, note: rest.replace(/\s+/g, ' ').replace(/^[\s、,。]+|[\s、,。]+$/g, '').trim() };
}
