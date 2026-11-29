import styles from "./site.module.css";

export const QEEMATECH_URL = "https://www.qeematech.net/";

export type CopyrightContent = { prefix: string; company: string; suffix: string };

const QeemaTechLink = ({ children }: { children: string }) => (
  <a className={`${styles.copyrightCompany} ${styles.copyrightLink}`} href={QEEMATECH_URL} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

// The one copyright line used by every public footer. "Developed by QeemaTech" is fixed in code and
// is not part of the admin-editable Site settings; only the copyright holder name comes from settings.
// `company` from the saved footer is ignored on purpose: the holder is not editable.
export function Copyright({ prefix, suffix }: CopyrightContent) {
  return (
    <>
      <span>{prefix}</span>
      <strong className={styles.copyrightCompany}>QEEMATECH</strong>
      <span>| {suffix}</span>
      <span>| Developed by</span>
      <QeemaTechLink>QeemaTech</QeemaTechLink>
    </>
  );
}
