import { arrayBufferToBase64 } from './base64';

const enc = (s: string) => arrayBufferToBase64(Uint8Array.from(Array.from(s).map(c => c.charCodeAt(0))).buffer);

describe('arrayBufferToBase64', () => {
  it('matches the RFC 4648 test vectors', () => {
    expect(enc('')).toBe('');
    expect(enc('f')).toBe('Zg==');
    expect(enc('fo')).toBe('Zm8=');
    expect(enc('foo')).toBe('Zm9v');
    expect(enc('foob')).toBe('Zm9vYg==');
    expect(enc('fooba')).toBe('Zm9vYmE=');
    expect(enc('foobar')).toBe('Zm9vYmFy');
  });

  it('handles arbitrary binary bytes', () => {
    expect(arrayBufferToBase64(Uint8Array.from([0, 255, 128, 1]).buffer)).toBe('AP+AAQ==');
  });
});
