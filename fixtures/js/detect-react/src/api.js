import axios from 'axios';

export function createBooking(data) {
  return axios.post('/bookings', data);
}

export function cancelBooking(id) {
  return axios.delete(`/bookings/${id}`);
}
