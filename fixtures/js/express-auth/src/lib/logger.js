export function log(level, message) {
  console[level](`[${new Date().toISOString()}] ${message}`);
}
