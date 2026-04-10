/**
 * Global app event bus for instant cross-component UI updates.
 * Replaces full refetches after create/edit/delete with targeted state updates.
 *
 * Usage:
 *   const { emit, on } = useAppEvents();
 *   emit('inventory:created', newItem);
 *   on('inventory:created', (item) => setInventory(prev => [item, ...prev]));
 */
import { useEffect, useRef, useCallback } from 'react';

export type AppEventMap = {
  'inventory:created': { item: any };
  'inventory:updated': { item: any };
  'inventory:deleted': { id: string };
  'inventory:withdrawn': { id: string; newQuantity: number; newStatus: string };
  'orders:created': { order: any };
  'orders:updated': { order: any };
  'orders:deleted': { id: string | number };
  'sales:created': { order: any };
  'sales:updated': { order: any };
  'sales:deleted': { id: string | number };
  'delivery:created': { delivery: any };
  'delivery:updated': { id: string | number; changes: Partial<any> };
  'delivery:deleted': { id: string | number };
  'employee:approved': { id: number };
  'employee:rejected': { id: number };
  'driver:approved': { id: number };
  'driver:rejected': { id: number };
  'material-request:created': { request: any };
  'material-request:updated': { id: number; changes: Partial<any> };
  'transaction:created': { transaction: any };
  'transaction:deleted': { id: string | number };
  'fleet:updated': { vehicleId: string | number };
  'maintenance:created': { vehicleId: string | number; record: any };
  'odometer:updated': { vehicleId: string | number; record: any };
  'driver-chat:message': { message: any };
};

export type AppEventName = keyof AppEventMap;
export type AppEventPayload<T extends AppEventName> = AppEventMap[T];

const BUS_PREFIX = 'app:';

export function emit<T extends AppEventName>(name: T, payload: AppEventPayload<T>) {
  window.dispatchEvent(new CustomEvent(`${BUS_PREFIX}${name}`, { detail: payload }));
}

export function useAppEvents() {
  const on = useCallback(<T extends AppEventName>(
    name: T,
    handler: (payload: AppEventPayload<T>) => void
  ) => {
    const listener = (e: Event) => handler((e as CustomEvent).detail);
    window.addEventListener(`${BUS_PREFIX}${name}`, listener);
    return () => window.removeEventListener(`${BUS_PREFIX}${name}`, listener);
  }, []);

  return { emit, on };
}

/**
 * Subscribe to one or more app events inside a component.
 * Automatically cleans up on unmount.
 *
 * Example:
 *   useOn('inventory:created', ({ item }) => setInventory(prev => [item, ...prev]));
 */
export function useOn<T extends AppEventName>(
  name: T,
  handler: (payload: AppEventPayload<T>) => void
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const listener = (e: Event) => handlerRef.current((e as CustomEvent).detail);
    window.addEventListener(`${BUS_PREFIX}${name}`, listener);
    return () => window.removeEventListener(`${BUS_PREFIX}${name}`, listener);
  }, [name]);
}
