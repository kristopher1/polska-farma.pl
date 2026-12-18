import type { Operation } from './content/schema';
import type { Tick } from './time';

/** Zdarzenia domenowe. UI, renderer i dźwięk reagują wyłącznie na nie (i czytają stan). */
export type DomainEvent =
  | { type: 'MoneyChanged'; amount: number; balance: number; reason: string }
  | { type: 'JobStarted'; jobId: string }
  | { type: 'JobPhaseChanged'; jobId: string; phase: string }
  | { type: 'JobCompleted'; jobId: string }
  | { type: 'JobCancelled'; jobId: string }
  | { type: 'FieldOperationCompleted'; parcelId: string; op: Operation }
  | { type: 'CropSown'; parcelId: string; cropId: string }
  | { type: 'CropStageChanged'; parcelId: string; stage: number }
  | {
      type: 'CropHarvested';
      parcelId: string;
      commodity: string;
      amount: number;
      sold: boolean;
      value: number;
    }
  | { type: 'ParcelBought'; parcelId: string; price: number }
  | { type: 'LeaseStarted'; parcelId: string; rentPerYear: number }
  | { type: 'LeaseEnded'; parcelId: string }
  | { type: 'ParcelSold'; parcelId: string; price: number }
  | { type: 'DeliveryArrived'; jobId: string; label: string }
  | { type: 'CommoditySold'; commodity: string; amount: number; value: number }
  | { type: 'MachineRepaired'; machineId: string; cost: number }
  | { type: 'MachineBrokeDown'; machineId: string; jobId: string; cost: number }
  | { type: 'MachineSold'; machineId: string; price: number }
  | { type: 'BuildingPlaced'; buildingId: string }
  | { type: 'AnimalsReady'; animalId: string; count: number }
  | { type: 'AnimalsDied'; animalId: string; count: number }
  | { type: 'BuildingCompleted'; buildingId: string }
  | { type: 'BuildingRemoved'; buildingId: string }
  | { type: 'DayStarted'; dayIndex: number }
  | { type: 'Log'; text: string; kind: 'info' | 'good' | 'bad'; tick: Tick }
  /** Ważny termin dla gracza (np. nabór dopłat) – UI pokazuje dymek, nie tylko wpis w dzienniku. */
  | { type: 'Reminder'; text: string };

export type EventOf<T extends DomainEvent['type']> = Extract<DomainEvent, { type: T }>;

export class EventBus {
  private handlers = new Map<string, Set<(e: DomainEvent) => void>>();
  private any = new Set<(e: DomainEvent) => void>();

  on<T extends DomainEvent['type']>(type: T, fn: (e: EventOf<T>) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    const h = fn as (e: DomainEvent) => void;
    set.add(h);
    return () => set.delete(h);
  }
  onAny(fn: (e: DomainEvent) => void): () => void {
    this.any.add(fn);
    return () => this.any.delete(fn);
  }
  emit(events: DomainEvent[]): void {
    for (const e of events) {
      this.handlers.get(e.type)?.forEach((h) => h(e));
      this.any.forEach((h) => h(e));
    }
  }
}
