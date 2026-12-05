// The in-memory store's closing checklist: the owner's changes to the list, each night's ticks and
// the notifications sent (lib/closing.ts). MemoryMoney (./memory-money.ts) extends this.
import type { Line, SentKind, Tick } from '../closing';
import { MemorySystem } from './memory-system';

export class MemoryClosing extends MemorySystem {
  private closingLines = new Map<string, Line>();
  private ticks = new Map<string, Map<string, Tick>>(); // day → line → tick
  private sent = new Set<string>(); // "day kind"

  async listClosingLines() {
    return [...this.closingLines.values()].map((l) => ({ ...l }));
  }
  async saveClosingLines(lines: Line[]) {
    for (const l of lines)
      this.closingLines.set(l.id, {
        id: l.id,
        name: l.name,
        grp: l.grp,
        pos: l.pos,
        ...(l.hidden ? { hidden: true } : {}),
      });
  }
  async closingTicks(day: string) {
    return [...(this.ticks.get(day)?.values() ?? [])]
      .sort((a, b) => a.at.localeCompare(b.at) || a.lineId.localeCompare(b.lineId))
      .map((t) => ({ ...t }));
  }
  async tickClosing(day: string, t: Tick) {
    const on = this.ticks.get(day) ?? new Map<string, Tick>();
    this.ticks.set(day, on);
    if (!on.has(t.lineId)) on.set(t.lineId, { ...t }); // the first tick stands
  }
  async untickClosing(day: string, lineId: string) {
    this.ticks.get(day)?.delete(lineId);
  }
  async closingSent(day: string) {
    return (['start', 'late'] as SentKind[]).filter((k) => this.sent.has(`${day} ${k}`));
  }
  async markClosingSent(day: string, kind: SentKind) {
    const key = `${day} ${kind}`;
    if (this.sent.has(key)) return false;
    this.sent.add(key);
    return true;
  }
  protected resetClosing() {
    this.closingLines.clear();
    this.ticks.clear();
    this.sent.clear();
  }
}
