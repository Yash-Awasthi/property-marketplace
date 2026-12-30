import type { ReactNode } from "react";
import { Scene } from "./scene";

/** A list with nothing in it yet: what will stand here, and how to get there. */
export function Nothing({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 20, justifyItems: "start", maxWidth: 420, paddingBlock: 12 }}>
      <div style={{ width: 200 }}>
        <Scene name="empty" />
      </div>
      {children}
    </div>
  );
}
