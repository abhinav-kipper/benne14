// The in-memory store's shelf (owner app → Store, lib/shelf.ts): the owner's things, the moves, the
// fridge's tubs, the marks and the reminders sent. MemoryMoney (./memory-money.ts) extends this.
import type { Marks, Move, Thing, Tub } from '../shelf';
import { MemoryClosing } from './memory-closing';

export class MemoryShelf extends MemoryClosing {
  private shelfThings = new Map<string, Thing>();
  private moves = new Map<string, Move>();
  private tubs = new Map<string, Tub>();
  private marks = new Map<string, string>();
  private shelfSent = new Set<string>();

  async listShelfThings() {
    return [...this.shelfThings.values()].map((t) => ({ ...t }));
  }
  async saveShelfThings(list: Thing[]) {
    for (const t of list)
      this.shelfThings.set(t.id, {
        id: t.id,
        shelf: t.shelf,
        name: t.name,
        pic: t.pic,
        unit: t.unit,
        step: t.step,
        pos: t.pos,
        ...(t.hidden ? { hidden: true } : {}),
      });
  }
  async shelfMoves(sinceIso: string) {
    return [...this.moves.values()]
      .filter((m) => m.at >= sinceIso)
      .sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))
      .map((m) => ({ ...m }));
  }
  async addShelfMoves(list: Move[]) {
    for (const m of list) if (!this.moves.has(m.key)) this.moves.set(m.key, { ...m });
  }
  async removeShelfMove(key: string) {
    for (const k of [...this.moves.keys()]) if (k === key || k.startsWith(key + ':')) this.moves.delete(k);
  }
  async listTubs(sinceIso: string) {
    return [...this.tubs.values()]
      .filter((t) => !t.gone || t.gone >= sinceIso)
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
      .map((t) => ({ ...t }));
  }
  async saveTubs(list: Tub[]) {
    for (const t of list) this.tubs.set(t.id, { ...t });
  }
  async shelfMarks(): Promise<Marks> {
    return Object.fromEntries(this.marks);
  }
  async setShelfMark(key: string, value: string) {
    this.marks.set(key, value);
  }
  async markShelfSent(day: string, kind: string) {
    const k = `${day} ${kind}`;
    if (this.shelfSent.has(k)) return false;
    this.shelfSent.add(k);
    return true;
  }
  protected resetShelf() {
    this.shelfThings.clear();
    this.moves.clear();
    this.tubs.clear();
    this.marks.clear();
    this.shelfSent.clear();
  }
}
