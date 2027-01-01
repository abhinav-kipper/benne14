'use client';
// Browser-side API calls and hooks for the kiosk, kitchen, board, phone bill and owner app.
// Import from '@/lib/client'; the files beside this one are how it is organised inside.
export { ApiError } from './http';
export { api, kioskHeader, markKiosk, mayBeKiosk, newKey, staffHeaders, type GatewayView } from './api';
export {
  admin,
  type ClosingChange,
  type ShelfChange,
  type MoneyReport,
  type Report,
  type SystemReport,
  type TestRun,
  type WhatsApp,
} from './admin';
export {
  BUSY_MS,
  usePoll,
  useLiveOrders,
  useTodayOrders,
  useCollected,
  useOrder,
  useOrderState,
  useFreshIds,
} from './poll';
export {
  useAutoReload,
  chime,
  useServerUp,
  useAwake,
  useNightlyReload,
  useHoldToReload,
  useChallengeHeal,
} from './screen';
export { reportError, useWatch, SCREEN_KEY, SCREEN_PATH } from './watch';
export { forget, keep, kept } from './keep';
export { reloadFor } from './why';
