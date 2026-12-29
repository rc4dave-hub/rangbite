/**
 * Present only inside the Rangbite Android app. The page talks to a
 * UDP/mDNS beacon and a plain TCP socket on the Wi-Fi — no web server.
 */

export interface NativeTable {
  code: string;
  name: string;
  snack: number;
  players: number;
  max: number;
  host: string;
  port: number;
}

interface NativeApi {
  host: (code: string, name: string, snack: number) => void;
  setRoster: (players: number) => void;
  listen: () => void;
  join: (host: string, port: number) => void;
  send: (to: string, json: string) => void;
  leave: () => void;
}

const tableHandlers = new Set<(tables: NativeTable[]) => void>();
const msgHandlers = new Set<(from: string, data: unknown) => void>();
const goneHandlers = new Set<(from: string) => void>();
const statusHandlers = new Set<(status: string) => void>();

function api(): NativeApi | null {
  if (typeof window === "undefined") return null;
  const n = window.RangbiteAndroid;
  if (!n || typeof n.host !== "function" || typeof n.send !== "function") return null;
  return n;
}

export function hasNativeLan(): boolean {
  return api() != null;
}

function ensureHooks() {
  if (window.__rangbite) return;
  window.__rangbite = {
    onTables(raw: string) {
      let tables: NativeTable[] = [];
      try {
        const parsed = JSON.parse(raw) as NativeTable[];
        if (Array.isArray(parsed)) tables = parsed;
      } catch {
        tables = [];
      }
      for (const fn of tableHandlers) fn(tables);
    },
    onMessage(from: string, raw: string) {
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch {
        return;
      }
      for (const fn of msgHandlers) fn(from, data);
    },
    onPeer(from: string, gone: boolean) {
      if (!gone) return;
      for (const fn of goneHandlers) fn(from);
    },
    onStatus(status: string) {
      for (const fn of statusHandlers) fn(status);
    },
  };
}

export function nativeLan(): NativeApi | null {
  ensureHooks();
  return api();
}

export function onNativeTables(fn: (tables: NativeTable[]) => void) {
  ensureHooks();
  tableHandlers.add(fn);
  return () => tableHandlers.delete(fn);
}

export function onNativeMessage(fn: (from: string, data: unknown) => void) {
  ensureHooks();
  msgHandlers.add(fn);
  return () => msgHandlers.delete(fn);
}

export function onNativeGone(fn: (from: string) => void) {
  ensureHooks();
  goneHandlers.add(fn);
  return () => goneHandlers.delete(fn);
}

export function onNativeStatus(fn: (status: string) => void) {
  ensureHooks();
  statusHandlers.add(fn);
  return () => statusHandlers.delete(fn);
}

declare global {
  interface Window {
    RangbiteAndroid?: NativeApi;
    __rangbite?: {
      onTables: (raw: string) => void;
      onMessage: (from: string, raw: string) => void;
      onPeer: (from: string, gone: boolean) => void;
      onStatus: (status: string) => void;
    };
  }
}
