/**
 * リリースノートとアプリのバージョン
 *
 * - アプリ内: ヘッダーのバージョン表示・設定画面から履歴を閲覧でき、更新後の初回表示で新着を自動表示します
 * - LINE: 本番デプロイ完了後に GitHub Actions (.github/workflows/line-release-notes.yml) から
 *   /api/line/release-notes が呼ばれ、LINE 連携済みのユーザーと家族のグループ LINE へ一度だけ配信されます
 *
 * 新しいリリースは配列の先頭に追加し、package.json の version も同じ番号にそろえてください。
 * バージョンはセマンティックバージョニング（大きな機能追加 = マイナー、不具合修正 = パッチ）で付番します。
 * 同じ version は二重配信されません。
 */
export interface ReleaseNote {
  version: string;
  date: string;
  title: string;
  items: string[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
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

export const LATEST_RELEASE: ReleaseNote = RELEASE_NOTES[0];
export const APP_VERSION = LATEST_RELEASE.version;

export const formatReleaseNote = (note: ReleaseNote, appUrl: string): string =>
  [`🚗 v${note.version} ${note.title}`, '', ...note.items.map((item) => `・${item}`), ...(appUrl ? ['', appUrl] : [])].join('\n');
