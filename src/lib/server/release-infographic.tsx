import { ImageResponse } from 'next/og';
import type { InfographicIcon, ReleaseInfographic, ReleaseNote } from '@/lib/release-notes';
import type { LineMessage } from './line';

/**
 * リリースノートのインフォグラフィック（LINE 配信用の PNG とメッセージ）
 *
 * LINE のトークでは画面幅の約 1/3 に縮小されるため、文字は 32px 以上にしています。
 */

const APP_NAME = 'Family Car Share';
/** Flex Message の画像は幅 1024px まで */
const WIDTH = 1024;
const PADDING = 48;
const HEADER_HEIGHT = 432;
const FLOW_HEIGHT = 400;
const CARD_HEIGHT = 168;
const GAP = 20;

const COLORS = { accent: '#0a84ff', accentDark: '#0060d1', tint: '#e5f2ff', ink: '#0b1220', sub: '#475569', bg: '#eef4fb' };

/** lucide のアイコン（画像生成では React コンポーネント版を使えないため、パスだけを持つ） */
const ICONS: Record<InfographicIcon, React.ReactNode> = {
  smartphone: [<rect key="a" width="14" height="20" x="5" y="2" rx="2" />, <path key="b" d="M12 18h.01" />],
  'map-pin': [
    <path key="a" d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />,
    <circle key="b" cx="12" cy="10" r="3" />,
  ],
  'calendar-check': [
    <path key="a" d="M8 2v3M16 2v3M3 9h18M9 15l2 2 4-4" />,
    <rect key="b" x="3" y="3" width="18" height="18" rx="2" />,
  ],
  message: <path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" />,
  list: <path d="M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13" />,
  users: [
    <path key="a" d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0-3-3.87" />,
    <circle key="b" cx="9" cy="7" r="4" />,
  ],
  bell: <path d="M10.268 21a2 2 0 0 0 3.464 0M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />,
  type: <path d="M12 4v16M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M9 20h6" />,
  wrench: (
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z" />
  ),
  sparkles: [
    <path
      key="a"
      d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 4h-4"
    />,
    <circle key="b" cx="4" cy="20" r="2" />,
  ],
  car: [
    <path
      key="a"
      d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2M9 17h6"
    />,
    <circle key="b" cx="7" cy="17" r="2" />,
    <circle key="c" cx="17" cy="17" r="2" />,
  ],
};

const Icon = ({ name, size, color }: { name: InfographicIcon; size: number; color: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {ICONS[name]}
  </svg>
);

const imageHeight = (info: ReleaseInfographic) =>
  HEADER_HEIGHT + (info.flow ? FLOW_HEIGHT + GAP : 0) + info.highlights.length * (CARD_HEIGHT + GAP) - GAP + PADDING;

/** 画像で使う文字だけを含む Noto Sans JP を取得します（日本語フォント全体は数 MB あるため） */
async function loadFont(weight: 500 | 700 | 900, text: string): Promise<ArrayBuffer> {
  const chars = [...new Set(text)].sort().join('');
  const css = await fetch(`https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@${weight}&text=${encodeURIComponent(chars)}`);
  const url = css.ok ? (await css.text()).match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1] : undefined;
  const font = url ? await fetch(url) : undefined;
  if (!font?.ok) throw new Error(`リリースノート画像のフォントを取得できません (weight=${weight})`);
  return font.arrayBuffer();
}

/** インフォグラフィックの PNG を生成します */
export async function renderReleaseInfographic(note: ReleaseNote, info: ReleaseInfographic): Promise<ImageResponse> {
  const date = note.date.replace(/-/g, '.');
  const text = [APP_NAME, `v${note.version}`, date, JSON.stringify(info), '0123456789'].join('');
  const weights = [500, 700, 900] as const;
  const fonts = await Promise.all(
    weights.map(async (weight) => ({ name: 'Noto Sans JP', weight, style: 'normal' as const, data: await loadFont(weight, text) }))
  );

  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', backgroundColor: COLORS.bg, color: COLORS.ink, fontFamily: 'Noto Sans JP' }}>
        {/* 見出しの青い背景（流れのカードに少し重ねる） */}
        <div
          style={{
            display: 'flex',
            position: 'absolute',
            top: 0,
            left: 0,
            width: WIDTH,
            height: HEADER_HEIGHT + (info.flow ? 120 : -GAP),
            backgroundImage: `linear-gradient(160deg, ${COLORS.accent}, ${COLORS.accentDark})`,
          }}
        />

        <div style={{ display: 'flex', flexDirection: 'column', height: HEADER_HEIGHT, padding: `${PADDING}px ${PADDING}px 0`, color: '#fff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 34, fontWeight: 700 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <Icon name="car" size={52} color="#fff" />
              <span style={{ marginLeft: 16 }}>{APP_NAME}</span>
            </div>
            <span>{date}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 34 }}>
            <div style={{ display: 'flex', padding: '4px 24px 8px', borderRadius: 999, backgroundColor: '#fff', color: COLORS.accentDark, fontSize: 38, fontWeight: 900 }}>
              {`v${note.version}`}
            </div>
          </div>
          <div style={{ display: 'flex', marginTop: 14, fontSize: 70, fontWeight: 900, lineHeight: 1.25, whiteSpace: 'pre-wrap' }}>{info.headline}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', padding: `0 ${PADDING}px`, gap: GAP }}>
          {info.flow && (
            <div style={{ display: 'flex', flexDirection: 'column', height: FLOW_HEIGHT, padding: '30px 24px 0', borderRadius: 36, backgroundColor: '#fff' }}>
              <div style={{ display: 'flex', justifyContent: 'center', fontSize: 38, fontWeight: 700, color: COLORS.accentDark }}>{info.flow.heading}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
                {info.flow.steps.slice(0, 3).flatMap((step, i) => [
                  ...(i > 0
                    ? [
                        <div key={`arrow-${i}`} style={{ display: 'flex', marginTop: 48 }}>
                          <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke={COLORS.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                            <path d="m9 18 6-6-6-6" />
                          </svg>
                        </div>,
                      ]
                    : []),
                  <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 260 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 140, height: 140, borderRadius: 70, backgroundColor: COLORS.accent }}>
                      <Icon name={step.icon} size={76} color="#fff" />
                    </div>
                    <div style={{ display: 'flex', marginTop: 16, fontSize: 38, fontWeight: 700, lineHeight: 1.35, textAlign: 'center', whiteSpace: 'pre-wrap' }}>{step.title}</div>
                  </div>,
                ])}
              </div>
            </div>
          )}

          {info.highlights.map((h) => (
            <div key={h.title} style={{ display: 'flex', alignItems: 'center', height: CARD_HEIGHT, padding: '0 32px', borderRadius: 32, backgroundColor: '#fff' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 104, height: 104, borderRadius: 28, backgroundColor: COLORS.tint }}>
                <Icon name={h.icon} size={58} color={COLORS.accentDark} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, marginLeft: 28 }}>
                <div style={{ display: 'flex', fontSize: 42, fontWeight: 700, lineHeight: 1.3 }}>{h.title}</div>
                <div style={{ display: 'flex', marginTop: 6, fontSize: 33, fontWeight: 500, lineHeight: 1.3, color: COLORS.sub }}>{h.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    ),
    { width: WIDTH, height: imageHeight(info), fonts }
  );
}

export const releaseImageUrl = (note: ReleaseNote, appUrl: string) => `${appUrl}/release-notes/${note.version}/image.png`;

/** 画像を全面に表示し、タップで拡大・下のボタンでアプリを開けるメッセージ */
export function releaseNoteMessage(note: ReleaseNote & { infographic: ReleaseInfographic }, appUrl: string): LineMessage {
  const url = releaseImageUrl(note, appUrl);
  return {
    type: 'flex',
    // 通知欄・トーク一覧に表示される文言
    altText: `🚗 v${note.version} ${note.title}`.slice(0, 400),
    contents: {
      type: 'bubble',
      size: 'giga',
      hero: {
        type: 'image',
        url,
        size: 'full',
        aspectRatio: `${WIDTH}:${imageHeight(note.infographic)}`,
        aspectMode: 'cover',
        action: { type: 'uri', label: '画像を拡大', uri: url },
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '12px',
        contents: [{ type: 'button', height: 'sm', style: 'primary', color: COLORS.accent, action: { type: 'uri', label: 'アプリを開く', uri: appUrl } }],
      },
    },
  };
}
