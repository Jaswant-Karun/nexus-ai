/**
 * NEXUS AI — Local Provider Registry (Milestone 2: external cloud providers removed).
 */

import type { ProviderId } from "../types";
import { BaseProvider } from "./base";
import { NexusLocalProvider } from "./nexus-local";

const instances: Partial<Record<ProviderId, BaseProvider>> = {};

export function getProvider(provider: ProviderId): BaseProvider {
  if (instances[provider]) return instances[provider]!;
  if (provider !== "nexus-local") {
    throw new Error(`Unsupported external provider '${provider as string}'. Only 'nexus-local' is supported.`);
  }
  const instance = new NexusLocalProvider();
  instances[provider] = instance;
  return instance;
}

export function getAllProviders(): Record<ProviderId, BaseProvider> {
  return {
    "nexus-local": getProvider("nexus-local"),
  };
}
