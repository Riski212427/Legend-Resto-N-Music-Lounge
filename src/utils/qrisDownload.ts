import { RESTO_INFO } from '../data/restoInfo';

interface DownloadStaticQrisOptions {
  svgElement?: SVGSVGElement | null;
  customQrisImage?: string | null;
  totalAmount?: number;
  orderNumber?: string;
  tableNumber?: string;
}

const formatRupiahSimple = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function triggerPngDownload(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Generates and downloads a crisp PNG standee card of Legend Resto's static QRIS.
 * Supports both uploaded custom QRIS images (Super Admin) and rendered QRCodeSVG elements.
 */
export async function downloadStaticQrisPng({
  svgElement,
  customQrisImage,
  totalAmount,
  orderNumber,
  tableNumber,
}: DownloadStaticQrisOptions): Promise<boolean> {
  try {
    const width = 720;
    const hasOrderMeta = typeof totalAmount === 'number' || Boolean(orderNumber);
    const height = hasOrderMeta ? 980 : 880;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    // White background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Outer subtle border frame
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, width - 36, height - 36);

    // Top dark/amber header band
    ctx.fillStyle = '#171717';
    ctx.fillRect(18, 18, width - 36, 128);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(18, 140, width - 36, 8);

    // Header text: QRIS & Standar Nasional
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('QRIS', 52, 68);

    ctx.fillStyle = '#d4d4d8';
    ctx.font = '600 18px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('QR Code Standar Pembayaran Nasional', width - 52, 66);

    // Restaurant Name & NMID
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(RESTO_INFO.name, width / 2, 114);

    // Sub-header info
    ctx.fillStyle = '#374151';
    ctx.font = '600 19px sans-serif';
    ctx.fillText(`Kota Tangerang  ·  NMID: ${RESTO_INFO.qrisNmid}`, width / 2, 186);

    ctx.fillStyle = '#6b7280';
    ctx.font = '16px sans-serif';
    ctx.fillText(RESTO_INFO.shortAddress, width / 2, 214);

    // QR Code white framed box
    const qrBoxSize = 440;
    const qrBoxX = (width - qrBoxSize) / 2;
    const qrBoxY = 242;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = 4;
    ctx.strokeRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

    const qrInnerPad = 24;
    const qrDrawSize = qrBoxSize - qrInnerPad * 2;
    const qrDrawX = qrBoxX + qrInnerPad;
    const qrDrawY = qrBoxY + qrInnerPad;

    let qrDrawn = false;

    if (customQrisImage) {
      const img = await loadImage(customQrisImage);
      const scale = Math.min(qrDrawSize / img.width, qrDrawSize / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const offsetX = qrDrawX + (qrDrawSize - drawW) / 2;
      const offsetY = qrDrawY + (qrDrawSize - drawH) / 2;
      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      qrDrawn = true;
    } else if (svgElement) {
      const cloned = svgElement.cloneNode(true) as SVGSVGElement;
      cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const serializer = new XMLSerializer();
      const svgStr = serializer.serializeToString(cloned);
      const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const blobUrl = URL.createObjectURL(svgBlob);
      try {
        const img = await loadImage(blobUrl);
        ctx.drawImage(img, qrDrawX, qrDrawY, qrDrawSize, qrDrawSize);
        qrDrawn = true;
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }

    if (!qrDrawn) {
      return false;
    }

    let cursorY = qrBoxY + qrBoxSize + 44;

    if (hasOrderMeta) {
      // Order nominal box
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(52, cursorY - 22, width - 104, 96);
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 2;
      ctx.strokeRect(52, cursorY - 22, width - 104, 96);

      if (orderNumber || tableNumber) {
        ctx.fillStyle = '#92400e';
        ctx.font = 'bold 18px monospace';
        const label = [orderNumber, tableNumber].filter(Boolean).join('  ·  ');
        ctx.fillText(label, width / 2, cursorY + 8);
      }

      if (typeof totalAmount === 'number') {
        ctx.fillStyle = '#171717';
        ctx.font = 'bold 30px monospace';
        ctx.fillText(`Nominal: ${formatRupiahSimple(totalAmount)}`, width / 2, cursorY + 52);
      }
      cursorY += 112;
    }

    // Payment instructions footer
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Cara Bayar dari Galeri HP (QRIS Statis)', width / 2, cursorY);

    ctx.fillStyle = '#4b5563';
    ctx.font = '17px sans-serif';
    ctx.fillText('Buka BCA Mobile / GoPay / OVO / DANA / ShopeePay', width / 2, cursorY + 32);
    ctx.fillText('Pilih Scan QRIS -> Ambil dari Galeri -> Tunjukkan bukti ke Kasir', width / 2, cursorY + 60);

    ctx.fillStyle = '#9ca3af';
    ctx.font = '15px sans-serif';
    ctx.fillText(`Info / Reservasi: ${RESTO_INFO.phone}  ·  IG: ${RESTO_INFO.instagram}`, width / 2, height - 42);

    const suffix = orderNumber ? `-${orderNumber.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
    const pngDataUrl = canvas.toDataURL('image/png');
    triggerPngDownload(pngDataUrl, `QRIS-Legend-Resto${suffix}.png`);
    return true;
  } catch (err) {
    console.warn('Failed to download QRIS PNG:', err);
    return false;
  }
}
