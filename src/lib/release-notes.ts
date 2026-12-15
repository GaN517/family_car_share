/**
 * リリースノートとアプリのバージョン
 *
 * - アプリ内: ヘッダーのバージョン表示・設定画面から履歴を閲覧でき、更新後の初回表示で新着を自動表示します
 * - LINE: 本番デプロイ完了後に GitHub Actions (.github/workflows/line-release-notes.yml) から
 *   /api/line/release-notes が呼ばれ、LINE 連携済みのユーザーと家族のグループ LINE へ
 *   infographic の内容を1枚にまとめた画像（/release-notes/{version}/image.png）が一度だけ配信されます
 *
 * 新しいリリースは配列の先頭に追加し、package.json の version も同じ番号にそろえてください。
 * バージョンはセマンティックバージョニング（大きな機能追加 = マイナー、不具合修正 = パッチ）で付番します。
 * 同じ version は二重配信されません。
 * 先頭のリリースには infographic が必須です（書き忘れると型エラーでビルドが止まります）。
 */
export type InfographicIcon = 'smartphone' | 'map-pin' | 'calendar-check' | 'message' | 'list' | 'users' | 'bell' | 'type' | 'wrench' | 'sparkles' | 'car';

/** LINE で配信する画像の内容。スマートフォンで読める大きさに収めるため、どの文言も短くまとめてください */
export interface ReleaseInfographic {
  /** 大見出し（改行は \n、1行13文字・2行まで） */
  headline: string;
  /** 使い方の流れ（3つまで。title は改行 \n 可、1行6文字・2行まで） */
  flow?: { heading: string; steps: { icon: InfographicIcon; title: string }[] };
  /** 変更点（title は18文字、detail は24文字まで） */
  highlights: { icon: InfographicIcon; title: string; detail: string }[];
}

export interface ReleaseNote {
  version: string;
  date: string;
  title: string;
  items: string[];
  infographic?: ReleaseInfographic;
}

type LatestReleaseNote = ReleaseNote & { infographic: ReleaseInfographic };

export const RELEASE_NOTES: [LatestReleaseNote, ...ReleaseNote[]] = [
  {
    version: '1.4.0',
    date: '2026-12-14',
    title: 'LINE から送迎をもっと簡単に依頼できるようになりました',
    items: [
      'LINE の中で開く入力画面から、日時・迎えに来てほしい場所・行き先・メモをまとめて入力して送迎を依頼できるように',
      '公式アカウントとのトークの下に「送迎を依頼」「送迎一覧」ボタンを常に表示（グループでは「送迎」のカードをアナウンスに固定すると便利です）',
      '「送迎 駅まで」と送ると、場所付きで日時を選べるように',
      '担当が決まると、送迎時刻の前後30分を担当者の名義で自動的に予約するように',
      '文字を LINE と同じ柔らかいフォント（LINE Seed JP）に変更',
      '「いまは空いています」の緑の丸が欠けて見える問題を修正',
    ],
    infographic: {
      headline: 'LINE から送迎を\nもっと簡単に依頼',
      flow: {
        heading: '送迎依頼の流れ',
        steps: [
          { icon: 'smartphone', title: '入力画面を\n開く' },
          { icon: 'map-pin', title: '日時と場所を\n入力' },
          { icon: 'calendar-check', title: '担当が決まり\n自動で予約' },
        ],
      },
      highlights: [
        { icon: 'message', title: 'LINE の中でまとめて入力', detail: '日時・迎えの場所・行き先・メモを一度に' },
        { icon: 'list', title: 'トークの下に送迎ボタン', detail: '「送迎を依頼」「送迎一覧」をいつでも' },
        { icon: 'map-pin', title: '「送迎 駅まで」で依頼', detail: '場所を送ると、日時を選ぶだけ' },
        { icon: 'calendar-check', title: '担当が決まると自動で予約', detail: '送迎時刻の前後30分を担当者の名義で' },
        { icon: 'type', title: '文字を柔らかいフォントに', detail: 'LINE と同じ LINE Seed JP に変更' },
        { icon: 'wrench', title: '空き表示の不具合を修正', detail: '緑の丸が欠けて見える問題を解消' },
      ],
    },
  },
  {
    version: '1.3.0',
    date: '2026-12-14',
    title: '送迎依頼と家族のグループ LINE に対応しました',
    items: [
      '送迎依頼モード: 家族のグループ LINE で「送迎 12/20 15:00 駅まで」と送ると依頼でき、アカウントを持つ家族が「引き受ける」で担当になれます（アプリからも依頼・引き受け可能。車の予約も同時に確保できます）',
      'すべての通知（予約・変更・取消・リマインド・譲渡・送迎）を家族のグループ LINE にも送れるようになりました',
      'LINE の通知が見やすいカード形式になりました（設定でテキスト形式にも切り替えられます）',
      '「今後の一覧」で先の予約まで日付ごとにまとめて確認できるようになりました（自分・車両別の絞り込みつき）',
      '文字の太さと大きさを読みやすく調整しました',
      '2回目以降の表示や画面の動きを軽くしました',
      'iPhone のホーム画面に追加したときのアイコンを設定しました',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-10-21',
    title: '予約がもっと簡単になりました',
    items: [
      '開始時刻が「いまの次の00分」に自動で入ります',
      '夜から翌朝までなど、日をまたぐ予約ができるように（終了を開始より前にすると自動で翌日に）',
      '「12時間」「24時間」のワンタップ指定を追加',
      'アプリのアイコンを設定しました',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-10-20',
    title: 'デザインを一新しました',
    items: ['ガラス調の新しいデザイン', '「次の予約」をホームの一番上に表示', '読み込み中の表示とアニメーションを改善'],
  },
  {
    version: '1.0.0',
    date: '2026-09-28',
    title: '繰り返し予約・譲渡・LINE 連携',
    items: [
      '毎日・毎週・隔週・毎月の繰り返し予約',
      '家族間で予約枠を譲ってもらう・譲る「譲渡」機能',
      'LINE 公式アカウントでの通知とリマインド',
      'パスワードの再設定',
    ],
  },
];

export const LATEST_RELEASE: LatestReleaseNote = RELEASE_NOTES[0];
export const APP_VERSION = LATEST_RELEASE.version;
