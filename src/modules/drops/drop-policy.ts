import { conflict } from "../../shared/errors.js";

export interface ReservableDropState {
  status: string;
  startsAt: Date;
  endsAt: Date | null;
}

export function assertDropReservable(drop: ReservableDropState, now = new Date()): void {
  if (!(["PUBLISHED", "SOLD_OUT"] as string[]).includes(drop.status)) {
    throw conflict("DROP_NOT_PUBLISHED", "This drop is not open for reservations");
  }
  if (now < drop.startsAt) {
    throw conflict("DROP_NOT_STARTED", "This drop has not started yet");
  }
  if (drop.endsAt && now >= drop.endsAt) {
    throw conflict("DROP_ENDED", "This drop has ended");
  }
  if (drop.status === "SOLD_OUT") {
    throw conflict("SOLD_OUT", "This drop is sold out");
  }
}
