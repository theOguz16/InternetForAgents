import type { AgentRegistration, Entry } from "../registration.js";

export class CapabilityVersionConflict extends Error {}
export class OwnershipConflict extends Error {}
export class RegistryCapacityError extends Error {}

export interface RegistryStorage {
  readonly storage: string;
  list(): Entry[];
  get(id: string): Entry | undefined;
  access(id: string): { owner: string; private_at: number | null } | undefined;
  change(id: string, owner: string, privateAt: number | null): void;
  save(value: AgentRegistration, owner: string, privateAt: number | null): { entry: Entry; created: boolean };
}
