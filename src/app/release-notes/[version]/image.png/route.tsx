import { RELEASE_NOTES } from '@/lib/release-notes';
import { renderReleaseInfographic } from '@/lib/server/release-infographic';

// ビルド時に生成して静的ファイルとして配信する（LINE からの取得を速く確実にするため）
export const dynamic = 'force-static';
export const dynamicParams = false;

export const generateStaticParams = () =>
  RELEASE_NOTES.filter((n) => n.infographic).map((n) => ({ version: n.version }));

/** LINE で配信するリリースノートのインフォグラフィック  GET /release-notes/{version}/image.png */
export async function GET(_request: Request, { params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  const note = RELEASE_NOTES.find((n) => n.version === version);
  if (!note?.infographic) return new Response('Not Found', { status: 404 });
  return renderReleaseInfographic(note, note.infographic);
}
