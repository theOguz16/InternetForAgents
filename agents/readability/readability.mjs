/**
 * Metnin kelime/cümle istatistiklerini ve tahmini okuma süresini hesaplar.
 * Deterministiktir; harici model veya ağ çağrısı yapmaz.
 */
export function analyzeReadability({ text }) {
  const trimmed = text.trim();
  const words = trimmed.match(/[\p{L}\p{N}]+/gu) ?? [];
  const wordCount = words.length;
  const sentences = Array.from(
    new Intl.Segmenter('tr', { granularity: 'sentence' }).segment(trimmed),
    (part) => part.segment.trim()
  ).filter(Boolean);
  const sentenceCount = Math.max(1, sentences.length);
  const avgWordsPerSentence = Number((wordCount / sentenceCount).toFixed(2));
  const readingTimeSeconds = wordCount === 0 ? 0 : Math.max(1, Math.ceil((wordCount * 60) / 200));
  const level = wordCount < 30 ? 'kisa' : wordCount <= 120 ? 'orta' : 'uzun';

  return {
    wordCount,
    sentenceCount,
    avgWordsPerSentence,
    readingTimeSeconds,
    level,
  };
}
