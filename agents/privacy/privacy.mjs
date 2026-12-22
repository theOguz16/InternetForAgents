// Etiketler eşleşen en kısa değerden uzun değildir; çıktı girdinin 8000 karakter sınırını aşamaz.
const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;
const IBAN = /(?<![\p{L}\p{N}])TR\d{2}(?: ?\d){22}(?!\d)/giu;
const ELEVEN_DIGITS = /(?<!\d)[1-9]\d{10}(?!\d)/g;
// Alan kodu olmayan 10 haneli sayılar yalnız cep numarasıysa (5xx) maskelenir; tutarlar etkilenmesin.
const PHONE = /(?<![\p{L}\p{N}])(?:\(?(?:(?:\+|00)?90|0)[ .-]?\(?[2-5]|\(?5)\d{2}\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}(?!\d)/gu;

/** TC kimlik no sağlaması: rastgele 11 haneli sipariş/takip numaralarını ayırır. */
export function isTckn(value) {
  const d = Array.from(value, Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  return d[9] === tenth && d[10] === (odd + even + d[9]) % 10;
}

/**
 * Metindeki e-posta, telefon, TR IBAN ve TC kimlik numaralarını etiketle değiştirir.
 * Deterministiktir; ağ çağrısı yapmaz, metni kaydetmez. İsim ve adresleri tanımaz.
 */
export function maskPersonalData({ text }) {
  const counts = { emailCount: 0, ibanCount: 0, tcknCount: 0, phoneCount: 0 };
  const mask = (key, label) => () => {
    counts[key]++;
    return label;
  };
  // IBAN önce: içindeki rakamlar telefon veya kimlik numarası sanılmasın.
  const maskedText = text
    .replace(EMAIL, mask('emailCount', '[MAIL]'))
    .replace(IBAN, mask('ibanCount', '[IBAN]'))
    .replace(ELEVEN_DIGITS, (value) => (isTckn(value) ? mask('tcknCount', '[TCKN]')() : value))
    .replace(PHONE, mask('phoneCount', '[TEL]'));
  return { maskedText, ...counts };
}
