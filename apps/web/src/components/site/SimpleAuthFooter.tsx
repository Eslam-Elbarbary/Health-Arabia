import { HideInFacilityShell } from "@/components/facility/shell-flag";
import { Copyright } from "./Copyright";
import styles from "./site.module.css";

function SimpleAuthFooterInner() {
  return (
    <footer style={{ background: "var(--blue-500)", color: "var(--white)", minHeight: "60px", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div className={styles.copyright} style={{ margin: 0 }}>
        <Copyright prefix="Copyright © 2026" company="QEEMATECH" suffix="All Rights Reserved" />
      </div>
    </footer>
  );
}

// Hidden inside the hospital dashboard shell (it has its own sidebar and top bar).
export function SimpleAuthFooter() {
  return (
    <HideInFacilityShell>
      <SimpleAuthFooterInner />
    </HideInFacilityShell>
  );
}
