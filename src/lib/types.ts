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
}
