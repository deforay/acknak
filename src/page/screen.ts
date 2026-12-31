import type { Explanation } from '../shared';

/** A text field for a message. The field is transparent, and the colored text lies below it. */
export class MessageScreen {
  /** `name` keeps the colors of two screens apart. */
  constructor(readonly area: HTMLTextAreaElement, private readonly ink: HTMLPreElement, private readonly name: string) {
    area.addEventListener('scroll', () => this.move());
  }

  /** Colors the text again after a change. */
  show(): void {
    this.ink.textContent = `${this.area.value}\n`;
    const found = (pattern: RegExp) => [...this.area.value.matchAll(pattern)];
    this.paint('field', []);
    this.paint('codes', found(/<[A-Z]{2,3}>/g).map(({ index, 0: all }) => this.range(index, index + all.length)));
    this.paint('record', found(/^((?:<[A-Z]{2,3}>[0-7]?)*)([A-Z][A-Z0-9]{0,2})(?=[^A-Za-z0-9])/gm)
      .map(({ index, 1: codes, 2: record }) => this.range(index + codes.length, index + codes.length + record.length)));
    this.move();
  }

  /** Marks the current field of a record, or nothing. */
  mark(record: Explanation | null | undefined): void {
    const field = record?.fields[record.field];
    this.paint('field', field && field.end > field.place ? [this.range(field.place, field.end)] : []);
  }

  goTo(place: number): void {
    this.area.focus();
    this.area.setSelectionRange(place, place);
  }

  /** A text field drops or hides control characters, so they are pasted by name. */
  onPasteWithCodes(changed: () => void): void {
    this.area.addEventListener('paste', event => {
      const pasted = event.clipboardData?.getData('text/plain') ?? '';
      if (this.area.readOnly || !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(pasted)) return;
      event.preventDefault();
      void simulator.readable(pasted).then(readable => {
        this.area.setRangeText(readable, this.area.selectionStart, this.area.selectionEnd, 'end');
        changed();
      });
    });
  }

  private move(): void {
    this.ink.style.transform = `translate(${-this.area.scrollLeft}px, ${-this.area.scrollTop}px)`;
  }

  private paint(kind: string, ranges: Range[]): void {
    CSS.highlights.set(`${this.name}-${kind}`, new Highlight(...ranges));
  }

  private range(start: number, end: number): Range {
    const range = new Range();
    range.setStart(this.ink.firstChild!, start);
    range.setEnd(this.ink.firstChild!, end);
    return range;
  }
}
