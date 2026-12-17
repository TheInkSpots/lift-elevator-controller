import { LevelSpec, PlayMode, PolicyConfig } from '../types/game';

export interface SharePayload {
  v: 1;
  levelId: string;
  mode: PlayMode;
  policy?: PolicyConfig;
  code?: string;
  customLevel?: LevelSpec;
}

function toBase64Unicode(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Unicode(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeShareHash(payload: SharePayload): string {
  const json = JSON.stringify(payload);
  return `#s90=${toBase64Unicode(json)}`;
}

export function decodeShareHash(hash: string): SharePayload | null {
  if (!hash || !hash.startsWith('#s90=')) return null;
  try {
    const raw = hash.slice(5);
    const json = fromBase64Unicode(raw);
    const parsed = JSON.parse(json) as SharePayload;
    if (parsed && parsed.v === 1 && parsed.levelId) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildShareUrl(payload: SharePayload): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}${encodeShareHash(payload)}`;
}
