export const RESTO_LOGO_URL = `${import.meta.env.BASE_URL}assets/legend-logo.png`;

export const RESTO_INFO = {
  name: "LEGEND RESTO 'N MUSIC LOUNGE",
  shortName: 'LEGEND RESTO & LOUNGE',
  tagline: 'Makanan Kampung, Fasilitas Bintang',
  address: 'Jl. Taman Makam Pahlawan Taruna No. 19/22, Sukaasih, Kota Tangerang',
  shortAddress: 'Jl. TMP Taruna No. 19/22, Sukaasih, Tangerang',
  phone: '0897-1397-134',
  instagram: '@LegendRestoLounge',
  hours: 'Selasa–Sabtu 11.00–23.00 · Minggu 10.00–23.00 WIB (Senin Tutup)',
  shortHours: 'Sel–Sab 11.00–23.00 | Min 10.00–23.00 WIB',
  qrisNmid: 'ID1026000088912',
  staticQrisPayload:
    '00020101021126610014ID.CO.QRIS.WWW01189360001400000889120215ID10260000889120303UMI51440014ID.CO.QRIS.WWW0215ID10260000889120303UMI5204581253033605802ID5922LEGEND RESTO MUSIC LNG6009TANGERANG6105151116304A1B2',
} as const;

export function isQrisPayment(paymentMethod?: string): boolean {
  return Boolean(paymentMethod && paymentMethod.toLowerCase().includes('qris'));
}
