// The in-memory store's money half: purchases, the owner's own items, monthly costs, the days
// nothing was bought and the counts of food left (owner app → Money, lib/money.ts, lib/stock.ts).
// MemoryStore (./memory.ts) extends this.
import type { MonthlyCost, Spend, SpendItem } from '../money';
import type { StockCount } from '../stock';
import { StoreError } from './error';
import { MemoryShelf } from './memory-shelf';

export class MemoryMoney extends MemoryShelf {
  private spends: Spend[] = [];
  private spendItems = new Map<string, SpendItem>();
  private costs = new Map<string, MonthlyCost>();
  private quiet = new Set<string>();
  private counts = new Map<string, number>();

  async listSpends(fromDay: string, toDay: string) {
    return this.spends
      .filter((s) => s.day >= fromDay && s.day <= toDay)
      .sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at) || a.line - b.line)
      .map((s) => ({ ...s }));
  }
  async addTrip(lines: Spend[]) {
    if (!lines.length || this.spends.some((s) => s.trip === lines[0].trip)) return; // a retry of a saved trip
    this.spends.push(...lines.map((s) => ({ ...s })));
  }
  async removeTrip(trip: string) {
    const before = this.spends.length;
    this.spends = this.spends.filter((s) => s.trip !== trip);
    if (before === this.spends.length) throw new StoreError('No such purchase', 404);
  }
  async listSpendItems() {
    return [...this.spendItems.values()].map((i) => ({ ...i }));
  }
  async saveSpendItem(i: SpendItem) {
    const hidden = i.hidden ?? this.spendItems.get(i.id)?.hidden; // like the database: left as it was unless said
    this.spendItems.set(i.id, {
      id: i.id,
      name: i.name,
      kind: i.kind,
      unit: i.unit,
      ...(hidden ? { hidden: true } : {}),
    });
  }
  async listMonthlyCosts() {
    return [...this.costs.values()].map((c) => ({ ...c }));
  }
  async saveMonthlyCost(c: MonthlyCost) {
    this.costs.set(c.id, { ...c });
  }
  async removeMonthlyCost(id: string) {
    if (!this.costs.delete(id)) throw new StoreError('No such monthly cost', 404);
  }
  async listQuietDays(fromDay: string, toDay: string) {
    return [...this.quiet].filter((d) => d >= fromDay && d <= toDay).sort();
  }
  async setQuietDay(day: string, on: boolean) {
    if (on) this.quiet.add(day);
    else this.quiet.delete(day);
  }
  async stockCounts() {
    return [...this.counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, amount]) => ({ day, amount }));
  }
  async saveStockCount(c: StockCount) {
    this.counts.set(c.day, c.amount);
  }
  async removeStockCount(day: string) {
    this.counts.delete(day);
  }
  protected resetMoney() {
    this.resetClosing();
    this.resetShelf();
    this.spends = [];
    this.spendItems.clear();
    this.costs.clear();
    this.quiet.clear();
    this.counts.clear();
  }
}
