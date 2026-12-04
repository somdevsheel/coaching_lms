import { sniffBytes } from './sniff';
import { masterPlaylist, pickRenditions } from './transcoder';
import { assertKey, contentDisposition, UrlSigner } from './storage';
import type { AppConfig } from '../config/app-config.service';

const signer = new UrlSigner({ get: () => 'k'.repeat(40) } as unknown as AppConfig);

describe('sniffBytes', () => {
  it('identifies accepted formats from their signatures', () => {
    expect(sniffBytes(Buffer.from('%PDF-1.7'))?.mime).toBe('application/pdf');
    expect(sniffBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.kind).toBe('IMAGE');
    expect(sniffBytes(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))?.mime).toBe('image/webp');
    expect(sniffBytes(Buffer.from('\0\0\0\x18ftypisom'))?.mime).toBe('video/mp4');
    expect(sniffBytes(Buffer.from('\0\0\0\x14ftypqt  '))?.mime).toBe('video/quicktime');
    expect(sniffBytes(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))?.kind).toBe('VIDEO');
  });

  it('rejects everything else, including HEIC and look-alikes', () => {
    expect(sniffBytes(Buffer.from('<html><script>'))).toBeNull();
    expect(sniffBytes(Buffer.from('\0\0\0\x18ftypheic'))).toBeNull();
    expect(sniffBytes(Buffer.from('PK\x03\x04'))).toBeNull();
    expect(sniffBytes(Buffer.alloc(0))).toBeNull();
  });
});

describe('renditions', () => {
  it('never upscales and always yields at least one rendition', () => {
    expect(pickRenditions(1080).map((r) => r.height)).toEqual([240, 360, 480, 720, 1080]);
    expect(pickRenditions(720).map((r) => r.height)).toEqual([240, 360, 480, 720]);
    expect(pickRenditions(241).map((r) => r.height)).toEqual([240]);
    expect(pickRenditions(200).map((r) => r.height)).toEqual([200]);
  });

  it('writes a master playlist with even widths', () => {
    const m = masterPlaylist(pickRenditions(720), 16 / 9);
    expect(m).toContain('RESOLUTION=640x360');
    expect(m).toContain('RESOLUTION=1280x720');
    expect(m.trim().split('\n').at(-1)).toBe('720/index.m3u8');
  });
});

describe('UrlSigner', () => {
  it('round-trips and binds tokens to a purpose', () => {
    const tok = signer.sign('hls', { m: 'x' }, 60);
    expect(signer.verify('hls', tok)).toMatchObject({ m: 'x' });
    expect(signer.verify('file', tok)).toBeNull();
  });

  it('rejects expired and altered tokens', () => {
    expect(signer.verify('hls', signer.sign('hls', { m: 'x' }, -1))).toBeNull();
    const [body, mac] = signer.sign('hls', { m: 'x' }, 60).split('.');
    const evil = Buffer.from(JSON.stringify({ m: 'y', exp: 9e9 })).toString('base64url');
    expect(signer.verify('hls', `${evil}.${mac}`)).toBeNull();
    expect(signer.verify('hls', `${body}.${mac}.x`)).toBeNull();
  });
});

describe('storage helpers', () => {
  it('rejects traversal in keys', () => {
    expect(() => assertKey('media/2026/01/a/original.mp4')).not.toThrow();
    for (const bad of ['../etc/passwd', 'a/../../b', '/abs', 'a//b', 'a\\b'])
      expect(() => assertKey(bad)).toThrow();
  });

  it('encodes non-ASCII download names safely', () => {
    expect(contentDisposition('attachment', 'नोट्स "1".pdf')).toBe(
      `attachment; filename="_____ _1_.pdf"; filename*=UTF-8''${encodeURIComponent('नोट्स "1".pdf')}`,
    );
  });
});
