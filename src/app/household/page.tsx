"use client";

import React from "react";
import { HouseholdPanel } from "@/components/household/HouseholdPanel";
import { AppShell } from "@/components/layout/AppShell";

export default function HouseholdPage() {
  return (
    <AppShell title="Família">
      <HouseholdPanel />
    </AppShell>
  );
}
