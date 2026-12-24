export function Shell({ children }) {
  return <main>{children}</main>;
}
export function Guard({ children }) {
  return isSignedIn() ? children : null;
}
export function Allow({ children }) {
  return children;
}
export function Home() {
  return loadHome();
}
export function Patients() {
  return null;
}
export function Patient() {
  return null;
}
export function Settings() {
  return null;
}
export function NotFound() {
  return null;
}

function isSignedIn() {
  return true;
}
function loadHome() {
  return null;
}
