"use client";

import React, { createContext, useContext } from "react";

/** True inside the hospital dashboard shell: site header/footer render nothing there. */
export const FacilityShellFlag = createContext(false);

export const useInFacilityShell = () => useContext(FacilityShellFlag);

/** Renders children everywhere except inside the hospital dashboard shell. */
export function HideInFacilityShell({ children }: { children: React.ReactNode }) {
  return useContext(FacilityShellFlag) ? null : children;
}
