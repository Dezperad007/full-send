"use client";
import { useEffect, useRef } from "react";
import { registerEye, type EyeMode } from "@/features/app/lib/orb-eyes";

/** Attach to any orb whose highlight should behave like an eye (see orb-eyes.ts). */
export function useOrbEye<T extends HTMLElement | SVGElement>(mode: EyeMode = "follow") {
  const ref = useRef<T>(null);
  useEffect(() => (ref.current ? registerEye(ref.current, mode) : undefined), [mode]);
  return ref;
}
