/** 送迎の種別・場所の表記（画面・サーバー共通） */

/** dropoff = 送り（送っていく）、pickup = 迎え（迎えに行く） */
export type RideKind = 'dropoff' | 'pickup';

export const RIDE_KIND_LABEL: Record<RideKind, string> = { dropoff: '送り', pickup: '迎え' };

/** 不正な値・種別を持たない以前の依頼は null */
export const parseRideKind = (v: unknown): RideKind | null => (v === 'dropoff' || v === 'pickup' ? v : null);

/** 種別の表示名（種別を持たない以前の依頼は「送迎」） */
export const rideKindLabel = (kind: RideKind | null | undefined) => (kind ? RIDE_KIND_LABEL[kind] : '送迎');

/** pickup_place（乗る場所）と destination（降りる場所）の項目名 */
export const ridePlaceLabels = (kind: RideKind | null | undefined): { from: string; to: string } =>
  kind === 'pickup'
    ? { from: '迎え場所', to: '行き先' }
    : kind === 'dropoff'
      ? { from: '出発場所', to: '送り先' }
      : { from: '迎え先', to: '行き先' };

export const RIDE_PLACE_MAX = 60;
