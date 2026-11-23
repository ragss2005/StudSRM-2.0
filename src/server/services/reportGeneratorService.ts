import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { sanitizeSpreadsheetCell } from '../../utils/academicEngine.ts';

export interface ReportTableSpec {
  title: string;
  subtitle: string;
  generatedBy: string;
  generatedAt: string;
  filtersSummary: string;
  columns: Array<{ key: string; label: string; widthWeight?: number }>;
  rows: Array<Record<string, string | number | null | undefined>>;
  totalsSummary?: Array<{ label: string; value: string | number }>;
}

function formatCellValue(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  return String(v);
}

export function buildCsvReportBuffer(spec: ReportTableSpec): Buffer {
  const header = spec.columns.map((c) => sanitizeSpreadsheetCell(c.label));
  const dataRows = spec.rows.map((row) =>
    spec.columns.map((col) => sanitizeSpreadsheetCell(formatCellValue(row[col.key])))
  );
  const ws = XLSX.utils.aoa_to_sheet([
    [`StudSRM 2.0 — ${spec.title}`],
    [`Generated: ${spec.generatedAt}`, `Requested By: ${spec.generatedBy}`, `Filters: ${spec.filtersSummary}`],
    [],
    header,
    ...dataRows,
  ]);
  const csv = XLSX.utils.sheet_to_csv(ws);
  return Buffer.from(csv, 'utf8');
}

export function buildXlsxReportBuffer(spec: ReportTableSpec): Buffer {
  const wb = XLSX.utils.book_new();
  const header = spec.columns.map((c) => sanitizeSpreadsheetCell(c.label));
  const dataRows = spec.rows.map((row) =>
    spec.columns.map((col) => {
      const raw = row[col.key];
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
      return sanitizeSpreadsheetCell(formatCellValue(raw));
    })
  );

  const metaRows: Array<Array<string | number>> = [
    [`StudSRM 2.0 Departmental Report — ${spec.title}`],
    [spec.subtitle],
    [`Generated At`, spec.generatedAt, `Requested By`, spec.generatedBy],
    [`Applied Filters`, spec.filtersSummary, `Total Records`, spec.rows.length],
    [],
    header,
    ...dataRows,
  ];

  if (spec.totalsSummary && spec.totalsSummary.length > 0) {
    metaRows.push([]);
    metaRows.push(['Summary Totals']);
    for (const t of spec.totalsSummary) {
      metaRows.push([t.label, t.value]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(metaRows);
  ws['!cols'] = spec.columns.map((c) => ({ wch: Math.max(14, Math.min(34, c.label.length + 6)) }));
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function buildPdfReportBuffer(spec: ReportTableSpec): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: spec.columns.length > 6 ? 'landscape' : 'portrait',
      margin: 36,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Header Banner
    doc
      .font('Helvetica-Bold')
      .fontSize(15)
      .fillColor('#1e1b4b')
      .text('StudSRM 2.0 · Computer Science & Engineering', { continued: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor('#0f172a')
      .text(spec.title, { lineGap: 2 });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#475569')
      .text(`${spec.subtitle}  |  Generated: ${new Date(spec.generatedAt).toLocaleString()}  |  By: ${spec.generatedBy}`);
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#64748b')
      .text(`Filters: ${spec.filtersSummary}  |  Records: ${spec.rows.length}`);

    doc.moveDown(0.6);
    doc
      .strokeColor('#cbd5e1')
      .lineWidth(0.75)
      .moveTo(doc.page.margins.left, doc.y)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y)
      .stroke();
    doc.moveDown(0.5);

    // Summary Totals Strip
    if (spec.totalsSummary && spec.totalsSummary.length > 0) {
      const stripText = spec.totalsSummary.map((t) => `${t.label}: ${t.value}`).join('    ·    ');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#312e81')
        .text(stripText);
      doc.moveDown(0.6);
    }

    // Column Widths
    const totalWeight = spec.columns.reduce((acc, c) => acc + (c.widthWeight ?? 1), 0);
    const colWidths = spec.columns.map((c) => ((c.widthWeight ?? 1) / totalWeight) * pageWidth);

    const drawTableHeader = () => {
      const y = doc.y;
      doc
        .rect(doc.page.margins.left, y, pageWidth, 18)
        .fill('#f1f5f9');
      let x = doc.page.margins.left + 4;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#0f172a');
      spec.columns.forEach((col, idx) => {
        doc.text(col.label, x, y + 5, {
          width: colWidths[idx] - 6,
          ellipsis: true,
          lineBreak: false,
        });
        x += colWidths[idx];
      });
      doc.y = y + 20;
    };

    drawTableHeader();

    if (spec.rows.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#64748b')
        .text('No records matched the selected report filters within your authorized scope.', doc.page.margins.left, doc.y + 8);
    } else {
      spec.rows.forEach((row, rIdx) => {
        if (doc.y > doc.page.height - doc.page.margins.bottom - 36) {
          doc.addPage();
          drawTableHeader();
        }
        const y = doc.y;
        if (rIdx % 2 === 1) {
          doc.rect(doc.page.margins.left, y - 1, pageWidth, 16).fill('#f8fafc');
        }
        let x = doc.page.margins.left + 4;
        doc.font('Helvetica').fontSize(7.8).fillColor('#1e293b');
        spec.columns.forEach((col, idx) => {
          doc.text(formatCellValue(row[col.key]), x, y + 3, {
            width: colWidths[idx] - 6,
            ellipsis: true,
            lineBreak: false,
          });
          x += colWidths[idx];
        });
        doc.y = y + 16;
      });
    }

    // Page numbers across all buffered pages
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const footerY = doc.page.height - 24;
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor('#64748b')
        .text(
          `StudSRM 2.0 Official Departmental Export · Confidential`,
          doc.page.margins.left,
          footerY,
          { lineBreak: false }
        );
      doc.text(
        `Page ${i + 1} of ${range.count}`,
        doc.page.width - doc.page.margins.right - 70,
        footerY,
        { width: 70, align: 'right', lineBreak: false }
      );
    }

    doc.end();
  });
}
