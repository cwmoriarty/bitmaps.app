export interface PdfRasterPage {
  widthPt: number;
  heightPt: number;
  imgW: number;
  imgH: number;
  jpegBytes: Uint8Array;
}

const ASCII = new TextEncoder();

function encodeAscii(str: string): Uint8Array {
  return ASCII.encode(str);
}

/**
 * Minimal, spec-compliant PDF 1.4 multi-page raster writer with zero external dependencies.
 * Embeds each page as an exact physical-dimension DCTDecode (JPEG) XObject so macOS Preview,
 * Adobe Acrobat, Chrome, and printers render 1:1 physical page sizes cleanly.
 */
export function buildMultiPagePdf(
  pages: ReadonlyArray<PdfRasterPage>,
  meta?: { title?: string; creator?: string }
): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build PDF with zero pages.');
  }

  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushStr = (str: string) => pushBytes(encodeAscii(str));

  // Header + binary comment bytes per PDF 1.4 spec section 3.4.1
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object layout:
  // 1: Catalog
  // 2: Pages root
  // 3: Info dictionary
  // For each page i (0..N-1):
  //   base = 4 + i * 3
  //   base + 0: Page object
  //   base + 1: Content stream
  //   base + 2: Image XObject (/DCTDecode)
  const totalObjects = 3 + pages.length * 3;
  const offsets = new Int32Array(totalObjects + 1);

  const startObj = (id: number) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages root
  const kidRefs = pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ');
  startObj(2);
  pushStr(`<< /Type /Pages /Count ${pages.length} /Kids [${kidRefs}] >>\nendobj\n`);

  // 3: Info dictionary
  const escapePdfStr = (s: string) =>
    s.replace(/[^\x20-\x7e]/g, ' ').replace(/([\\()])/g, '\\$1').slice(0, 120);
  const titleStr = escapePdfStr(meta?.title || 'bitmaps.app Poster');
  const creatorStr = escapePdfStr(meta?.creator || 'bitmaps.app');
  startObj(3);
  pushStr(`<< /Title (${titleStr}) /Creator (${creatorStr}) /Producer (bitmaps.app) >>\nendobj\n`);

  // Page triples
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageId = 4 + i * 3;
    const contentId = pageId + 1;
    const imgId = pageId + 2;
    const wStr = p.widthPt.toFixed(2);
    const hStr = p.heightPt.toFixed(2);

    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wStr} ${hStr}] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    const streamStr = `q\n${wStr} 0 0 ${hStr} 0 0 cm\n/Im0 Do\nQ\n`;
    const streamBytes = encodeAscii(streamStr);
    startObj(contentId);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream\nendobj\n');

    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${Math.round(p.imgW)} /Height ${Math.round(p.imgH)} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.92
): Promise<Uint8Array> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
    });
    if (blob) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
