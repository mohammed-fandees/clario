import React, { lazy, memo } from 'react';
import { BookingForm } from './booking-form.jsx';

const Bookings = lazy(() => import('./pages/bookings.jsx').then((m) => ({ default: m.Bookings })));
const About = lazy(() => import('./pages/about.jsx'));

const Header = memo(function Header({ title }) {
  return <h1>{title}</h1>;
});

const Search = React.forwardRef((props, ref) => <input ref={ref} />);

export function App() {
  return (
    <>
      <Header title="Bookings" />
      <Search />
      <BookingForm />
      <Bookings />
      <About />
    </>
  );
}
