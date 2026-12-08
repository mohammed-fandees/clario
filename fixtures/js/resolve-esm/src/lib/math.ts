export const add = (a: number, b: number) => a + b;
export function sub(a: number, b: number) {
  return a - b;
}
export default function mul(a: number, b: number) {
  return a * b;
}
export interface Shape {
  sides: number;
}
export type Unit = 'cm' | 'in';
