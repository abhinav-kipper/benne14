// The in-memory store's system half: screens seen, errors, step timings, phones that want alerts,
// the alerts themselves and the app's own keys. MemoryStore (./memory.ts) extends this.
import { FORGET_MS, type Alert, type Device, type DeviceKind, type ErrorEntry } from '../system';
import type { Seen } from '../seen';
import type { Timing } from '../tech';
import type { Visit } from '../visit';
import { StoreError } from './error';
import type { PushSub } from './index';

// A shop has a handful of screens. The caps stop a stranger filling the tables through the two
// open endpoints (/api/beat and /api/log).
export const MAX_DEVICES = 40;
export const MAX_ERRORS = 500;
export const MAX_TIMINGS = 5000; // about a week of a busy counter
export const MAX_SUBS = 20; // phones with notifications on
export const MAX_SEEN = 20000; // menu opens kept: years of a busy shop's tables
export const VISIT_DAYS = 90; // kiosk visits are kept this long
export const MAX_VISITS_KEPT = 20000; // …and never more than this many
// open alerts first (newest first), then the cleared ones (latest first)
export const sortAlerts = (a: Alert[]) =>
  a.sort(
    (x, y) =>
      Number(!!x.clearedAt) - Number(!!y.clearedAt) ||
      (y.clearedAt ?? y.firstAt).localeCompare(x.clearedAt ?? x.firstAt),
  );

export class MemorySystem {
  private devices = new Map<string, Device>();
  private subs = new Map<string, PushSub>();
  private alerts = new Map<string, Alert>();
  private keys = new Map<string, string>();
  private errors: ErrorEntry[] = [];
  private timings: Timing[] = [];
  private seen: { at: string; what: string }[] = [];
  private pinFails: { at: string; who: string }[] = [];
  private visits = new Map<string, Visit>();
  protected get errorCount() {
    return this.errors.length;
  }
  protected get timingCount() {
    return this.timings.length;
  }

  async beat(d: { id: string; kind: DeviceKind; screen: string | null; build: string | null }) {
    const now = new Date().toISOString();
    if (!this.devices.has(d.id) && this.devices.size >= MAX_DEVICES) return;
    const was = this.devices.get(d.id);
    this.devices.set(d.id, { ...d, firstSeen: was?.firstSeen ?? now, seenAt: now, shop: was?.shop ?? false });
  }

  async listDevices() {
    const since = Date.now() - FORGET_MS;
    return [...this.devices.values()]
      .filter((d) => Date.parse(d.seenAt) > since)
      .sort((a, b) => b.seenAt.localeCompare(a.seenAt));
  }

  async markDevice(id: string, shop: boolean) {
    const d = this.devices.get(id);
    if (!d) throw new StoreError('No such screen', 404);
    // one shop screen of each kind: picking this one lets go of the other
    if (shop) for (const o of this.devices.values()) if (o.kind === d.kind) o.shop = false;
    d.shop = shop;
  }

  async forgetDevices(id: string | null) {
    if (id) {
      if (!this.devices.delete(id)) throw new StoreError('No such screen', 404);
      return 1;
    }
    const gone = [...this.devices.values()].filter((d) => !d.shop);
    for (const d of gone) this.devices.delete(d.id);
    return gone.length;
  }

  async logError(e: Omit<ErrorEntry, 'at'>) {
    this.errors.unshift({ ...e, at: new Date().toISOString() });
    this.errors.length = Math.min(this.errors.length, MAX_ERRORS);
  }

  async listErrors(limit = 50) {
    return this.errors.slice(0, limit);
  }

  async logTiming(t: Omit<Timing, 'at'>) {
    this.timings.unshift({ ...t, at: new Date().toISOString() });
    this.timings.length = Math.min(this.timings.length, MAX_TIMINGS);
  }
  async listTimings(limit = MAX_TIMINGS) {
    return this.timings.slice(0, limit);
  }
  async noteSeen(what: Seen) {
    this.seen.unshift({ at: new Date().toISOString(), what });
    this.seen.length = Math.min(this.seen.length, MAX_SEEN);
  }
  async pinFail(who: string, sinceIso: string) {
    this.pinFails.unshift({ at: new Date().toISOString(), who });
    this.pinFails.length = Math.min(this.pinFails.length, 5000);
    const recent = this.pinFails.filter((r) => r.at >= sinceIso);
    return { mine: recent.filter((r) => r.who === who).length, all: recent.length };
  }
  async listSeen(sinceIso: string) {
    return this.seen.filter((r) => r.at >= sinceIso);
  }
  async saveVisits(visits: Visit[]) {
    for (const v of visits) this.visits.set(v.id, structuredClone(v));
    while (this.visits.size > MAX_VISITS_KEPT) this.visits.delete(this.visits.keys().next().value!);
    return true;
  }
  async listVisits(sinceIso: string, untilIso?: string) {
    return [...this.visits.values()]
      .filter((v) => v.startedAt >= sinceIso && (!untilIso || v.startedAt < untilIso))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((v) => structuredClone(v));
  }
  async listSubs() {
    return [...this.subs.values()];
  }
  async saveSub(s: PushSub) {
    if (!this.subs.has(s.endpoint) && this.subs.size >= MAX_SUBS) return;
    this.subs.set(s.endpoint, { ...s });
  }
  async dropSub(endpoint: string) {
    this.subs.delete(endpoint);
  }
  async openAlert(a: Pick<Alert, 'key' | 'level' | 'text' | 'hint'>) {
    const was = this.alerts.get(a.key);
    if (was && !was.clearedAt) return false;
    this.alerts.set(a.key, { ...a, firstAt: new Date().toISOString(), clearedAt: null });
    return true;
  }
  async clearAlerts(keys: string[]) {
    const now = new Date().toISOString();
    for (const k of keys) {
      const a = this.alerts.get(k);
      if (a && !a.clearedAt) this.alerts.set(k, { ...a, clearedAt: now });
    }
  }
  async listAlerts(limit = 30) {
    return sortAlerts([...this.alerts.values()]).slice(0, limit);
  }
  async getKey(name: string) {
    return this.keys.get(name) ?? null;
  }
  async setKeyOnce(name: string, value: string) {
    if (!this.keys.has(name)) this.keys.set(name, value);
    return this.keys.get(name)!;
  }
}
