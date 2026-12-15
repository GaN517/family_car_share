import type { RideKind } from './rides';

export interface Vehicle {
  id: string;
  name: string;
  color: string;
}

export interface ReservationView {
  id: string;
  vehicle_id: string;
  user_id: string;
  start_time: string;
  end_time: string;
  invited_emails: string[];
  destination?: string;
  purpose?: string;
  series_id?: string | null;
  recurrence_text?: string | null;
  profiles?: { name: string; email: string };
}

/** 送迎依頼（/api/rides の応答） */
export interface RideView {
  id: string;
  /** 送り / 迎え（種別を持たない以前の依頼は null） */
  kind: RideKind | null;
  pickup_at: string;
  pickup_place: string;
  destination: string;
  note: string;
  status: 'open' | 'assigned' | 'cancelled';
  requester_name: string;
  requester_uid: string | null;
  assignee_uid: string | null;
  assignee_name: string;
  vehicle_id: string | null;
  vehicle_name: string;
  reservation_id: string | null;
  source: 'line' | 'app';
  /** ログイン中のユーザーが依頼した本人か（取り消しできるか） */
  can_cancel: boolean;
}
