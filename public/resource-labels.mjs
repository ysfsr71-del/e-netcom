// Facet keys stay in the source dataset's vocabulary. Translate only the display.
const labels = {
  content_type: {
    Article: ['Makale', 'Article', 'Artikel'],
    Multimedia: ['Multimedya', 'Multimedia', 'Multimedia'],
    Thesis: ['Tez', 'Thesis', 'Abschlussarbeit'],
    Report: ['Rapor', 'Report', 'Bericht'],
    Website: ['İnternet sitesi', 'Website', 'Website'],
    Book: ['Kitap', 'Book', 'Buch'],
    'Book Review': ['Kitap incelemesi', 'Book review', 'Buchbesprechung'],
  },
  topic: {
    'Environmental Literacy': ['Çevre okuryazarlığı', 'Environmental literacy', 'Umweltkompetenz'],
    'Sustainability Literacy': ['Sürdürülebilirlik okuryazarlığı', 'Sustainability literacy', 'Nachhaltigkeitskompetenz'],
    'Environmental & Sustainability Literacy': ['Çevre ve sürdürülebilirlik okuryazarlığı', 'Environmental and sustainability literacy', 'Umwelt- und Nachhaltigkeitskompetenz'],
  },
  lang: {
    English: ['İngilizce', 'English', 'Englisch'],
    Türkçe: ['Türkçe', 'Turkish', 'Türkisch'],
    Romanian: ['Romence', 'Romanian', 'Rumänisch'],
    German: ['Almanca', 'German', 'Deutsch'],
  },
};
export const resourceFacets = ['content_type', 'topic', 'lang'];
export const resourceKey = value => String(value ?? '').trim();
export function resourceLabel(facet, value, language) {
  const key = resourceKey(value);
  const index = language === 'en' ? 1 : language === 'de' ? 2 : 0;
  return Object.hasOwn(labels, facet) && Object.hasOwn(labels[facet], key)
    ? labels[facet][key][index] : key;
}
