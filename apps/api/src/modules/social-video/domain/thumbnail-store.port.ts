/**
 * Salinan gambar sampul di penyimpanan sendiri.
 *
 * Alamat sampul dari Instagram menunjuk ke CDN-nya dan tidak dijanjikan berumur panjang; lagi
 * pula kebijakan konten situs ini (`img-src 'self'`) memang tidak mengizinkan gambar dari host
 * lain. Jadi sampulnya disalin sekali saat ditarik, lalu disajikan dari origin sendiri.
 */
export const THUMBNAIL_STORE = Symbol('THUMBNAIL_STORE');

export interface ThumbnailStore {
  /**
   * Mengunduh dan menyimpan; mengembalikan jenis berkasnya, atau `null` bila alamatnya tidak
   * diizinkan, terlalu besar, atau isinya bukan gambar.
   */
  save(id: string, remoteUrl: string): Promise<string | null>;
  pathOf(id: string): string;
}
