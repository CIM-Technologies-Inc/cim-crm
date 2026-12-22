"use client";

// What the campaign page's buttons (in the header) and its form (in the body) need to know
// about each other: whether the form has unsaved changes, and whether someone has tried to
// submit, so the form can mark the required fields that are still empty.
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

interface CampaignPageState {
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
  showMissing: boolean;
  setShowMissing: (show: boolean) => void;
}

const Context = createContext<CampaignPageState>({
  dirty: false,
  setDirty: () => {},
  showMissing: false,
  setShowMissing: () => {},
});

export function CampaignPageStateProvider({ children }: { children: ReactNode }) {
  const [dirty, setDirty] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const value = useMemo(
    () => ({ dirty, setDirty, showMissing, setShowMissing }),
    [dirty, showMissing],
  );
  return <Context value={value}>{children}</Context>;
}

export function useCampaignPageState(): CampaignPageState {
  return useContext(Context);
}
