import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Local cn() so app code doesn't pull the whole @neynar/ui barrel into the first-load bundle. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
