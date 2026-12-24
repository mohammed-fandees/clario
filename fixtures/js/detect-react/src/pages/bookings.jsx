import { cancelBooking } from '../api.js';

export function Bookings() {
  return <button onClick={() => cancelBooking(1)}>Cancel</button>;
}
