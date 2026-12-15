import { NextRequest, NextResponse } from 'next/server';
import { adminDb, FieldValue } from '@/lib/firebase-admin';
import { HttpError } from '@/lib/server/auth';
import { replyLine, textMessage, verifyLineSignature, openAppAction, buttonsMessage, getLineGroupMemberName, openAppNoticeAction } from '@/lib/server/line';
import { noticesToCarousel, renderNotice, normalizeStyle, type Notice } from '@/lib/server/line-cards';
import {
  assignRide,
  cancelRide,
  createRide,
  describeRideTime,
  extractRideKind,
  findGroupByLineGroupId,
  listRides,
  parseRideText,
  placesFromText,
  rideNotice,
  rideNoticeFor,
  unassignRide,
} from '@/lib/server/rides';
import { parseRideKind, RIDE_KIND_LABEL, rideKindLabel, type RideKind } from '@/lib/rides';
import { toJstYmd, toJstHm } from '@/lib/datetime';
import { findGroupByLineMember, rideFormUrl } from '@/lib/server/liff';
import { findProfileByLineUserId, upcomingReservationsText } from '@/lib/server/notifications';
import { listTransfers, respondTransfer } from '@/lib/server/transfers';
import { formatJstRange } from '@/lib/datetime';

export const dynamic = 'force-dynamic';

const HELP_TEXT = [
  '📖 使い方',
  '・アプリの「設定・管理」→「LINE 連携」で表示される6桁のコードを送信すると連携できます。',
  '・「予約」… 今後の自分の予約を表示',
  '・「譲渡」… 回答待ちの譲渡依頼を表示',
  '・「解除」… LINE 連携を解除',
  '・「送迎 迎え 12/20 15:00 駅」「送迎 送り 明日 8時 学校」… 家族に送迎を依頼（「送迎」と送ると送り・迎えと日時を選べます）',
  '・「送迎一覧」… 募集中・担当決定済みの送迎を表示',
].join('\n');

/**
 * LINE 公式アカウントの Webhook
 * LINE Developers コンソールの Webhook URL に https://<ドメイン>/api/line/webhook を設定してください。
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyLineSignature(rawBody, request.headers.get('x-line-signature'))) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'invalid body' }, { status: 400 });
  }

  for (const event of payload.events || []) {
    try {
      await handleEvent(event);
    } catch (e) {
      console.error('LINE Webhook イベント処理エラー:', e);
    }
  }
  // LINE プラットフォームには常に 200 を返す
  return NextResponse.json({ ok: true });
}

async function handleEvent(event: any) {
  // 家族のグループ LINE（グループ / 複数人トーク）からのイベント
  if (event.source?.type === 'group' || event.source?.type === 'room') {
    await handleGroupEvent(event);
    return;
  }

  const lineUserId: string | undefined = event.source?.userId;
  const replyToken: string = event.replyToken;
  if (!lineUserId) return;

  switch (event.type) {
    case 'follow':
      await replyLine(replyToken, [
        textMessage('友だち追加ありがとうございます！🚗\nファミリーカーシェアの通知をお届けします。\n\nアプリの「設定・管理」→「LINE 連携」で表示される6桁のコードをこのトークに送信して、アカウントを連携してください。'),
      ]);
      return;

    case 'unfollow': {
      const profile = await findProfileByLineUserId(lineUserId);
      if (profile) await adminDb.collection('profiles').doc(profile.uid).update({ line_user_id: FieldValue.delete() });
      return;
    }

    case 'message':
      if (event.message?.type === 'text') await handleText(lineUserId, replyToken, String(event.message.text).trim());
      return;

    case 'postback':
      await handlePostback(lineUserId, replyToken, String(event.postback?.data || ''), event.postback?.params?.datetime);
      return;
  }
}

async function handleText(lineUserId: string, replyToken: string, text: string) {
  // 連携コード（6桁の数字）
  const normalized = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\s/g, '');
  if (/^\d{6}$/.test(normalized)) {
    await linkAccount(lineUserId, replyToken, normalized);
    return;
  }

  const profile = await findProfileByLineUserId(lineUserId);

  // アプリ未連携の家族でも、連携済みの家族グループ LINE のメンバーなら送迎は使える（リッチメニューの「送迎一覧」など）
  if (!profile && /^送迎/.test(text)) {
    const groupId = await findGroupByLineMember(lineUserId).catch(async (e) => {
      if (e instanceof HttpError) await replyLine(replyToken, [textMessage(`⚠️ ${e.message}`)]);
      return e instanceof HttpError ? 'error' : null;
    });
    if (groupId === 'error') return;
    if (groupId) {
      const group = { id: groupId, ...((await adminDb.collection('groups').doc(groupId).get()).data() || {}) };
      await handleRideCommand({ text, replyToken, group, lineUserId, inGroup: false, profile: null });
      return;
    }
  }

  if (!profile) {
    await replyLine(replyToken, [textMessage('まだアカウントが連携されていません。\nアプリの「設定・管理」→「LINE 連携」で表示される6桁のコードを送信してください。')]);
    return;
  }

  if (/^送迎/.test(text)) {
    const group = profile.group_id ? { id: profile.group_id as string, ...((await adminDb.collection('groups').doc(profile.group_id).get()).data() || {}) } : null;
    if (!group) {
      await replyLine(replyToken, [textMessage('グループに所属していないため、送迎を依頼できません。')]);
      return;
    }
    await handleRideCommand({ text, replyToken, group, lineUserId, inGroup: false, profile });
    return;
  }

  if (/予約|予定/.test(text)) {
    await replyLine(replyToken, [textMessage(await upcomingReservationsText(profile.uid))]);
  } else if (/譲渡|依頼/.test(text)) {
    await replyPendingTransfers(profile.uid, replyToken);
  } else if (/解除/.test(text)) {
    await adminDb.collection('profiles').doc(profile.uid).update({ line_user_id: FieldValue.delete() });
    await replyLine(replyToken, [textMessage('LINE 連携を解除しました。再度連携する場合はアプリで新しいコードを発行してください。')]);
  } else {
    await replyLine(replyToken, [textMessage(HELP_TEXT)]);
  }
}

async function linkAccount(lineUserId: string, replyToken: string, code: string) {
  const codeRef = adminDb.collection('line_link_codes').doc(code);
  const snap = await codeRef.get();
  if (!snap.exists || snap.data()!.expires_at.toMillis() < Date.now()) {
    await replyLine(replyToken, [textMessage('連携コードが見つからないか、有効期限が切れています。アプリで新しいコードを発行してください。')]);
    return;
  }
  const uid: string = snap.data()!.uid;

  // 同じ LINE アカウントが別のユーザーに連携されていれば解除（1 LINE アカウント = 1 ユーザー）
  const others = await adminDb.collection('profiles').where('line_user_id', '==', lineUserId).get();
  await Promise.all(others.docs.filter((d) => d.id !== uid).map((d) => d.ref.update({ line_user_id: FieldValue.delete() })));

  await adminDb.collection('profiles').doc(uid).set(
    { line_user_id: lineUserId, line_linked_at: FieldValue.serverTimestamp() },
    { merge: true }
  );
  await codeRef.delete();

  const profileSnap = await adminDb.collection('profiles').doc(uid).get();
  const name = profileSnap.data()?.name || 'ユーザー';
  await replyLine(replyToken, [
    textMessage(`✅ ${name}さんのアカウントと連携しました！\n今後、新規予約・予約リマインド・譲渡依頼などをこのトークでお知らせします。\n\n${HELP_TEXT}`),
  ]);
}

async function replyPendingTransfers(uid: string, replyToken: string) {
  const { incoming } = await listTransfers(uid);
  const pending = incoming.filter((t) => t.status === 'pending').slice(0, 4);
  if (pending.length === 0) {
    await replyLine(replyToken, [textMessage('📭 回答待ちの譲渡依頼はありません。')]);
    return;
  }
  await replyLine(
    replyToken,
    pending.map((t) =>
      buttonsMessage({
        altText: `${t.from_user_name}さんからの譲渡${t.type === 'request' ? '依頼' : '申し出'}`,
        text: `${t.from_user_name}さんからの${t.type === 'request' ? '譲渡依頼' : '譲渡の申し出'}\n${t.vehicle_name} ${formatJstRange(t.start_time, t.end_time)}${t.message ? `\n「${t.message}」` : ''}`,
        actions: [
          { type: 'postback', label: '承諾する', data: `action=transfer_accept&id=${t.id}`, displayText: '承諾します' },
          { type: 'postback', label: 'お断りする', data: `action=transfer_decline&id=${t.id}`, displayText: 'お断りします' },
          ...openAppAction(),
        ],
      })
    )
  );
}

async function handlePostback(lineUserId: string, replyToken: string, data: string, datetime?: string) {
  const params = new URLSearchParams(data);
  const action = params.get('action');
  const id = params.get('id') || '';
  if (action?.startsWith('ride_')) {
    const profile = await findProfileByLineUserId(lineUserId);
    // アプリ未連携の家族でも、依頼と自分の依頼の取り消しはできる（引き受け・辞退は連携済みのメンバーのみ）
    let groupId = (profile?.group_id as string | undefined) || null;
    if (!profile) {
      try {
        groupId = await findGroupByLineMember(lineUserId);
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        await replyLine(replyToken, [textMessage(`⚠️ ${e.message}`)]);
        return;
      }
    }
    const group = groupId ? { id: groupId, ...((await adminDb.collection('groups').doc(groupId).get()).data() || {}) } : null;
    if (!group) {
      await replyLine(replyToken, [textMessage('アカウントが連携されていないため、この操作はできません。')]);
      return;
    }
    await handleRidePostback({
      action,
      id,
      datetime: datetime || params.get('at') || undefined,
      kind: parseRideKind(params.get('kind')),
      note: params.get('note') || undefined,
      replyToken,
      group,
      lineUserId,
      inGroup: false,
    });
    return;
  }
  if (action !== 'transfer_accept' && action !== 'transfer_decline') return;

  const profile = await findProfileByLineUserId(lineUserId);
  if (!profile) {
    await replyLine(replyToken, [textMessage('アカウントが連携されていないため、この操作はできません。')]);
    return;
  }

  try {
    const accept = action === 'transfer_accept';
    await respondTransfer(profile.uid, id, accept);
    await replyLine(replyToken, [
      textMessage(accept ? '✅ 譲渡を承諾しました。手続きが完了し、相手にも通知しました。' : '🙅 譲渡をお断りしました。相手に通知しました。'),
    ]);
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : '処理中にエラーが発生しました。アプリから操作してください。';
    await replyLine(replyToken, [textMessage(`⚠️ ${msg}`)]);
  }
}

// ---------------------------------------------------------------------------
// 家族のグループ LINE
// ---------------------------------------------------------------------------

type GroupDoc = { id: string; [key: string]: any };

const GROUP_HELP: Notice = {
  emoji: '📖',
  title: 'グループでの使い方',
  accent: 'blue',
  rows: [
    ['迎え', '「送迎 迎え 12/20 15:00 駅」で依頼'],
    ['送り', '「送迎 送り 明日 8時 学校」で依頼'],
    ['日時を選ぶ', '「送迎」または「送迎 駅」で日時選択ボタン'],
    ['送迎一覧', '募集中・担当決定済みの送迎'],
    ['ヘルプ', 'この使い方を表示'],
  ],
  note: '予約・リマインド・譲渡などの通知もこのグループに届きます。引き受け・承諾ボタンは、アプリで LINE 連携したメンバーが押せます。',
};

const linkInstruction = (): Notice => ({
  emoji: '🚗',
  title: 'ファミリーカーシェアです',
  accent: 'blue',
  lead: 'このグループを家族の車共有グループと連携すると、予約や送迎依頼の通知がここに届きます。',
  rows: [['連携方法', 'アプリの「設定・管理」→「家族のグループ LINE」に表示される「連携 ABC123」をこのグループに送信']],
  actions: openAppNoticeAction('アプリを開く', '/login'),
});

const replyNotice = (replyToken: string, notice: Notice, group?: GroupDoc | null) =>
  replyLine(replyToken, renderNotice(notice, normalizeStyle(group?.line_message_style)));

async function handleGroupEvent(event: any) {
  const lineGroupId: string = event.source.groupId || event.source.roomId;
  const lineUserId: string | undefined = event.source.userId;
  const replyToken: string = event.replyToken;
  if (!lineGroupId) return;

  if (event.type === 'join') {
    await replyNotice(replyToken, linkInstruction());
    return;
  }
  if (event.type === 'leave') {
    const group = await findGroupByLineGroupId(lineGroupId);
    if (group) await adminDb.collection('groups').doc(group.id).update({ line_group_id: FieldValue.delete() });
    return;
  }

  if (event.type === 'message' && event.message?.type === 'text') {
    const text = String(event.message.text).trim().replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

    // グループ連携: 「連携 ABC123」（ABC123 はアプリのグループ招待コード）
    const linkMatch = text.match(/^(?:グループ)?連携\s*([A-Za-z0-9]{6})$/);
    if (linkMatch) {
      await linkGroup(lineGroupId, linkMatch[1].toUpperCase(), replyToken);
      return;
    }

    // それ以外のコマンドは連携済みのグループのみ。家族の会話には反応しない
    const isHelp = /^(ヘルプ|使い方|help)[?？!！。]?$/i.test(text);
    const isCommand = isHelp || /^送迎/.test(text);
    if (!isCommand) return;
    const group = await findGroupByLineGroupId(lineGroupId);
    if (!group) {
      await replyNotice(replyToken, linkInstruction());
      return;
    }
    if (isHelp) {
      await replyNotice(replyToken, GROUP_HELP, group);
      return;
    }
    const profile = lineUserId ? await findProfileByLineUserId(lineUserId) : null;
    await handleRideCommand({ text, replyToken, group, lineUserId, lineGroupId, inGroup: true, profile });
    return;
  }

  if (event.type === 'postback' && lineUserId) {
    const params = new URLSearchParams(String(event.postback?.data || ''));
    const action = params.get('action') || '';
    const id = params.get('id') || '';
    if (action.startsWith('transfer_')) {
      // 譲渡の承諾・お断り（回答者本人のみ。本人確認は LINE 連携で行う）
      await handlePostback(lineUserId, replyToken, String(event.postback?.data || ''));
      return;
    }
    if (!action.startsWith('ride_')) return;
    const group = await findGroupByLineGroupId(lineGroupId);
    if (!group) {
      await replyNotice(replyToken, linkInstruction());
      return;
    }
    await handleRidePostback({
      action,
      id,
      datetime: event.postback?.params?.datetime || params.get('at') || undefined,
      kind: parseRideKind(params.get('kind')),
      note: params.get('note') || undefined,
      replyToken,
      group,
      lineUserId,
      lineGroupId,
      inGroup: true,
    });
  }
}

async function linkGroup(lineGroupId: string, inviteCode: string, replyToken: string) {
  const snap = await adminDb.collection('groups').where('invite_code', '==', inviteCode).limit(1).get();
  if (snap.empty) {
    await replyLine(replyToken, [textMessage('⚠️ 連携コードが見つかりません。アプリの「設定・管理」→「家族のグループ LINE」に表示されている文言をそのまま送信してください。')]);
    return;
  }
  const groupDoc = snap.docs[0];
  const current = groupDoc.data().line_group_id as string | undefined;
  if (current === lineGroupId) {
    await replyLine(replyToken, [textMessage('✅ このグループはすでに連携済みです。')]);
    return;
  }
  if (current) {
    // 招待コードを知っているだけで通知先を乗っ取られないよう、既存の連携は上書きしない
    await replyLine(replyToken, [
      textMessage('⚠️ この家族グループはすでに別の LINE グループと連携しています。\n切り替える場合は、アプリの「設定・管理」→「家族のグループ LINE」で連携を解除してから、もう一度送信してください。'),
    ]);
    return;
  }
  // 同じ LINE グループが別のグループに連携されていれば解除（1 LINE グループ = 1 家族グループ）
  const others = await adminDb.collection('groups').where('line_group_id', '==', lineGroupId).get();
  await Promise.all(others.docs.filter((d) => d.id !== groupDoc.id).map((d) => d.ref.update({ line_group_id: FieldValue.delete() })));
  await groupDoc.ref.update({ line_group_id: lineGroupId, line_group_linked_at: FieldValue.serverTimestamp() });

  const group = { id: groupDoc.id, ...groupDoc.data() };
  await replyNotice(
    replyToken,
    {
      ...GROUP_HELP,
      emoji: '✅',
      title: `「${groupDoc.data().name || 'ファミリー'}」と連携しました`,
      accent: 'green',
      lead: 'これからは予約・リマインド・譲渡・送迎依頼の通知がこのグループにも届きます。',
      note: rideFormUrl(groupDoc.id)
        ? 'このカードを長押しして「アナウンス」に設定すると、トーク上部に固定され、いつでも「入力画面で依頼する」から送迎を依頼できます。'
        : GROUP_HELP.note,
      actions: rideFormUrl(groupDoc.id) ? [{ label: '入力画面で依頼する', uri: rideFormUrl(groupDoc.id), primary: true }] : [],
    },
    group
  );
}

/** 「明日 駅」「12/20 塾」から日にち（YYYY-MM-DD）と残りの場所を分けます（時刻がない場合用） */
function splitDayWord(text: string): { place: string; ymd?: string } {
  const normalized = text.replace(/[０-９／]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const m = normalized.match(/(今日|明日|あした|あさって)|(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/);
  if (!m || m.index === undefined) return { place: text };
  const today = toJstYmd(new Date());
  const pad = (n: number) => String(n).padStart(2, '0');
  let ymd: string;
  if (m[1]) {
    const days = m[1] === '今日' ? 0 : m[1] === 'あさって' ? 2 : 1;
    ymd = toJstYmd(new Date(Date.now() + days * 86400000));
  } else {
    const y = Number(today.slice(0, 4));
    ymd = `${y}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
    if (ymd < today) ymd = `${y + 1}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
  }
  const place = `${normalized.slice(0, m.index)} ${normalized.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim();
  return { place, ymd };
}

// postback の data は 300 文字まで（URL エンコード後）のため、ボタンに付ける場所・メモは 25 文字に制限
const MEMO_MAX = 25;
const MEMO_CUT_NOTE = `ボタンから依頼できる場所・メモは${MEMO_MAX}文字までです。長い場合は「送迎 迎え 12/20 15:00 …」のように、送り・迎えも一緒に書いて送ってください。`;

/** ボタンに付けられる長さに切り詰めます（絵文字の途中で切ると URL エンコードできないため、文字単位で数える） */
const toMemo = (text: string) => {
  let memo = '';
  for (const c of Array.from(text.trim()).slice(0, MEMO_MAX)) {
    if (encodeURIComponent(memo + c).length > MEMO_MAX * 9) break;
    memo += c;
  }
  return memo;
};

const rideNewData = (kind: RideKind, memo: string, at?: string) =>
  `action=ride_new&kind=${kind}${at ? `&at=${at}` : ''}${memo ? `&note=${encodeURIComponent(memo)}` : ''}`;

const RIDE_KINDS: RideKind[] = ['dropoff', 'pickup'];

/** 日時を選んで送迎を依頼するカード（place を渡すと、選んだ日時にその場所・メモを付けて依頼） */
function ridePickerNotice(p: { kind: RideKind | null; place: string; groupId?: string; initialYmd?: string }): Notice {
  const formUrl = rideFormUrl(p.groupId);
  const memo = toMemo(p.place);
  const now = new Date();
  const next = new Date(Math.ceil(now.getTime() / 3600000) * 3600000);
  const fmt = (d: Date) => `${toJstYmd(d)}T${toJstHm(d)}`;
  // 「送迎 明日 駅」のように日にちだけ書かれていれば、その日の 9:00（今日なら次の正時）を初期値にする
  const initial = p.initialYmd && p.initialYmd > toJstYmd(now) ? `${p.initialYmd}T09:00` : fmt(next);
  const word = rideKindLabel(p.kind);
  return {
    emoji: '🙋',
    title: `${word}を依頼する`,
    accent: 'teal',
    lead: memo
      ? `「${memo}」の${word}ですね。下のボタンから${p.kind ? '' : '送り・迎えと'}日時を選んでください。`
      : formUrl
        ? '「入力画面で依頼する」から送り・迎えと日時、場所を入力してください。'
        : `下のボタンから${p.kind ? '' : '送り・迎えと'}日時を選んでください。`,
    rows: memo
      ? [['場所・メモ', memo]]
      : [
          ['迎えの例', '「送迎 迎え 12/20 15:00 駅」'],
          ['送りの例', '「送迎 送り 明日 7時半 学校」'],
          ['場所だけ', '「送迎 駅」と送ってから日時を選ぶ'],
        ],
    ...(memo.length < p.place.trim().length ? { note: MEMO_CUT_NOTE } : {}),
    actions: [
      // LINE の中で開く入力画面（送り・迎え、日時、場所、メモをまとめて入力）
      ...(formUrl && !memo ? [{ label: '入力画面で依頼する', uri: formUrl, primary: true }] : []),
      ...(p.kind ? [p.kind] : RIDE_KINDS).map((kind) => ({
        label: `${RIDE_KIND_LABEL[kind]}の日時を選ぶ`,
        data: rideNewData(kind, memo),
        datetime: { initial, min: fmt(now), max: fmt(new Date(now.getTime() + 180 * 86400000)) },
        primary: !formUrl || !!memo,
      })),
    ],
  };
}

/** 日時は決まっているが種別がない依頼に、送り・迎えを選んでもらうカード */
function rideKindNotice(pickupAt: Date, text = ''): Notice {
  const memo = toMemo(text);
  const at = `${toJstYmd(pickupAt)}T${toJstHm(pickupAt)}`;
  return {
    emoji: '🙋',
    title: '送り・迎えのどちらですか？',
    accent: 'teal',
    lead: '選ぶと、家族に依頼を送ります。',
    rows: [['日時', describeRideTime(pickupAt)], ...(memo ? ([['場所・メモ', memo]] as [string, string][]) : [])],
    ...(memo.length < text.trim().length ? { note: MEMO_CUT_NOTE } : {}),
    actions: RIDE_KINDS.map((kind) => ({
      label: `${RIDE_KIND_LABEL[kind]}を依頼する`,
      data: rideNewData(kind, memo, at),
      displayText: `${RIDE_KIND_LABEL[kind]}を依頼します`,
      primary: true,
    })),
  };
}

async function requesterOf(lineUserId: string | undefined, lineGroupId: string | undefined, group: GroupDoc, profile: any) {
  if (profile && profile.group_id === group.id) return { name: profile.name || 'メンバー', uid: profile.uid, line_user_id: lineUserId || null };
  const name = lineUserId && lineGroupId ? await getLineGroupMemberName(lineGroupId, lineUserId, lineGroupId.startsWith('R') ? 'room' : 'group') : null;
  return { name: name || 'メンバー', uid: null, line_user_id: lineUserId || null };
}

async function handleRideCommand(p: {
  text: string;
  replyToken: string;
  group: GroupDoc;
  lineUserId?: string;
  lineGroupId?: string;
  inGroup: boolean;
  profile: any;
}) {
  const { text, replyToken, group } = p;
  const style = normalizeStyle(p.inGroup ? group.line_message_style : p.profile?.line_message_style);

  if (/^送迎(一覧|状況|リスト)/.test(text)) {
    const rides = (await listRides(group.id, { uid: p.profile?.uid, lineUserId: p.lineUserId })).filter((r) => new Date(r.pickup_at).getTime() > Date.now() - 3600000).slice(0, 10);
    if (rides.length === 0) {
      await replyLine(replyToken, [textMessage('📭 予定されている送迎依頼はありません。\n「送迎 迎え 12/20 15:00 駅」のように送ると依頼できます。')]);
      return;
    }
    // グループのカードは全員が見るため全ボタン付き、1対1トークでは本人が操作できるボタンだけを付ける
    const notices = rides.map((r) => (p.inGroup ? rideNotice(r) : rideNoticeFor(r)));
    await replyLine(
      replyToken,
      style === 'text' ? notices.slice(0, 2).flatMap((n) => renderNotice(n, 'text')) : [noticesToCarousel(notices, `送迎依頼 ${rides.length}件`)]
    );
    return;
  }

  const parsed = parseRideText(text);
  if (!parsed) {
    // グループでは「送迎ありがとう」などの会話に反応しないよう、
    // 「送迎」だけ、または「送迎 駅まで」のように空白で区切った場所付きのときだけ案内する
    const isBareCommand = /^送迎(を?依頼)?(お願い(します)?)?[!！。]?$/.test(text);
    const placeMatch = text.match(/^送迎(?:を?依頼)?(?:お願い(?:します)?)?[\s　]+(.+)$/);
    // 「送迎 ありがとう」「送迎 してくれる？」のような会話は場所とみなさない
    const looksLikeChat = !!placeMatch && (/[?？]$/.test(text) || /ありがと|了解|りょ|よろしく|おつかれ|お疲れ|ごめん|すみません/.test(placeMatch[1]) || placeMatch[1].length > 30);
    if (p.inGroup && !isBareCommand && (!placeMatch || looksLikeChat)) return;
    const { kind, rest } = extractRideKind(looksLikeChat ? '' : placeMatch?.[1].trim() || '');
    const { place, ymd } = splitDayWord(rest);
    await replyLine(replyToken, renderNotice(ridePickerNotice({ kind, place, groupId: group.id, initialYmd: ymd }), style));
    return;
  }
  if (!parsed.kind) {
    await replyLine(replyToken, renderNotice(rideKindNotice(parsed.pickupAt, parsed.note), style));
    return;
  }
  await createRideFromLine({ ...p, kind: parsed.kind, pickupAt: parsed.pickupAt, note: parsed.note });
}

async function createRideFromLine(p: {
  replyToken: string;
  group: GroupDoc;
  lineUserId?: string;
  lineGroupId?: string;
  inGroup: boolean;
  profile: any;
  kind: RideKind;
  pickupAt: Date;
  note?: string;
}) {
  try {
    const requester = await requesterOf(p.lineUserId, p.lineGroupId, p.group, p.profile);
    await createRide({ groupId: p.group.id, kind: p.kind, pickupAt: p.pickupAt, ...placesFromText(p.kind, p.note), requester, source: 'line' });
    // グループには作成時のカードがプッシュで届くため、個別トークのときだけ返信する
    if (!p.inGroup) await replyLine(p.replyToken, [textMessage(`✅ 「${RIDE_KIND_LABEL[p.kind]}」の依頼を家族に送信しました。担当が決まったらお知らせします。`)]);
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : '送迎依頼の作成に失敗しました。';
    await replyLine(p.replyToken, [textMessage(`⚠️ ${msg}`)]);
  }
}

async function handleRidePostback(p: {
  action: string;
  id: string;
  datetime?: string;
  kind: RideKind | null;
  /** 日時選択カードに付けた場所・メモ */
  note?: string;
  replyToken: string;
  group: GroupDoc;
  lineUserId?: string;
  lineGroupId?: string;
  inGroup: boolean;
}) {
  const profile = p.lineUserId ? await findProfileByLineUserId(p.lineUserId) : null;
  const member = profile && profile.group_id === p.group.id ? profile : null;

  try {
    switch (p.action) {
      case 'ride_new': {
        if (!p.datetime) return;
        // LINE の日時選択はタイムゾーンなし（日本時間）で届く
        const pickupAt = new Date(`${p.datetime}:00+09:00`);
        if (!p.kind) {
          // 以前のカード（アナウンスに固定したものなど）には種別がないため、ここで選んでもらう
          const style = normalizeStyle(p.inGroup ? p.group.line_message_style : profile?.line_message_style);
          await replyLine(p.replyToken, renderNotice(rideKindNotice(pickupAt, p.note), style));
          return;
        }
        await createRideFromLine({ ...p, kind: p.kind, profile, pickupAt, note: p.note });
        return;
      }
      case 'ride_assign':
        if (!member) throw new HttpError(403, '引き受けるには、アプリの「設定・管理」→「LINE 連携」で LINE とアカウントを連携してください。');
        {
          const assigned = await assignRide({ rideId: p.id, uid: member.uid, groupId: p.group.id });
          if (!p.inGroup) {
            const word = rideKindLabel(assigned.kind);
            await replyLine(p.replyToken, [
              textMessage(
                (assigned.vehicle_name
                  ? `✅ ${word}を引き受けました。${assigned.vehicle_name}を送迎時刻の前後30分で予約しました。`
                  : `✅ ${word}を引き受けました。${assigned.reserve_note || ''}`) +
                  (assigned.kind === 'pickup' ? '\n迎え場所は、アプリの「送迎依頼」から変更できます。' : '')
              ),
            ]);
          }
        }
        return;
      case 'ride_unassign':
        if (!member) throw new HttpError(403, 'アカウントが連携されていないため、この操作はできません。');
        await unassignRide({ rideId: p.id, uid: member.uid });
        if (!p.inGroup) await replyLine(p.replyToken, [textMessage('担当を辞退しました。家族に再募集をお知らせしました。')]);
        return;
      case 'ride_cancel': {
        // 依頼した本人かどうかは cancelRide で検証する
        await cancelRide({ rideId: p.id, groupId: p.group.id, uid: member?.uid || null, lineUserId: p.lineUserId });
        if (!p.inGroup) await replyLine(p.replyToken, [textMessage('送迎依頼を取り消しました。')]);
        return;
      }
    }
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : '処理中にエラーが発生しました。アプリから操作してください。';
    await replyLine(p.replyToken, [textMessage(`⚠️ ${msg}`)]);
  }
}
