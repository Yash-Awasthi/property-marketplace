/**
 * Colours the letters somebody typed in what a list found for them. The browser draws it over the text (`::highlight(typed)`
 * in globals.css), so the words stay whole for screen readers.
 */
export function markTyped(list: Element, typed: string) {
  if (!globalThis.CSS?.highlights) return;
  const words = typed.trim().toLowerCase();
  const found: Range[] = [];
  const texts = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
  while (words && texts.nextNode()) {
    const text = texts.currentNode as Text;
    const at = text.data.toLowerCase().indexOf(words);
    // A few letters are longer in small type.
    if (at < 0 || at + words.length > text.length) continue;
    const range = new Range();
    range.setStart(text, at);
    range.setEnd(text, at + words.length);
    found.push(range);
  }
  CSS.highlights.set("typed", new Highlight(...found));
}
