"use client";

import { useEffect } from "react";

/**
 * For a control that works only with its script: spread the result on it, and a tap made before
 * that is kept (./script.ts). The effect runs once this very control works, whatever else on the
 * page is still loading: the moment to hand the tap over.
 *
 * Its handler must call preventDefault. That is how a tap counts as answered. One name is one
 * choice: the last tap per name is kept.
 */
export function useEarly(name: string): { "data-early": string } {
  useEffect(() => {
    (window as { __early?: { replay: () => void } }).__early?.replay();
  }, []);
  return { "data-early": name };
}
