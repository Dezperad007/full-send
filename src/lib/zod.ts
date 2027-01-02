/**
 * Zod JIT uses `new Function`, which a nonce CSP reports as an eval violation.
 * Enable jitless mode before any schema is created or parsed.
 */
import { z } from "zod";

z.config({ jitless: true });

export { z };
export * from "zod";
