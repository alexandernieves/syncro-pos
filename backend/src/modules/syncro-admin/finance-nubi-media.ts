import sharp from 'sharp';

export type RenderedCardSpec = {
  title: string;
  subtitle?: string;
  theme?: 'dark' | 'orange' | 'emerald';
  metrics?: { label: string; value: string; accent?: boolean }[];
  bars?: { label: string; value: number; displayValue?: string }[];
  highlights?: string[];
  footer?: string;
};

export type ExecutivePdfSpec = {
  docType?: 'collection_notice' | 'executive_report' | 'statement';
  title: string;
  subtitle?: string;
  recipientName?: string;
  recipientInfo?: string;
  date?: string;
  summaryMetrics?: { label: string; value: string }[];
  columns?: string[];
  rows?: string[][];
  totalLabel?: string;
  totalValue?: string;
  notes?: string;
};

function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number, maxLines = 4): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length <= maxChars) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = w.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

/**
 * Renders a crisp 1080px-wide PNG card/chart from structured metrics, bar charts, or highlights.
 */
export async function renderCardImagePng(spec: RenderedCardSpec): Promise<Buffer> {
  const width = 1080;
  const pad = 64;
  const theme = spec.theme || 'dark';
  const palette = theme === 'orange'
    ? { bg1: '#23130D', bg2: '#3D1D11', card: 'rgba(255,255,255,0.08)', stroke: 'rgba(255,255,255,0.16)', accent: '#F26B3A', text: '#FFFFFF', muted: '#F4CFC1' }
    : theme === 'emerald'
      ? { bg1: '#0B1915', bg2: '#122B24', card: 'rgba(255,255,255,0.07)', stroke: 'rgba(255,255,255,0.14)', accent: '#22C55E', text: '#FFFFFF', muted: '#B8DDD0' }
      : { bg1: '#11100F', bg2: '#1C1917', card: 'rgba(255,255,255,0.06)', stroke: 'rgba(255,255,255,0.12)', accent: '#F26B3A', text: '#FAF8F5', muted: '#B5AEA6' };

  const titleLines = wrapLines(spec.title || 'Resumen Syncro', 28, 2);
  const subtitleLines = spec.subtitle ? wrapLines(spec.subtitle, 54, 2) : [];
  const metrics = Array.isArray(spec.metrics) ? spec.metrics.slice(0, 6) : [];
  const bars = Array.isArray(spec.bars) ? spec.bars.slice(0, 8) : [];
  const highlights = Array.isArray(spec.highlights) ? spec.highlights.slice(0, 6) : [];

  let y = 76;
  const parts: string[] = [];

  // Header pill + Nubi badge
  parts.push(
    `<rect x="${pad}" y="${y}" width="248" height="36" rx="18" fill="${palette.accent}" fill-opacity="0.18" stroke="${palette.accent}" stroke-opacity="0.55" />`,
    `<circle cx="${pad + 20}" cy="${y + 18}" r="6" fill="${palette.accent}" />`,
    `<text x="${pad + 36}" y="${y + 23}" fill="${palette.accent}" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="700">NUBI · SYNCRO OPS</text>`,
  );
  y += 66;

  for (const line of titleLines) {
    parts.push(`<text x="${pad}" y="${y}" fill="${palette.text}" font-family="DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="700">${escapeXml(line)}</text>`);
    y += 52;
  }
  for (const sub of subtitleLines) {
    parts.push(`<text x="${pad}" y="${y}" fill="${palette.muted}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22">${escapeXml(sub)}</text>`);
    y += 30;
  }
  y += 22;

  // Metrics grid (2 columns)
  if (metrics.length) {
    const cols = metrics.length === 1 ? 1 : 2;
    const gap = 20;
    const cardW = cols === 1 ? width - pad * 2 : Math.floor((width - pad * 2 - gap) / 2);
    const cardH = 128;
    metrics.forEach((m, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = pad + col * (cardW + gap);
      const cy = y + row * (cardH + gap);
      parts.push(
        `<rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="22" fill="${palette.card}" stroke="${m.accent ? palette.accent : palette.stroke}" stroke-width="${m.accent ? 2 : 1.2}" />`,
        `<text x="${cx + 24}" y="${cy + 42}" fill="${palette.muted}" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="600">${escapeXml(m.label.slice(0, 34))}</text>`,
        `<text x="${cx + 24}" y="${cy + 94}" fill="${m.accent ? palette.accent : palette.text}" font-family="DejaVu Sans, Arial, sans-serif" font-size="38" font-weight="700">${escapeXml(m.value.slice(0, 24))}</text>`,
      );
    });
    const rowsCount = Math.ceil(metrics.length / cols);
    y += rowsCount * cardH + (rowsCount - 1) * gap + 32;
  }

  // Horizontal bar chart
  if (bars.length) {
    const maxVal = Math.max(...bars.map(b => Number(b.value) || 0), 1);
    const boxH = 44 + bars.length * 58;
    parts.push(`<rect x="${pad}" y="${y}" width="${width - pad * 2}" height="${boxH}" rx="22" fill="${palette.card}" stroke="${palette.stroke}" />`);
    y += 40;
    const trackX = pad + 260;
    const trackW = width - pad * 2 - 420;
    for (const b of bars) {
      const val = Math.max(0, Number(b.value) || 0);
      const fillW = Math.max(8, Math.round((val / maxVal) * trackW));
      const label = b.label.length > 20 ? `${b.label.slice(0, 19)}…` : b.label;
      const valText = b.displayValue || val.toLocaleString('es-VE');
      parts.push(
        `<text x="${pad + 24}" y="${y + 18}" fill="${palette.text}" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="600">${escapeXml(label)}</text>`,
        `<rect x="${trackX}" y="${y}" width="${trackW}" height="24" rx="12" fill="rgba(255,255,255,0.08)" />`,
        `<rect x="${trackX}" y="${y}" width="${fillW}" height="24" rx="12" fill="${palette.accent}" />`,
        `<text x="${width - pad - 24}" y="${y + 18}" text-anchor="end" fill="${palette.text}" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="700">${escapeXml(valText.slice(0, 16))}</text>`,
      );
      y += 58;
    }
    y += 28;
  }

  // Bullet highlights
  if (highlights.length) {
    const wrapped = highlights.map(h => wrapLines(h, 62, 2));
    const totalLines = wrapped.reduce((s, l) => s + Math.max(1, l.length), 0);
    const boxH = 36 + totalLines * 32 + highlights.length * 10;
    parts.push(`<rect x="${pad}" y="${y}" width="${width - pad * 2}" height="${boxH}" rx="22" fill="${palette.card}" stroke="${palette.stroke}" />`);
    y += 38;
    for (const lines of wrapped) {
      parts.push(`<circle cx="${pad + 28}" cy="${y - 6}" r="5" fill="${palette.accent}" />`);
      for (const line of lines) {
        parts.push(`<text x="${pad + 46}" y="${y}" fill="${palette.text}" font-family="DejaVu Sans, Arial, sans-serif" font-size="20">${escapeXml(line)}</text>`);
        y += 30;
      }
      y += 10;
    }
    y += 22;
  }

  const footerText = spec.footer || 'Generado en tiempo real por Nubi · Jefe de operaciones Syncro';
  y += 12;
  parts.push(`<text x="${pad}" y="${y}" fill="${palette.muted}" font-family="DejaVu Sans, Arial, sans-serif" font-size="16">${escapeXml(footerText.slice(0, 80))}</text>`);
  const height = Math.max(640, y + 54);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${palette.bg1}" />
        <stop offset="100%" stop-color="${palette.bg2}" />
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#bg)" />
    <circle cx="${width - 90}" cy="90" r="180" fill="${palette.accent}" fill-opacity="0.08" />
    ${parts.join('\n    ')}
  </svg>`;

  return sharp(Buffer.from(svg, 'utf8')).png({ compressionLevel: 9 }).toBuffer();
}

/**
 * Sanitizes custom SVG and renders it to PNG using Sharp.
 */
export async function renderSvgImagePng(rawSvg: string): Promise<Buffer> {
  const trimmed = String(rawSvg || '').trim();
  const match = /<svg[\s\S]*<\/svg>/i.exec(trimmed);
  if (!match) throw new Error('SVG inválido para renderizar imagen.');
  const safeSvg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/href\s*=\s*["']https?:[^"']*["']/gi, '');
  return sharp(Buffer.from(safeSvg, 'utf8')).png({ compressionLevel: 9 }).toBuffer();
}

/**
 * Encodes text to PDF WinAnsi/Latin-1 bytes inside parentheses.
 */
function pdfStr(input: string): string {
  const clean = String(input || '')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, '-')
    .replace(/[\r\n\t]+/g, ' ');
  let out = '(';
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code === 0x5c) out += '\\\\';
    else if (code === 0x28) out += '\\(';
    else if (code === 0x29) out += '\\)';
    else if (code >= 0x20 && code <= 0x7e) out += clean[i];
    else if (code >= 0xa0 && code <= 0xff) out += `\\${code.toString(8).padStart(3, '0')}`;
  }
  out += ')';
  return out;
}

/**
 * Pure Node.js Syncro-branded PDF 1.4 generator (Helvetica WinAnsiEncoding, Spanish-ready, multi-page).
 */
export function renderExecutivePdf(spec: ExecutivePdfSpec): Buffer {
  const pageW = 612;
  const pageH = 792;
  const margin = 44;
  const contentW = pageW - margin * 2;
  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = pageH - 46;

  const newPage = (continuation = false) => {
    if (cmds.length) pages.push(cmds);
    cmds = [];
    // Top orange brand bar
    cmds.push('0.949 0.420 0.227 rg', `0 ${pageH - 12} ${pageW} 12 re f`);
    y = pageH - 48;
    if (continuation) {
      cmds.push('0.40 0.38 0.35 rg', `BT /F1 9 Tf ${margin} ${y} Td ${pdfStr(`${spec.title} (continuación)`)} Tj ET`);
      y -= 24;
    }
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < 56) newPage(true);
  };

  newPage(false);

  // Header badge & date
  const docTag = spec.docType === 'collection_notice'
    ? 'AVISO DE COBRO · SYNCRO'
    : spec.docType === 'statement'
      ? 'ESTADO DE CUENTA · SYNCRO'
      : 'REPORTE EJECUTIVO · SYNCRO';
  cmds.push('0.949 0.420 0.227 rg', `BT /F2 9 Tf ${margin} ${y} Td ${pdfStr(docTag)} Tj ET`);
  if (spec.date) {
    cmds.push('0.45 0.43 0.40 rg', `BT /F1 9 Tf ${pageW - margin - 130} ${y} Td ${pdfStr(`Fecha: ${spec.date}`)} Tj ET`);
  }
  y -= 24;

  // Title
  for (const line of wrapLines(spec.title || 'Documento Syncro', 52, 2)) {
    cmds.push('0.10 0.09 0.08 rg', `BT /F2 18 Tf ${margin} ${y} Td ${pdfStr(line)} Tj ET`);
    y -= 22;
  }
  if (spec.subtitle) {
    for (const sub of wrapLines(spec.subtitle, 82, 2)) {
      cmds.push('0.42 0.40 0.37 rg', `BT /F1 10 Tf ${margin} ${y} Td ${pdfStr(sub)} Tj ET`);
      y -= 14;
    }
  }
  y -= 10;

  // Recipient box
  if (spec.recipientName || spec.recipientInfo) {
    const infoLines = spec.recipientInfo ? wrapLines(spec.recipientInfo, 84, 3) : [];
    const boxH = 30 + infoLines.length * 13;
    ensureSpace(boxH + 10);
    cmds.push('0.97 0.96 0.94 rg', `${margin} ${y - boxH} ${contentW} ${boxH} re f`);
    cmds.push('0.88 0.85 0.80 RG', `1 w ${margin} ${y - boxH} ${contentW} ${boxH} re S`);
    let ty = y - 18;
    if (spec.recipientName) {
      cmds.push('0.10 0.09 0.08 rg', `BT /F2 11 Tf ${margin + 12} ${ty} Td ${pdfStr(`Cliente / Destinatario: ${spec.recipientName}`)} Tj ET`);
      ty -= 15;
    }
    for (const line of infoLines) {
      cmds.push('0.35 0.33 0.30 rg', `BT /F1 9.5 Tf ${margin + 12} ${ty} Td ${pdfStr(line)} Tj ET`);
      ty -= 13;
    }
    y -= boxH + 14;
  }

  // Summary metrics
  const metrics = Array.isArray(spec.summaryMetrics) ? spec.summaryMetrics.slice(0, 4) : [];
  if (metrics.length) {
    ensureSpace(56);
    const gap = 8;
    const boxW = (contentW - gap * (metrics.length - 1)) / metrics.length;
    metrics.forEach((m, i) => {
      const bx = margin + i * (boxW + gap);
      cmds.push('0.96 0.96 0.96 rg', `${bx} ${y - 44} ${boxW} 44 re f`);
      cmds.push('0.45 0.43 0.40 rg', `BT /F1 8.5 Tf ${bx + 8} ${y - 16} Td ${pdfStr(m.label.slice(0, 22))} Tj ET`);
      cmds.push('0.10 0.09 0.08 rg', `BT /F2 12 Tf ${bx + 8} ${y - 34} Td ${pdfStr(m.value.slice(0, 20))} Tj ET`);
    });
    y -= 58;
  }

  // Table
  const cols = Array.isArray(spec.columns) ? spec.columns.slice(0, 6) : [];
  const rows = Array.isArray(spec.rows) ? spec.rows : [];
  if (cols.length && rows.length) {
    const colW = contentW / cols.length;
    const drawHeader = () => {
      ensureSpace(46);
      cmds.push('0.15 0.14 0.13 rg', `${margin} ${y - 22} ${contentW} 22 re f`);
      cols.forEach((c, idx) => {
        cmds.push('1 1 1 rg', `BT /F2 9 Tf ${margin + idx * colW + 6} ${y - 14} Td ${pdfStr(c.slice(0, 22))} Tj ET`);
      });
      y -= 24;
    };
    drawHeader();
    rows.forEach((row, rIdx) => {
      if (y - 22 < 56) {
        newPage(true);
        drawHeader();
      }
      if (rIdx % 2 === 1) {
        cmds.push('0.97 0.97 0.96 rg', `${margin} ${y - 20} ${contentW} 20 re f`);
      }
      cols.forEach((_, idx) => {
        const val = String(row?.[idx] ?? '');
        cmds.push('0.14 0.13 0.12 rg', `BT /F1 8.8 Tf ${margin + idx * colW + 6} ${y - 13} Td ${pdfStr(val.slice(0, 30))} Tj ET`);
      });
      cmds.push('0.88 0.87 0.85 RG', `0.5 w ${margin} ${y - 20} m ${margin + contentW} ${y - 20} l S`);
      y -= 20;
    });
    y -= 10;
  }

  // Total box
  if (spec.totalLabel || spec.totalValue) {
    ensureSpace(40);
    cmds.push('0.99 0.94 0.91 rg', `${pageW - margin - 220} ${y - 30} 220 30 re f`);
    cmds.push('0.949 0.420 0.227 RG', `1.2 w ${pageW - margin - 220} ${y - 30} 220 30 re S`);
    cmds.push('0.10 0.09 0.08 rg', `BT /F2 10.5 Tf ${pageW - margin - 210} ${y - 19} Td ${pdfStr(`${spec.totalLabel || 'Total'}: ${spec.totalValue || ''}`)} Tj ET`);
    y -= 42;
  }

  // Notes / Payment instructions
  if (spec.notes) {
    const noteLines = wrapLines(spec.notes, 90, 12);
    ensureSpace(noteLines.length * 14 + 24);
    cmds.push('0.20 0.19 0.18 rg', `BT /F2 9.5 Tf ${margin} ${y} Td ${pdfStr('Notas e instrucciones:')} Tj ET`);
    y -= 15;
    for (const line of noteLines) {
      cmds.push('0.35 0.33 0.30 rg', `BT /F1 9 Tf ${margin} ${y} Td ${pdfStr(line)} Tj ET`);
      y -= 13;
    }
  }

  if (cmds.length) pages.push(cmds);

  // Assemble PDF 1.4 objects
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pagesPlaceholderId = addObj('<< /Type /Pages /Kids [] /Count 0 >>');
  const pageIds: number[] = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const footerCmds = [
      '0.55 0.52 0.48 rg',
      `BT /F1 8 Tf ${margin} 28 Td ${pdfStr(`Syncro · Emitido por Nubi (Jefe de operaciones) · Pág. ${pIdx + 1}/${pages.length}`)} Tj ET`,
    ];
    const stream = [...pages[pIdx], ...footerCmds].join('\n');
    const streamLen = Buffer.byteLength(stream, 'latin1');
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesPlaceholderId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets: number[] = [0];
  let byteOffset = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteOffset);
    const entry = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'latin1');
    chunks.push(entry);
    byteOffset += entry.length;
  }

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'));
  return Buffer.concat(chunks);
}
