import "server-only";
import { privateConfig } from "@/config/private-config";

/** Headers for every LI.FI API call. The API key is server-only (LIFI_API_KEY, never NEXT_PUBLIC) and raises the rate limit. */
export function lifiHeaders(key: string = privateConfig.lifiApiKey): Record<string, string> {
  return key ? { "x-lifi-api-key": key } : {};
}
