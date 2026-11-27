import { randomBytes } from 'node:crypto';

export function gerarIdCurto(): string {
  return randomBytes(4).toString('hex');
}
