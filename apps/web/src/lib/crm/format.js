/** Formats d'affichage (fr-BE, heure de Bruxelles). */
export const euro = (n) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n || 0));
export const shortDate = (d) => (d ? new Intl.DateTimeFormat('fr-BE', { dateStyle: 'short', timeZone: 'Europe/Brussels' }).format(new Date(d)) : '');
export const dateTime = (d) => (d ? new Intl.DateTimeFormat('fr-BE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Brussels' }).format(new Date(d)) : '');

/** « il y a 3 j », « hier », « aujourd'hui ». */
export function relativeDays(d, now = new Date()) {
  if (!d) return '';
  const days = Math.floor((now - new Date(d)) / 86400000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'hier';
  return `il y a ${days} j`;
}
