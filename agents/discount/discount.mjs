// Fiyat ve sonuçlar kuruş cinsinden. Yarım kuruş yukarı yuvarlanır.
export function calculateDiscount({ fiyatKurus, indirimYuzde }) {
  const indirimKurus = Math.round(fiyatKurus * indirimYuzde / 100);
  const odenecekKurus = fiyatKurus - indirimKurus;
  return { indirimKurus, odenecekKurus };
}
