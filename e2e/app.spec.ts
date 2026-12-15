import crypto from 'crypto';
import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * 家族2人（太郎・花子）で実際にブラウザを操作するシナリオテスト。
 * Firebase エミュレータ上で動作し、テストごとにデータは引き継がれます（serial）。
 */
test.describe.configure({ mode: 'serial' });

const PROJECT_ID = 'demo-fcs';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const RUN = Date.now().toString(36);
const TARO = { name: '太郎', email: `taro-${RUN}@example.com`, password: 'password123' };
const HANAKO = { name: '花子', email: `hanako-${RUN}@example.com`, password: 'password123' };

// ---- 日付ユーティリティ（JST） ----
const jstYmd = (offsetDays = 0) => {
  const d = new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
};
const TOMORROW = jstYmd(1);

/** E2E_SCREENSHOTS=<dir> を指定すると主要画面のスクリーンショットを保存します */
async function snap(page: Page, name: string) {
  const dir = process.env.E2E_SCREENSHOTS;
  if (!dir) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

let taroPage: Page;
let hanakoPage: Page;
let inviteCode = '';

async function newMobilePage(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  return page;
}

async function signUp(page: Page, user: typeof TARO) {
  await page.goto('/login');
  await expect(page.getByTestId('auth-screen')).toBeVisible();
  await page.getByTestId('auth-tab-signup').click();
  await page.getByTestId('auth-name').fill(user.name);
  await page.getByTestId('auth-email').fill(user.email);
  await page.getByTestId('auth-password').fill(user.password);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('settings-screen')).toBeVisible();
}

async function openCreateSheet(page: Page) {
  await page.getByTestId('fab-create').click();
  const sheet = page.getByTestId('reservation-sheet');
  await expect(sheet).toBeVisible();
  return sheet;
}

async function createReservation(page: Page, date: string, start: string, end: string) {
  const sheet = await openCreateSheet(page);
  await sheet.getByTestId('res-date').fill(date);
  await sheet.getByTestId('res-start').fill(start);
  await sheet.getByTestId('res-end').fill(end);
  await expect(sheet.getByTestId('availability-ok')).toBeVisible();
  await snap(page, `04-sheet-${start.replace(':', '')}`);
  await sheet.getByTestId('submit-reservation').click();
  await expect(sheet.getByTestId('reservation-success')).toBeVisible();
  await sheet.getByRole('button', { name: '閉じる' }).last().click();
  await expect(sheet).toBeHidden();
}

/** Firestore エミュレータに管理者権限で直接クエリ */
async function runQuery(collection: string, field: string, value: string) {
  const res = await fetch(`${FIRESTORE}:runQuery`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
      },
    }),
  });
  const rows = (await res.json()) as { document?: { name: string; fields: Record<string, { stringValue?: string }> } }[];
  return rows.filter((r) => r.document).map((r) => ({ id: r.document!.name.split('/').pop()!, fields: r.document!.fields }));
}

/** Firestore エミュレータのドキュメントを管理者権限で読む */
async function getDoc(path: string) {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return res.ok ? ((await res.json()) as { fields: Record<string, { stringValue?: string }> }).fields : null;
}

/** Firestore エミュレータのドキュメントの1項目を管理者権限で書き換える（value を省略すると項目を削除） */
async function patchField(path: string, field: string, value?: string) {
  const res = await fetch(`${FIRESTORE}/${path}?updateMask.fieldPaths=${field}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: value === undefined ? {} : { [field]: { stringValue: value } } }),
  });
  expect(res.ok).toBeTruthy();
}

/** Auth エミュレータでログインし、指定したユーザーとして /api/rides を呼ぶ関数を返す */
async function ridesApiAs(request: APIRequestContext, user: typeof TARO) {
  const login = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: user.password, returnSecureToken: true }),
  });
  const { idToken } = (await login.json()) as { idToken: string };
  const headers = { Authorization: `Bearer ${idToken}` };
  return {
    list: async () => (await (await request.get('/api/rides', { headers })).json()).data as { id: string; kind: string | null; can_cancel: boolean; pickup_place: string }[],
    create: (data: Record<string, unknown>) => request.post('/api/rides', { headers, data }),
    act: (id: string, action: string, data: Record<string, unknown> = {}) => request.patch('/api/rides', { headers, data: { id, action, ...data } }),
  };
}

test('未ログインではログイン画面が表示され、キャッチコピーがない', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId('auth-screen')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Family Car Share' })).toBeVisible();
  await expect(page.getByText('予約の競合をなくす')).toHaveCount(0);
  await snap(page, '01-login');
});

test('新規登録 → グループ作成 → 車両登録', async ({ browser }) => {
  taroPage = await newMobilePage(browser);
  await signUp(taroPage, TARO);

  await taroPage.getByTestId('group-name-input').fill('テスト家');
  await taroPage.getByTestId('create-group').click();
  await expect(taroPage.getByTestId('invite-code')).toBeVisible();
  inviteCode = (await taroPage.getByTestId('invite-code').innerText()).trim();
  expect(inviteCode).toMatch(/^[A-Z0-9]{4,8}$/);

  await taroPage.getByTestId('vehicle-name-input').fill('プリウス');
  await taroPage.getByTestId('add-vehicle').click();
  await expect(taroPage.getByTestId('vehicle-row')).toHaveCount(1);
  await expect(taroPage.getByTestId('vehicle-row')).toContainText('プリウス');
  await snap(taroPage, '02-settings');
});

test('ホーム: 予約がないときのヒーロー表示と、横スクロールが発生しないこと', async () => {
  await taroPage.getByTestId('back-home').click();
  await expect(taroPage.getByTestId('dashboard')).toBeVisible();
  await expect(taroPage.getByTestId('group-name')).toHaveText('テスト家');
  await expect(taroPage.getByTestId('next-up-empty')).toBeVisible();
  await expect(taroPage.getByTestId('my-next-empty')).toBeVisible();
  await expect(taroPage.getByTestId('now-status')).toContainText('いまは空いています');
  await expect(taroPage.getByTestId('timeline-empty')).toBeVisible();

  const overflow = await taroPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await snap(taroPage, '03-home-empty');
});

test('予約を作成すると、次の予約・自分の次の予約が即座に表示される', async () => {
  await createReservation(taroPage, TOMORROW, '10:00', '12:00');

  const nextUp = taroPage.getByTestId('next-up');
  await expect(nextUp.getByTestId('next-up-name')).toContainText('太郎');
  await expect(nextUp.getByTestId('next-up-time')).toHaveText('10:00–12:00');
  await expect(nextUp).toContainText('明日');
  await expect(nextUp.getByTestId('next-up-countdown')).toContainText('あと');
  await expect(taroPage.getByTestId('my-next-time')).toHaveText('明日 10:00–12:00');
});

test('ヒーローをタップすると該当日のタイムラインへ移動する', async () => {
  await taroPage.getByTestId('next-up').click();
  await expect(taroPage.getByTestId(`day-${TOMORROW}`)).toBeVisible();
  const card = taroPage.getByTestId('reservation-card').first();
  await expect(card).toBeVisible();
  await expect(card.getByTestId('reservation-time')).toContainText('10:00');
  await expect(card.getByTestId('reservation-user')).toHaveText('太郎');
});

test('重複する時間帯は予約できない', async () => {
  const sheet = await openCreateSheet(taroPage);
  await sheet.getByTestId('res-date').fill(TOMORROW);
  await sheet.getByTestId('res-start').fill('11:00');
  await sheet.getByTestId('res-end').fill('13:00');
  await expect(sheet.getByTestId('availability-conflict')).toBeVisible();
  await expect(sheet.getByTestId('submit-reservation')).toBeDisabled();
  await taroPage.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('ワンタップ時間指定で終了時刻が設定される', async () => {
  const sheet = await openCreateSheet(taroPage);
  await sheet.getByTestId('res-start').fill('09:00');
  await sheet.getByRole('button', { name: '3時間' }).click();
  await expect(sheet.getByTestId('res-end')).toHaveValue('12:00');
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await expect(sheet).toBeHidden();
});

test('新規予約の開始時刻は現在時刻の次の00分になる', async () => {
  await taroPage.getByRole('button', { name: '今日', exact: true }).click();
  const now = new Date(Date.now() + 9 * 3600_000);
  const next = new Date(Math.floor(now.getTime() / 3600_000) * 3600_000 + 3600_000);
  const hm = (d: Date) => d.toISOString().slice(11, 16);
  const sheet = await openCreateSheet(taroPage);
  await expect(sheet.getByTestId('res-date')).toHaveValue(next.toISOString().slice(0, 10));
  await expect(sheet.getByTestId('res-start')).toHaveValue(hm(next));
  await expect(sheet.getByTestId('res-end')).toHaveValue(hm(new Date(next.getTime() + 3600_000)));
  expect(hm(next).endsWith(':00')).toBeTruthy();
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await expect(sheet).toBeHidden();
});

test('日をまたぐ予約を作成でき、両方の日のタイムラインに表示される', async () => {
  const day = jstYmd(2);
  const nextDay = jstYmd(3);
  const sheet = await openCreateSheet(taroPage);
  await sheet.getByTestId('res-date').fill(day);
  await sheet.getByTestId('res-start').fill('22:00');
  await sheet.getByTestId('res-end').fill('02:00');
  // 終了を開始より前にすると翌日の終了になる
  await expect(sheet.getByTestId('res-end-date')).toHaveValue(nextDay);
  await expect(sheet.getByTestId('overnight-badge')).toHaveText('翌日');
  await expect(sheet.getByTestId('availability-ok')).toBeVisible();
  await expect(sheet.getByTestId('duration-label')).toContainText('4時間');
  await snap(taroPage, '04-sheet-overnight');
  await sheet.getByTestId('submit-reservation').click();
  await expect(sheet.getByTestId('reservation-success')).toBeVisible();
  await sheet.getByRole('button', { name: '閉じる' }).last().click();
  await expect(sheet).toBeHidden();

  // 日付切り替え時は前の日のカードがスライドアウトするので、1枚になるまで待つ
  await taroPage.getByTestId(`day-${day}`).click();
  await expect(taroPage.getByTestId('reservation-time')).toHaveCount(1);
  await expect(taroPage.getByTestId('reservation-time')).toHaveText(/22:00.*翌日.*02:00/);
  await taroPage.getByTestId(`day-${nextDay}`).click();
  await expect(taroPage.getByTestId('reservation-time').filter({ hasText: '前日' })).toHaveCount(1);
  await expect(taroPage.getByTestId('reservation-time')).toHaveCount(1);
  await expect(taroPage.getByTestId('reservation-time')).toHaveText(/前日.*22:00.*02:00/);
  await expect(taroPage.getByTestId(`day-${nextDay}`).locator('span').last()).toHaveClass(/opacity-100/);

  // 24時間の予約もワンタップで作れる（翌日の同時刻まで）
  const sheet2 = await openCreateSheet(taroPage);
  await sheet2.getByTestId('res-date').fill(jstYmd(5));
  await sheet2.getByTestId('res-start').fill('09:00');
  await sheet2.getByRole('button', { name: '24時間' }).click();
  await expect(sheet2.getByTestId('res-end-date')).toHaveValue(jstYmd(6));
  await expect(sheet2.getByTestId('res-end')).toHaveValue('09:00');
  await expect(sheet2.getByTestId('duration-label')).toContainText('1日');
  await sheet2.getByRole('button', { name: '閉じる' }).click();
  await expect(sheet2).toBeHidden();
});

test('ファビコン・アプリアイコンが設定されている', async ({ page, request }) => {
  await page.goto('/login');
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  const svgHref = await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href');
  const svg = await request.get(svgHref!);
  expect(svg.ok()).toBeTruthy();
  expect(svg.headers()['content-type']).toContain('image/svg+xml');
  const ico = await request.get('/favicon.ico');
  expect(ico.ok()).toBeTruthy();
  expect((await ico.body()).readUInt16LE(2)).toBe(1); // ICO 形式

  // iPhone のホーム画面用アイコン（角が透過していない正方形の PNG）とマニフェスト
  const appleHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  const apple = await request.get(appleHref!);
  expect(apple.headers()['content-type']).toContain('image/png');
  const png = await apple.body();
  expect(png.readUInt32BE(16)).toBe(180);
  expect(png[25]).toBe(2); // カラータイプ 2 = RGB（アルファなし）
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toContain('512x512');
});

test('家族が招待コードで参加し、自分と相手の予約が区別して表示される', async ({ browser }) => {
  hanakoPage = await newMobilePage(browser);
  await signUp(hanakoPage, HANAKO);
  await hanakoPage.getByTestId('invite-code-input').fill(inviteCode);
  await hanakoPage.getByTestId('join-group').click();

  await expect(hanakoPage.getByTestId('dashboard')).toBeVisible();
  await expect(hanakoPage.getByTestId('next-up-name')).toContainText('太郎');
  await expect(hanakoPage.getByTestId('my-next-empty')).toBeVisible();

  await createReservation(hanakoPage, TOMORROW, '08:00', '09:00');
  await expect(hanakoPage.getByTestId('next-up-name')).toContainText('花子');
  await expect(hanakoPage.getByTestId('next-up-time')).toHaveText('08:00–09:00');
  await expect(hanakoPage.getByTestId('my-next-time')).toHaveText('明日 08:00–09:00');
});

test('他の家族の予約がリアルタイムで反映される', async () => {
  // 太郎の画面は再読み込みしなくても花子の予約が「次の予約」になる
  await expect(taroPage.getByTestId('next-up-name')).toContainText('花子');
  await expect(taroPage.getByTestId('next-up-time')).toHaveText('08:00–09:00');
  await expect(taroPage.getByTestId('my-next-time')).toHaveText('明日 10:00–12:00');
});

test('いま使用中の予約は「使用中」として表示される', async () => {
  const [taro] = await runQuery('profiles', 'email', TARO.email);
  const groupId = taro.fields.group_id.stringValue!;
  const [vehicle] = await runQuery('vehicles', 'group_id', groupId);
  const start = new Date(Date.now() - 30 * 60_000);
  // 翌日のテストに影響しないよう、終了は今日の 24:00 (JST) までに収める
  const endOfTodayJst = new Date(`${jstYmd(1)}T00:00:00+09:00`).getTime();
  const end = new Date(Math.min(Date.now() + 90 * 60_000, endOfTodayJst));
  const res = await fetch(`${FIRESTORE}/reservations`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        vehicle_id: { stringValue: vehicle.id },
        user_id: { stringValue: taro.id },
        start_time: { timestampValue: start.toISOString() },
        end_time: { timestampValue: end.toISOString() },
        invited_emails: { arrayValue: { values: [] } },
      },
    }),
  });
  expect(res.ok).toBeTruthy();

  await expect(hanakoPage.getByTestId('now-status')).toContainText('太郎が使用中');
  await expect(taroPage.getByTestId('my-next')).toContainText('使用中');
  // 花子の次の予約は変わらない（使用中の予約は「次の予約」ではなく状況欄に表示）
  await expect(hanakoPage.getByTestId('next-up-name')).toContainText('花子');
  await snap(hanakoPage, '05-home-ongoing');
  await hanakoPage.getByTestId(`day-${TOMORROW}`).click();
  await snap(hanakoPage, '06-home-tomorrow');
});

test('予約枠の譲渡: 依頼 → 承諾で名義が切り替わる', async () => {
  // 花子が明日の太郎の予約を「譲ってほしい」と依頼
  await hanakoPage.getByTestId(`day-${TOMORROW}`).click();
  const taroCard = hanakoPage.getByTestId('reservation-card').filter({ hasText: '太郎' });
  await expect(taroCard).toHaveCount(1);
  await taroCard.getByRole('button', { name: '譲ってほしい' }).click();
  const transferSheet = hanakoPage.getByTestId('transfer-sheet');
  await transferSheet.getByLabel('メッセージ').fill('病院の送迎で使いたいです');
  await transferSheet.getByTestId('submit-transfer').click();
  await expect(transferSheet.getByTestId('transfer-done')).toBeVisible();
  await transferSheet.getByRole('button', { name: '閉じる' }).last().click();
  await expect(taroCard).toContainText('譲渡の交渉中');

  // 太郎が受信箱から承諾
  await taroPage.reload();
  await expect(taroPage.getByTestId('dashboard')).toBeVisible();
  await expect(taroPage.getByTestId('open-inbox')).toContainText('1');
  await taroPage.getByTestId('open-inbox').click();
  const inbox = taroPage.getByTestId('transfer-inbox');
  await expect(inbox).toContainText('病院の送迎で使いたいです');
  await snap(taroPage, '07-inbox');
  await inbox.getByRole('button', { name: '承諾' }).click();
  await expect(inbox).toContainText('成立');
  await taroPage.keyboard.press('Escape');

  // 太郎の「自分の次の予約」から明日10時が消え、花子のものになる
  await expect(hanakoPage.getByTestId('my-next-time')).toHaveText('明日 08:00–09:00');
  await hanakoPage.getByTestId(`day-${TOMORROW}`).click();
  await expect(hanakoPage.getByTestId('reservation-card').filter({ hasText: '太郎' })).toHaveCount(0);
  await expect(hanakoPage.getByTestId('reservation-card')).toHaveCount(2);
});

test('送迎依頼: 花子が依頼 → 太郎が車両を選んで引き受けると、担当決定と予約の確保が反映される', async () => {
  const RIDE_DAY = jstYmd(4);

  // 花子が送迎を依頼
  await hanakoPage.getByTestId('open-rides').click();
  const hanakoSheet = hanakoPage.getByTestId('rides-sheet');
  await expect(hanakoSheet).toBeVisible();
  await hanakoSheet.getByTestId('ride-new').click();
  // 送り・迎えを選ぶまで依頼できない
  await expect(hanakoSheet.getByTestId('ride-submit')).toBeDisabled();
  await hanakoSheet.getByTestId('ride-kind-pickup').click();
  await hanakoSheet.locator('input[type="date"]').fill(RIDE_DAY);
  await hanakoSheet.locator('input[type="time"]').fill('17:00');
  await hanakoSheet.getByPlaceholder('例：駅').fill('駅');
  await hanakoSheet.getByTestId('ride-submit').click();
  await expect(hanakoSheet.getByTestId('ride-card')).toContainText('募集中');
  await expect(hanakoSheet.getByTestId('ride-kind')).toHaveText('迎え');
  await expect(hanakoSheet.getByTestId('ride-cancel')).toBeVisible();
  await snap(hanakoPage, '10-rides');
  await hanakoSheet.getByRole('button', { name: '閉じる' }).click();

  // 太郎の画面に募集中バッジが付き、引き受けられる
  await taroPage.reload();
  await expect(taroPage.getByTestId('open-rides')).toContainText('1');
  await taroPage.getByTestId('open-rides').click();
  const taroSheet = taroPage.getByTestId('rides-sheet');
  await expect(taroSheet.getByTestId('ride-card')).toContainText('花子さん');
  // 依頼した本人ではないので取り消せない。引き受ける前は迎え場所も変更できない
  await expect(taroSheet.getByTestId('ride-cancel')).toHaveCount(0);
  await expect(taroSheet.getByTestId('ride-change-place')).toHaveCount(0);
  await taroSheet.getByTestId('ride-assign').click();
  await taroSheet.getByTestId('ride-assign-submit').click();
  await expect(taroSheet.getByTestId('ride-card')).toContainText('あなたが担当');
  await expect(taroSheet.getByTestId('ride-cancel')).toHaveCount(0);

  // 担当者は迎え場所を変更できる
  await taroSheet.getByTestId('ride-change-place').click();
  await taroSheet.getByTestId('ride-place-input').fill('駅の北口');
  await taroSheet.getByTestId('ride-place-submit').click();
  await expect(taroSheet.getByTestId('ride-places')).toContainText('迎え場所：駅の北口');
  await snap(taroPage, '10-rides-assigned');
  await taroSheet.getByRole('button', { name: '閉じる' }).click();

  // 送迎時刻の30分前から1時間分の予約が確保され、「今後の一覧」に表示される
  await taroPage.getByTestId('view-list').click();
  const item = taroPage.getByTestId('upcoming-list').getByTestId('upcoming-item').filter({ hasText: '16:30〜17:30' });
  await expect(item).toBeVisible();
  await expect(item).toContainText('駅の北口');
  await snap(taroPage, '11-upcoming');

  // 一覧の予約をタップすると、日別表示のその日へ移動する
  await item.click();
  await expect(taroPage.getByTestId('view-day')).toHaveAttribute('aria-selected', 'true');
  await expect(taroPage.getByTestId('selected-date-label')).toContainText(`${Number(RIDE_DAY.slice(5, 7))}月${Number(RIDE_DAY.slice(8))}日`);
});

test('送迎依頼 API: 迎え場所の変更は「迎え」の担当者のみ、取り消しは依頼した本人のみ', async ({ request }) => {
  const taro = await ridesApiAs(request, TARO);
  const hanako = await ridesApiAs(request, HANAKO);
  const pickupAt = `${jstYmd(8)}T09:00:00+09:00`;

  // 種別は必須
  expect((await hanako.create({ pickup_at: pickupAt })).status()).toBe(400);
  expect((await hanako.create({ pickup_at: pickupAt, kind: 'both' })).status()).toBe(400);

  // 迎え
  const pickup = (await (await hanako.create({ kind: 'pickup', pickup_at: pickupAt, pickup_place: '学校', destination: '自宅' })).json()).data;
  expect(pickup).toMatchObject({ kind: 'pickup', status: 'open' });
  expect((await taro.act(pickup.id, 'change_place', { pickup_place: '公園' })).status()).toBe(403); // 引き受ける前
  const assigned = (await (await taro.act(pickup.id, 'assign')).json()).data;
  expect((await getDoc(`reservations/${assigned.reservation_id}`))?.destination.stringValue).toBe('学校');
  expect((await hanako.act(pickup.id, 'change_place', { pickup_place: '公園' })).status()).toBe(403); // 依頼者は担当者ではない
  expect((await taro.act(pickup.id, 'change_place', { pickup_place: '  ' })).status()).toBe(400);
  expect((await taro.act(pickup.id, 'change_place', { pickup_place: '公園' })).status()).toBe(200);
  expect((await hanako.list()).find((r) => r.id === pickup.id)).toMatchObject({ pickup_place: '公園', can_cancel: true });
  expect((await getDoc(`reservations/${assigned.reservation_id}`))?.destination.stringValue).toBe('公園');

  // 担当者は取り消せないが、辞退はできる。取り消しは依頼した本人だけ
  expect((await taro.act(pickup.id, 'cancel')).status()).toBe(403);
  expect((await taro.act(pickup.id, 'unassign')).status()).toBe(200);
  expect((await taro.act(pickup.id, 'cancel')).status()).toBe(403);
  expect((await taro.list()).find((r) => r.id === pickup.id)).toMatchObject({ can_cancel: false });
  expect((await hanako.act(pickup.id, 'cancel')).status()).toBe(200);
  expect(await getDoc(`reservations/${assigned.reservation_id}`)).toBeNull();

  // 送りは担当者でも迎え場所を変更できない
  const dropoff = (await (await hanako.create({ kind: 'dropoff', pickup_at: pickupAt, destination: '駅' })).json()).data;
  expect((await taro.act(dropoff.id, 'assign')).status()).toBe(200);
  expect((await taro.act(dropoff.id, 'change_place', { pickup_place: '公園' })).status()).toBe(400);
  expect((await hanako.act(dropoff.id, 'cancel')).status()).toBe(200);

  // 種別を持たない以前の依頼も、一覧表示・引き受け・辞退・取り消しができる
  const legacy = (await (await hanako.create({ kind: 'pickup', pickup_at: pickupAt, pickup_place: '駅' })).json()).data;
  await patchField(`ride_requests/${legacy.id}`, 'kind');
  expect((await taro.list()).find((r) => r.id === legacy.id)).toMatchObject({ kind: null, pickup_place: '駅' });
  expect((await taro.act(legacy.id, 'assign')).status()).toBe(200);
  expect((await taro.act(legacy.id, 'change_place', { pickup_place: '公園' })).status()).toBe(400);
  expect((await taro.act(legacy.id, 'unassign')).status()).toBe(200);
  expect((await hanako.act(legacy.id, 'cancel')).status()).toBe(200);
});

test('LINE webhook: 送り・迎え付きで依頼でき、取り消しは依頼した本人のみ', async ({ request }) => {
  // 送信はダミーのトークンで失敗するため、実際の LINE には届かない（結果は Firestore で確認する）
  const [taro] = await runQuery('profiles', 'email', TARO.email);
  const [hanako] = await runQuery('profiles', 'email', HANAKO.email);
  const lineId = { taro: `U-taro-${RUN}`, hanako: `U-hanako-${RUN}` };
  const send = async (userId: string, event: Record<string, unknown>) => {
    const body = JSON.stringify({ events: [{ replyToken: 'dummy', source: { type: 'user', userId }, ...event }] });
    const signature = crypto.createHmac('sha256', 'e2e-dummy-secret').update(body).digest('base64');
    const res = await request.post('/api/line/webhook', { headers: { 'x-line-signature': signature, 'Content-Type': 'application/json' }, data: body });
    expect(res.status()).toBe(200);
  };
  const say = (userId: string, text: string) => send(userId, { type: 'message', message: { type: 'text', text } });
  const tap = (userId: string, data: string) => send(userId, { type: 'postback', postback: { data } });
  const mine = () => runQuery('ride_requests', 'requester.line_user_id', lineId.hanako);

  await patchField(`profiles/${taro.id}`, 'line_user_id', lineId.taro);
  await patchField(`profiles/${hanako.id}`, 'line_user_id', lineId.hanako);
  try {
    const [, month, day] = jstYmd(9).split('-').map(Number);
    // 種別がない文では依頼を作らず、送り・迎えを選んでもらう
    await say(lineId.hanako, `送迎 ${month}/${day} 15:00 駅まで`);
    expect(await mine()).toHaveLength(0);
    await tap(lineId.hanako, `action=ride_new&kind=dropoff&at=${jstYmd(9)}T15:00&note=${encodeURIComponent('駅まで')}`);
    await say(lineId.hanako, `送迎 迎え ${month}/${day} 18:00 学校`);

    const rides = await mine();
    expect(rides).toHaveLength(2);
    const dropoff = rides.find((r) => r.fields.kind.stringValue === 'dropoff')!;
    const pickup = rides.find((r) => r.fields.kind.stringValue === 'pickup')!;
    expect(dropoff.fields.destination.stringValue).toBe('駅');
    expect(pickup.fields.pickup_place.stringValue).toBe('学校');

    // 本人以外は、担当者でも取り消せない
    await tap(lineId.taro, `action=ride_assign&id=${pickup.id}`);
    await tap(lineId.taro, `action=ride_cancel&id=${pickup.id}`);
    await tap(lineId.taro, `action=ride_cancel&id=${dropoff.id}`);
    expect((await getDoc(`ride_requests/${pickup.id}`))?.status.stringValue).toBe('assigned');
    expect((await getDoc(`ride_requests/${dropoff.id}`))?.status.stringValue).toBe('open');
    for (const r of rides) await tap(lineId.hanako, `action=ride_cancel&id=${r.id}`);
    for (const r of rides) expect((await getDoc(`ride_requests/${r.id}`))?.status.stringValue).toBe('cancelled');
  } finally {
    await patchField(`profiles/${taro.id}`, 'line_user_id');
    await patchField(`profiles/${hanako.id}`, 'line_user_id');
  }
});

test('今後の一覧: 「自分」で絞り込める', async () => {
  await hanakoPage.reload();
  await hanakoPage.getByTestId('view-list').click();
  const list = hanakoPage.getByTestId('upcoming-list');
  const all = await list.getByTestId('upcoming-item').count();
  await list.getByRole('button', { name: '自分', exact: true }).click();
  const mine = await list.getByTestId('upcoming-item').count();
  expect(mine).toBeLessThan(all);
  await hanakoPage.getByTestId('view-day').click();
});

test('予約の編集と削除', async () => {
  await hanakoPage.getByTestId(`day-${TOMORROW}`).click();
  const card = hanakoPage.getByTestId('reservation-card').filter({ hasText: '10:00' });
  await card.getByRole('button', { name: '編集' }).click();
  const sheet = hanakoPage.getByTestId('reservation-sheet');
  await expect(sheet).toContainText('予約を編集');
  await sheet.getByTestId('res-end').fill('13:00');
  await expect(sheet.getByTestId('availability-ok')).toBeVisible();
  await sheet.getByTestId('submit-reservation').click();
  await expect(sheet).toBeHidden();
  await expect(hanakoPage.getByTestId('reservation-card').filter({ hasText: '13:00' })).toHaveCount(1);

  await hanakoPage.getByTestId('reservation-card').filter({ hasText: '13:00' }).getByRole('button', { name: '編集' }).click();
  await sheet.getByTestId('delete-reservation').click();
  await expect(sheet).toBeHidden();
  await expect(hanakoPage.getByTestId('reservation-card')).toHaveCount(1);
});

test('日付ストリップとスワイプで日付を切り替えられる', async () => {
  const today = jstYmd(0);
  await hanakoPage.getByRole('button', { name: '今日', exact: true }).click();
  const label = hanakoPage.getByTestId('selected-date-label');
  const todayLabel = await label.innerText();

  const timeline = hanakoPage.getByTestId('timeline').or(hanakoPage.getByTestId('timeline-empty'));
  const box = (await timeline.first().boundingBox())!;
  await hanakoPage.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
  await hanakoPage.mouse.down();
  await hanakoPage.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 12 });
  await hanakoPage.mouse.up();
  await expect(label).not.toHaveText(todayLabel);
  await expect(hanakoPage.getByTestId(`day-${jstYmd(1)}`)).toBeVisible();
  expect(today).not.toEqual(jstYmd(1));
});

test('読み込み中は全画面スケルトンが表示される', async () => {
  const cdp = await hanakoPage.context().newCDPSession(hanakoPage);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 1500,
    downloadThroughput: 200 * 1024,
    uploadThroughput: 200 * 1024,
  });
  await hanakoPage.goto('/', { waitUntil: 'commit' });
  await expect(hanakoPage.getByTestId('dashboard-skeleton')).toBeVisible({ timeout: 20_000 });
  await snap(hanakoPage, '08-skeleton');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await expect(hanakoPage.getByTestId('dashboard')).toBeVisible({ timeout: 30_000 });
  await expect(hanakoPage.getByTestId('dashboard-skeleton')).toHaveCount(0);
});

test('設定画面: LINE 連携欄・カレンダー同期が表示され、ログアウトできる', async () => {
  await hanakoPage.getByTestId('open-settings').click();
  await expect(hanakoPage.getByTestId('settings-screen')).toBeVisible();
  await expect(hanakoPage.getByTestId('line-settings')).toContainText('連携コードを発行');
  await expect(hanakoPage.getByLabel('カレンダー購読 URL')).toHaveValue(/\/api\/calendar\/ics\?token=/);
  await hanakoPage.getByTestId('logout').click();
  await expect(hanakoPage.getByTestId('auth-screen')).toBeVisible();
});

test('ログインすると予約画面へ移動する', async () => {
  await hanakoPage.getByTestId('auth-email').fill(HANAKO.email);
  await hanakoPage.getByTestId('auth-password').fill(HANAKO.password);
  await hanakoPage.getByTestId('auth-submit').click();
  await expect(hanakoPage.getByTestId('dashboard')).toBeVisible();
  await expect(hanakoPage.getByTestId('my-next-time')).toHaveText('明日 08:00–09:00');
});

test('リリースノート配信 API: 認証・ドライラン・二重配信防止', async ({ request }) => {
  const unauthorized = await request.post('/api/line/release-notes');
  expect(unauthorized.status()).toBe(401);

  const headers = { Authorization: 'Bearer e2e-cron-secret' };
  const dry = await request.post('/api/line/release-notes?dry_run=1', { headers });
  expect(dry.status()).toBe(200);
  const dryBody = await dry.json();
  expect(dryBody).toMatchObject({ success: true, dry_run: true, recipients: 0 });
  expect(dryBody.message.type).toBe('flex');
  expect(dryBody.message.altText).toContain('LINE から送迎をもっと簡単に依頼できるようになりました');
  expect(dryBody.message.altText).toContain('v1.4.0');
  expect(dryBody.message.contents.hero.url).toBe(dryBody.image_url);

  const image = await request.get(dryBody.image_url);
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toContain('image/png');

  const first = await (await request.post('/api/line/release-notes', { headers })).json();
  expect(first).toMatchObject({ success: true, recipients: 0 });
  const second = await (await request.post('/api/line/release-notes', { headers })).json();
  expect(second).toMatchObject({ success: true, skipped: true, reason: 'already_sent' });
});
