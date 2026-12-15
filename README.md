# Family Car Share

家族間で車を共有・予約するためのモバイルファーストな Web アプリです（Next.js + Firebase）。

## 主な機能

- 車両ごとの予約タイムライン（日付はすべて日本標準時で扱います）
- 予約の作成・編集・削除、重複チェック
- **繰り返し予約**（毎日 / 毎週・曜日指定 / 隔週 / 毎月、最長1年・100回まで）
  - 既存予約と重複する日程があれば一覧表示し、重複分を除いて予約することも可能
  - 繰り返し予約の削除は「この回のみ / この回以降 / すべて」から選択
- **予約枠の譲渡（交渉）**
  - 他の人の予約に「譲ってほしい」と依頼、または自分の予約を特定のメンバーへ「譲る」と申し出
  - メッセージ付きで依頼し、受け取った側は承諾・お断り（返信メッセージ付き）で回答
  - 承諾すると予約の名義が切り替わり、同じ予約への他の依頼は自動で取り消し
- **LINE 公式アカウント連携**
  - 新規予約の通知、予約リマインド（前日夜 + 開始1〜2時間前）、譲渡依頼の通知
  - LINE のボタンから譲渡の承諾・お断りの手続きが可能、譲渡完了も通知
  - トークで「予約」→今後の予約一覧、「譲渡」→回答待ちの依頼一覧
- **送迎依頼モード（v1.3.0）**
  - 家族のグループ LINE で「送迎 迎え 12/20 15:00 駅」「送迎 送り 明日 7時半 学校」と送るか、「送迎」と送って日時選択ボタンから依頼
  - 依頼のときに「送り」か「迎え」かを選択。「迎え」は、引き受けた担当者がアプリから迎え場所を変更でき、確保した予約の行き先にも反映して家族に通知
  - 依頼の取り消しは依頼した本人のみ（担当者は「辞退」で募集中に戻す）
  - グループにカードが届き、アプリのアカウントを持つ家族（個人の LINE 連携済み）が「引き受ける」で担当登録
  - アプリのヘッダーの送迎ボタンからも依頼・引き受け・辞退・取り消しが可能
  - 担当が決まると、送迎時刻の前後30分を担当者の名義で自動予約（空いている車を登録順に選択。空きがなければ担当のみ）
  - LINE の中で開く入力画面（LIFF）で日時・場所・メモをまとめて入力。1対1トークにはリッチメニューを常駐（v1.4.0）
- **家族のグループ LINE 連携（v1.3.0）**: 予約の追加・変更・取消、リマインド、譲渡、送迎の通知をグループにも送信（種類ごとにオン・オフ可）
- **カード形式の LINE 通知（v1.3.0）**: すべての通知を Flex Message のカードで送信。個人・グループそれぞれでテキスト形式に切り替え可能
- **今後の一覧（v1.3.0）**: 先の予約まで日付ごとに一覧表示（すべて / 自分 / 車両別）
- **バージョンとリリースノート**: ヘッダーと設定画面にバージョンを表示し、更新後の初回表示で新着を自動表示
- **パスワードのリセット**（ログイン画面の「パスワードをお忘れの方」/ 設定画面から再設定メール送信）
- iCal (.ics) カレンダー購読・同乗者への招待メール（いずれも Asia/Tokyo で出力）

## 環境変数

| 変数 | 用途 |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_*` | Firebase クライアント設定（API_KEY, AUTH_DOMAIN, PROJECT_ID, STORAGE_BUCKET, MESSAGING_SENDER_ID, APP_ID） |
| `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` | Firebase Admin（サービスアカウント） |
| `RESEND_API_KEY` / `EMAIL_FROM` | 招待メール送信（任意） |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Messaging API のチャネルアクセストークン（長期） |
| `LINE_CHANNEL_SECRET` | LINE Webhook の署名検証用チャネルシークレット |
| `NEXT_PUBLIC_LIFF_ID` | LINE の中で開く送迎入力画面（LIFF）の ID（任意。設定するとカード・リッチメニューに入力画面ボタンが出ます） |
| `LINE_FRIEND_URL` | 公式アカウントの友だち追加 URL（例: `https://lin.ee/xxxx`、任意） |
| `APP_URL` | アプリの公開 URL（LINE のボタンからアプリを開くため。未設定時は Vercel の本番 URL を使用） |
| `CRON_SECRET` | リマインド API の認証用シークレット（任意の長いランダム文字列） |
| `REMINDER_LEAD_MINUTES` | 開始前リマインドの対象時間（分、既定 120） |

## LINE 公式アカウントの設定

1. [LINE Developers](https://developers.line.biz/) で Messaging API チャネルを作成し、チャネルシークレットとチャネルアクセストークン（長期）を発行して環境変数に設定します。
2. Webhook URL に `https://<アプリのドメイン>/api/line/webhook` を設定し、「Webhook の利用」をオンにします。
3. LINE Official Account Manager の応答設定で「応答メッセージ」をオフにします（Webhook の返信と重複しないように）。
4. LINE Official Account Manager の「アカウント設定」で「グループトーク・複数人トークへの参加を許可する」をオンにします（家族のグループ LINE で使うため）。
5. 各ユーザーはアプリの「設定・管理」→「LINE 連携（個人）」で連携コードを発行し、公式アカウントのトークでその6桁のコードを送信すると連携されます。
6. 家族の LINE グループに公式アカウントを招待し、「設定・管理」→「家族のグループ LINE」に表示される「連携 ABC123」（グループの招待コード）をグループに送信するとグループ連携が完了します。

### 送迎の入力画面（LIFF）とリッチメニュー

1. LINE Developers で、Messaging API チャネルと**同じプロバイダー**に「LINE ログイン」チャネルを作成します（同じプロバイダーでないと LINE のユーザー ID が一致せず、アカウント連携済みの家族を特定できません）。
2. そのチャネルの「LIFF」タブで LIFF アプリを追加します。
   - サイズ: Tall / エンドポイント URL: `https://<アプリのドメイン>/liff/ride` / Scope: `openid`, `profile`
3. 発行された LIFF ID を Vercel の環境変数 `NEXT_PUBLIC_LIFF_ID` に設定して再デプロイします。
4. 1対1トークのリッチメニュー（「送迎を依頼」「送迎一覧」）を登録します（再登録すると古いメニューは置き換わります）。
   GitHub の Actions →「LINE rich menu」→ Run workflow で実行します（Actions シークレットの `APP_URL` / `CRON_SECRET` を使用）。

```bash
gh workflow run line-rich-menu.yml
```

`CRON_SECRET` の値が手元にある場合は、直接 API を呼んでも登録できます。

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<アプリのドメイン>/api/line/rich-menu
```

> リッチメニューは LINE の仕様でグループトークには表示されません。グループでは「送迎」と送って返ってくるカード（または連携完了のカード）を長押しして「アナウンス」に設定すると、トーク上部に固定されて常駐ボタンの代わりになります。

入力画面は、グループのカードから開くとそのグループ宛て（署名付きのグループ ID を URL に付与）、リッチメニューから開くとアカウント連携済みならその所属グループ、未連携でも連携済みの家族グループ LINE のメンバーならそのグループ宛てに依頼します。

### グループ LINE で使えるコマンド

| 送信する文 | 動作 |
| --- | --- |
| `送迎 迎え 12/20 15:00 駅` / `送迎 送り 明日 7時半 学校` | 迎え / 送りを依頼（日付省略時は今日、過ぎていれば明日） |
| `送迎 12/20 15:00 駅まで` / `送迎 18:30` | 送り・迎えを選ぶボタン付きのカードを返信 |
| `送迎` | 入力画面・日時選択ボタン付きのカードを返信 |
| `送迎 駅まで` | 場所付きで日時選択ボタンのカードを返信 |
| `送迎一覧` | 募集中・担当決定済みの送迎をカルーセルで表示 |
| `ヘルプ` | 使い方を表示 |

家族の普段の会話には反応しません。「引き受ける」「承諾する」などのボタンは、個人の LINE 連携をしたメンバーだけが操作できます。

公式アカウントのプロフィール画像には `public/line-official-icon.png`（640×640、円形に切り抜かれても収まるデザイン）を使用できます。

> 無料のコミュニケーションプランはプッシュメッセージ数に月間上限があります。通知が多い場合は各ユーザーが設定画面で通知の種類をオフにできます。

## 予約リマインド（定期実行）

- **前日リマインド**: `vercel.json` の Cron で毎日 20:00 (JST) に `/api/cron/reminders?mode=daily` を実行します。Vercel の環境変数に `CRON_SECRET` を設定してください（Vercel Cron が自動で認証ヘッダーを付与します）。
- **開始前リマインド**: Vercel Hobby プランの Cron は1日1回までのため、`.github/workflows/line-reminders.yml` が1時間ごとに `/api/cron/reminders?mode=upcoming` を呼び出します。GitHub リポジトリの Actions シークレットに `APP_URL` と `CRON_SECRET` を登録すると有効になります（未登録なら何もしません）。

## パスワードリセット

Firebase Authentication の `sendPasswordResetEmail` を使用します。メールの文面は Firebase コンソールの「Authentication → テンプレート → パスワードの再設定」で日本語に変更できます。再設定後にアプリへ戻るリンクを表示するには、アプリのドメインを「Authentication → 設定 → 承認済みドメイン」に追加してください。

## Firestore のデータ

| コレクション | 内容 |
| --- | --- |
| `reservations` | 予約。繰り返し予約は各回を個別ドキュメントとして保存し `series_id` で紐付け |
| `transfer_requests` | 譲渡依頼（`type`: request / offer、`status`: pending / accepted / declined / cancelled） |
| `line_link_codes` | LINE 連携用の一時コード（15分で失効） |
| `ride_requests` | 送迎依頼（`kind`: dropoff（送り）/ pickup（迎え）。以前の依頼にはない、`status`: open / assigned / cancelled、担当者・確保した予約 ID） |
| `groups` | `line_group_id`（連携した LINE グループ）、`line_group_notifications`、`line_message_style` を追加 |
| `profiles` | `line_user_id`、`line_notifications`（通知設定）、`line_message_style`（card / text）を追加 |

`transfer_requests`・`line_link_codes`・`ride_requests` はサーバー（Admin SDK）経由でのみ読み書きするため、クライアント向けのセキュリティルールでは許可不要です。

## リリースノートの LINE 配信

`src/lib/release-notes.ts` の `RELEASE_NOTES` の先頭に新しいリリースを追加し（`package.json` の `version` もそろえ、画像用の短い文言を `infographic` に書く）、本番デプロイすると、Vercel のデプロイ完了 (GitHub の `deployment_status`) をきっかけに `.github/workflows/line-release-notes.yml` が `/api/line/release-notes` を呼び出し、LINE 連携済みの全ユーザーと連携済みの家族のグループ LINE へインフォグラフィック画像を配信します。画像をタップすると拡大でき、下のボタンからアプリを開けます。

バージョンはセマンティックバージョニングで付番します（機能追加 = マイナー、不具合修正 = パッチ）。

- 同じ `version` は Firestore の `release_broadcasts/{version}` で排他し、二重配信しません
- 画像は `infographic` の内容からビルド時に生成され、`/release-notes/{version}/image.png` で確認できます（レイアウトは `src/lib/server/release-infographic.tsx`）
- `POST /api/line/release-notes?dry_run=1` で宛先数と画像の URL・メッセージだけを確認できます（`Authorization: Bearer <CRON_SECRET>`）
- Actions シークレットの `APP_URL` と `CRON_SECRET` を使用します（リマインドと共通）

## 開発

```bash
npm install
npm run dev
```

## E2E テスト

Firebase エミュレータ（Auth / Firestore）と本番ビルドの Next.js を起動し、Playwright でスマートフォン表示のブラウザを実際に操作してテストします（Java が必要です）。

```bash
npm run test:e2e
```

## UI で使用している技術

| 技術 | 選定理由 |
| --- | --- |
| Next.js + Firebase + Vercel | 既存の構成を維持 |
| Tailwind CSS v4 | 既存。Liquid Glass 用のユーティリティ（`glass` / `glass-input` / `skeleton`）を `globals.css` に定義 |
| Motion (`motion/react`) | スプリング・レイアウトアニメーション・ドラッグ（シートを下へスワイプで閉じる、日付スワイプ）・出入りアニメーションを1つのライブラリで実現。`reducedMotion="user"` で OS の視差効果を減らす設定にも追従 |
| CSS `backdrop-filter` | 追加ライブラリなしでガラスの透過・ぼかしを表現（iOS Safari / Android Chrome 対応） |
| Playwright + Firebase Emulator | 本物のブラウザ・本物の Firebase SDK で、家族2人の同時操作やリアルタイム反映まで検証 |
