export function parse(text) {
  return helper(text);
}

function helper(text) {
  return text.trim();
}

export function format(text) {
  return parse(text).toUpperCase();
}

export class Slugger {
  slug(text) {
    return format(text);
  }
}
