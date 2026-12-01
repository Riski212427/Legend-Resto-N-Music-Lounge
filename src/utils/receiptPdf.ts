import { jsPDF } from 'jspdf';
import { RESTO_INFO } from '../data/restoInfo';

export interface PdfReceiptOrderPayload {
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  items: {
    menu: {
      name: string;
      price: number;
    };
    quantity: number;
    selectedOption?: string;
    notes?: string;
  }[];
  total: number;
  time: string;
  paymentMethod: string;
  notes?: string;
  isPaid?: boolean;
  status?: string;
}

const formatRupiah = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);

function sanitizeFilenamePart(raw: string): string {
  return (raw || 'LEGEND')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'LEGEND';
}

function buildReceiptPdfDoc(order: PdfReceiptOrderPayload): {
  doc: jsPDF;
  filename: string;
} {
  const pageWidth = 80; // 80mm thermal / mobile receipt width
  const margin = 5;
  const contentWidth = pageWidth - margin * 2;

  // First pass measurement using a temporary doc to compute dynamic paper height
  const measureDoc = new jsPDF({ unit: 'mm', format: [pageWidth, 220] });
  measureDoc.setFont('helvetica', 'normal');
  measureDoc.setFontSize(8);

  let estimatedHeight = 68; // Header + meta block + total box + footer
  for (const it of order.items) {
    const title = `${it.quantity}x ${it.menu.name}${it.selectedOption ? ` (${it.selectedOption})` : ''}`;
    const titleLines = measureDoc.splitTextToSize(title, contentWidth - 22);
    estimatedHeight += titleLines.length * 3.6 + 2.5;
    if (it.notes) {
      const noteLines = measureDoc.splitTextToSize(`Catatan: "${it.notes}"`, contentWidth - 4);
      estimatedHeight += noteLines.length * 3.2 + 1;
    }
  }
  if (order.notes && order.notes.trim()) {
    const orderNoteLines = measureDoc.splitTextToSize(
      `Catatan Dapur: "${order.notes.trim()}"`,
      contentWidth - 4
    );
    estimatedHeight += orderNoteLines.length * 3.4 + 6;
  }

  const pageHeight = Math.max(125, Math.ceil(estimatedHeight + 12));
  const doc = new jsPDF({
    unit: 'mm',
    format: [pageWidth, pageHeight],
    orientation: 'portrait',
  });

  // Dark Premium Header Banner
  doc.setFillColor(23, 23, 23);
  doc.rect(0, 0, pageWidth, 24, 'F');

  // Amber Accent Stripe
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 23.2, pageWidth, 1.2, 'F');

  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.text('E-RECEIPT RESMI', pageWidth / 2, 5.8, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(RESTO_INFO.name.toUpperCase(), pageWidth / 2, 10.8, { align: 'center' });

  doc.setTextColor(212, 212, 212);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  const addrLines = doc.splitTextToSize(RESTO_INFO.address, contentWidth - 2);
  doc.text(addrLines, pageWidth / 2, 14.8, { align: 'center' });
  doc.text(
    `Telp: ${RESTO_INFO.phone} · IG: ${RESTO_INFO.instagram}`,
    pageWidth / 2,
    20.8,
    { align: 'center' }
  );

  let y = 29;

  // Order Metadata rows
  const isPaidLabel =
    order.status === 'lunas' || order.isPaid
      ? 'LUNAS (Terkonfirmasi Kasir)'
      : 'MENUNGGU PEMBAYARAN';

  const metaRows: [string, string, boolean?][] = [
    ['No. Tiket', order.orderNumber, true],
    ['Nomor Meja', order.tableNumber, true],
    ['Nama Tamu', order.customerName || 'Tamu Meja', false],
    ['Waktu', order.time || '-', false],
    ['Metode', order.paymentMethod || '-', false],
    ['Status', isPaidLabel, true],
  ];

  for (const [label, val, highlight] of metaRows) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(label, margin, y);

    doc.setFont('helvetica', highlight ? 'bold' : 'normal');
    if (label === 'Status' && (order.status === 'lunas' || order.isPaid)) {
      doc.setTextColor(5, 150, 105);
    } else if (label === 'No. Tiket') {
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setTextColor(17, 24, 39);
    }
    doc.text(String(val), pageWidth - margin, y, { align: 'right' });
    y += 4.2;
  }

  // Divider
  y += 1.5;
  doc.setDrawColor(209, 213, 219);
  doc.setLineDashPattern([1, 1], 0);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4.5;

  // Section Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(55, 65, 81);
  doc.text('RINCIAN PESANAN', margin, y);
  y += 4.2;

  // Order Items
  for (const it of order.items) {
    const subtotalText = formatRupiah(it.menu.price * it.quantity);
    const title = `${it.quantity}x ${it.menu.name}${it.selectedOption ? ` (${it.selectedOption})` : ''}`;
    const titleLines = doc.splitTextToSize(title, contentWidth - 22);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(17, 24, 39);
    doc.text(titleLines, margin, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text(subtotalText, pageWidth - margin, y, { align: 'right' });

    y += titleLines.length * 3.6;

    if (it.notes) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.setTextColor(107, 114, 128);
      const noteLines = doc.splitTextToSize(`Catatan: "${it.notes}"`, contentWidth - 4);
      doc.text(noteLines, margin + 2, y);
      y += noteLines.length * 3.2;
    }

    y += 1.6;
  }

  // Order-wide notes box
  if (order.notes && order.notes.trim()) {
    y += 1;
    const noteLines = doc.splitTextToSize(
      `Catatan Dapur: "${order.notes.trim()}"`,
      contentWidth - 4
    );
    const boxH = noteLines.length * 3.4 + 3.5;
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(253, 230, 138);
    doc.setLineDashPattern([], 0);
    doc.roundedRect(margin, y, contentWidth, boxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(146, 64, 14);
    doc.text(noteLines, margin + 2, y + 3.5);
    y += boxH + 3;
  } else {
    y += 1;
  }

  // Total Payment Dark Box
  doc.setFillColor(23, 23, 23);
  doc.roundedRect(margin, y, contentWidth, 10, 2, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(212, 212, 212);
  doc.text('TOTAL BAYAR', margin + 3, y + 6.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(251, 191, 36);
  doc.text(formatRupiah(order.total), pageWidth - margin - 3, y + 6.4, {
    align: 'right',
  });

  y += 15;

  // Footer
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(55, 65, 81);
  doc.text(`Terima kasih telah berkunjung!`, pageWidth / 2, y, { align: 'center' });
  y += 3.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(107, 114, 128);
  doc.text(`Jam Buka: ${RESTO_INFO.hours}`, pageWidth / 2, y, { align: 'center' });
  y += 3.2;
  doc.text(
    'Simpan dokumen PDF ini sebagai bukti transaksi resmi.',
    pageWidth / 2,
    y,
    { align: 'center' }
  );

  const filename = `Struk-${sanitizeFilenamePart(order.orderNumber)}-${sanitizeFilenamePart(
    order.tableNumber
  )}.pdf`;

  return { doc, filename };
}

export function generateReceiptPdfBlob(order: PdfReceiptOrderPayload): {
  blob: Blob;
  filename: string;
} {
  const { doc, filename } = buildReceiptPdfDoc(order);
  const blob = doc.output('blob');
  return { blob, filename };
}

export async function generateReceiptPdfBase64(order: PdfReceiptOrderPayload): Promise<{
  base64: string;
  filename: string;
  mimeType: string;
}> {
  const { doc, filename } = buildReceiptPdfDoc(order);
  const dataUri = doc.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
  return {
    base64,
    filename,
    mimeType: 'application/pdf',
  };
}

export function downloadReceiptPdf(order: PdfReceiptOrderPayload): string {
  const { doc, filename } = buildReceiptPdfDoc(order);
  doc.save(filename);
  return filename;
}
