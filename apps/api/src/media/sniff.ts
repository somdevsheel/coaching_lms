import { open } from 'node:fs/promises';

export type SniffedKind = 'DOCUMENT' | 'IMAGE' | 'VIDEO';
export interface Sniffed {
  mime: string;
  ext: string;
  kind: SniffedKind;
}

/**
 * Identifies a file from its leading bytes. The client-supplied name and Content-Type are never
 * trusted: only these formats are accepted, and the stored MIME type is the sniffed one.
 */
export function sniffBytes(b: Buffer): Sniffed | null {
  const at = (offset: number, sig: number[]) =>
    b.length >= offset + sig.length && sig.every((v, i) => b[offset + i] === v);
  const ascii = (offset: number, s: string) => at(offset, [...Buffer.from(s, 'ascii')]);

  if (ascii(0, '%PDF-')) return { mime: 'application/pdf', ext: 'pdf', kind: 'DOCUMENT' };
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { mime: 'image/png', ext: 'png', kind: 'IMAGE' };
  if (at(0, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg', kind: 'IMAGE' };
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP'))
    return { mime: 'image/webp', ext: 'webp', kind: 'IMAGE' };
  if (ascii(4, 'ftyp')) {
    const brand = b.subarray(8, 12).toString('ascii');
    if (brand === 'qt  ') return { mime: 'video/quicktime', ext: 'mov', kind: 'VIDEO' };
    // HEIF/AVIF images share the ISO-BMFF container; they are not accepted as video.
    if (/^(heic|heix|mif1|msf1|avif|avis)$/.test(brand)) return null;
    return { mime: 'video/mp4', ext: 'mp4', kind: 'VIDEO' };
  }
  if (at(0, [0x1a, 0x45, 0xdf, 0xa3])) return { mime: 'video/webm', ext: 'webm', kind: 'VIDEO' };
  return null;
}

export async function sniffFile(path: string): Promise<Sniffed | null> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(32);
    const { bytesRead } = await fh.read(buf, 0, 32, 0);
    return sniffBytes(buf.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}
