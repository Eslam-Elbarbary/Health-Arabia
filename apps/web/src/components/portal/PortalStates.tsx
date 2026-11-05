import { Warning2 } from "iconsax-react";
import type { ReactNode } from "react";
import styles from "./portal.module.css";

// Shared loading and error states for the signed-in portal screens.

export function PortalLoading({ label }: { label: string }) {
  return (
    <div className={styles.loadingStateWrap} role="status" aria-live="polite">
      <div className={styles.spinner} />
      <p className={styles.stateText}>{label}</p>
    </div>
  );
}

export function PortalError({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.errorStateWrap} role="alert">
      <span className={`${styles.stateIcon} ${styles.stateIconDanger}`} aria-hidden="true">
        <Warning2 size={26} color="currentColor" variant="Bold" />
      </span>
      <h2 className={styles.stateTitle}>{title}</h2>
      <p className={styles.stateText}>{message}</p>
      <div className={styles.stateAction}>
        {action ?? (
          <button type="button" onClick={() => window.location.reload()} className={styles.btnSolidTeal}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
