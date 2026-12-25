"use client";

import { useEffect } from "react";
import { replayEarlyTaps, type EarlyTap } from "./script";

/** Effects run once the page's controls work: the moment to answer what was tapped before. */
export function EarlyReplay() {
  useEffect(() => replayEarlyTaps((window as { __early?: EarlyTap[] }).__early), []);
  return null;
}
