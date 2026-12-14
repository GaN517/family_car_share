import type { LineMessage } from './line';

/**
 * LINE 通知の共通フォーマット。
 * 1つの Notice から「カード（Flex Message）」と「プレーンテキスト」の両方を生成できるため、
 * 送信先（ユーザー / グループ）ごとの表示形式設定に合わせて出し分けます。
 */

export type MessageStyle = 'card' | 'text';
export type NoticeAccent = 'blue' | 'green' | 'orange' | 'red' | 'violet' | 'gray' | 'teal';

export interface NoticeAction {
  label: string;
  /** postback / datetimepicker 用のデータ */
  data?: string;
  /** uri アクション（https のみ有効。それ以外は自動で除外） */
  uri?: string;
  /** 押したときにトークへ表示する文言（postback） */
  displayText?: string;
  /** 日時選択（送迎依頼など） */
  datetime?: { initial?: string; min?: string; max?: string };
  /** ボタンの強調 */
  primary?: boolean;
}

export interface Notice {
  title: string;
  emoji?: string;
  accent?: NoticeAccent;
  /** 見出し直下の説明文 */
  lead?: string;
  /** ラベルと値の行（例: ["日時", "12月20日(土) 15:00"]） */
  rows?: [string, string][];
  /** 補足（引用メッセージなど） */
  note?: string;
  actions?: NoticeAction[];
}

const ACCENT_COLORS: Record<NoticeAccent, string> = {
  blue: '#0A84FF',
  green: '#06A347',
  orange: '#F08A00',
  red: '#E5484D',
  violet: '#7C3AED',
  gray: '#64748B',
  teal: '#0D9488',
};

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

const isValidAction = (a: NoticeAction) => (a.uri ? /^https:\/\//.test(a.uri) : !!a.data);

function toLineAction(a: NoticeAction): LineMessage {
  const label = truncate(a.label, 20);
  if (a.uri) return { type: 'uri', label, uri: a.uri };
  if (a.datetime) {
    return {
      type: 'datetimepicker',
      label,
      data: a.data,
      mode: 'datetime',
      ...(a.datetime.initial ? { initial: a.datetime.initial } : {}),
      ...(a.datetime.min ? { min: a.datetime.min } : {}),
      ...(a.datetime.max ? { max: a.datetime.max } : {}),
    };
  }
  return { type: 'postback', label, data: a.data, ...(a.displayText ? { displayText: a.displayText } : {}) };
}

/** 代替テキスト（通知欄・トーク一覧に表示される） */
const altTextOf = (n: Notice) => truncate(`${n.emoji ? `${n.emoji} ` : ''}${n.title}${n.lead ? ` ${n.lead}` : ''}`, 400);

/** カード（Flex Message の bubble） */
export function noticeToFlex(n: Notice): LineMessage {
  const color = ACCENT_COLORS[n.accent || 'blue'];
  const actions = (n.actions || []).filter(isValidAction).slice(0, 4);

  const body: LineMessage[] = [];
  if (n.lead) {
    body.push({ type: 'text', text: truncate(n.lead, 500), wrap: true, size: 'sm', color: '#334155' });
  }
  if (n.rows?.length) {
    body.push({
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      margin: n.lead ? 'lg' : 'none',
      contents: n.rows.slice(0, 10).map(([label, value]) => ({
        type: 'box',
        layout: 'baseline',
        spacing: 'md',
        contents: [
          { type: 'text', text: truncate(label, 12), size: 'sm', color: '#94A3B8', flex: 2 },
          { type: 'text', text: truncate(value || '—', 300), size: 'sm', color: '#0B1220', weight: 'bold', wrap: true, flex: 5 },
        ],
      })),
    });
  }
  if (n.note) {
    body.push({
      type: 'box',
      layout: 'vertical',
      margin: 'lg',
      paddingAll: '10px',
      cornerRadius: '10px',
      backgroundColor: '#F1F5F9',
      contents: [{ type: 'text', text: truncate(n.note, 500), size: 'sm', color: '#475569', wrap: true }],
    });
  }
  if (body.length === 0) body.push({ type: 'text', text: ' ', size: 'xs' });

  const bubble: LineMessage = {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '14px',
      backgroundColor: color,
      contents: [
        {
          type: 'text',
          text: truncate(`${n.emoji ? `${n.emoji} ` : ''}${n.title}`, 60),
          color: '#FFFFFF',
          weight: 'bold',
          size: 'md',
          wrap: true,
        },
      ],
    },
    body: { type: 'box', layout: 'vertical', paddingAll: '16px', contents: body },
  };

  if (actions.length) {
    bubble.footer = {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '12px',
      contents: actions.map((a, i) => ({
        type: 'button',
        height: 'sm',
        style: a.primary || (i === 0 && !a.uri) ? 'primary' : 'secondary',
        ...(a.primary || (i === 0 && !a.uri) ? { color } : {}),
        action: toLineAction(a),
      })),
    };
  }

  return { type: 'flex', altText: altTextOf(n), contents: bubble };
}

/** 複数のカードを横スクロール（カルーセル）で送ります（最大 12 件） */
export function noticesToCarousel(notices: Notice[], altText: string): LineMessage {
  return {
    type: 'flex',
    altText: truncate(altText, 400),
    contents: { type: 'carousel', contents: notices.slice(0, 12).map((n) => noticeToFlex(n).contents) },
  };
}

/** プレーンテキスト（＋ボタンがあればボタンテンプレート）に変換します */
export function noticeToText(n: Notice): LineMessage[] {
  const lines = [`${n.emoji ? `${n.emoji} ` : ''}${n.title}`];
  if (n.lead) lines.push(n.lead);
  if (n.rows?.length) {
    lines.push('');
    n.rows.forEach(([label, value]) => lines.push(`・${label}: ${value || '—'}`));
  }
  if (n.note) lines.push('', n.note);
  const messages: LineMessage[] = [{ type: 'text', text: truncate(lines.join('\n'), 5000) }];

  const actions = (n.actions || []).filter(isValidAction).slice(0, 4);
  if (actions.length) {
    messages.push({
      type: 'template',
      altText: altTextOf(n),
      template: { type: 'buttons', text: truncate(n.title, 160), actions: actions.map(toLineAction) },
    });
  }
  return messages;
}

/** 表示形式に合わせてメッセージ配列を生成します */
export const renderNotice = (n: Notice, style: MessageStyle = 'card'): LineMessage[] =>
  style === 'text' ? noticeToText(n) : [noticeToFlex(n)];

/** 未設定・不正値はカード扱い */
export const normalizeStyle = (v: unknown): MessageStyle => (v === 'text' ? 'text' : 'card');
