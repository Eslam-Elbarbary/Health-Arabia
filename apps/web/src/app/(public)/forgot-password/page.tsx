import { Suspense } from "react";
import type { Metadata } from "next";
import { SimpleAuthFooter } from "@/components/site/SimpleAuthFooter";
import { ForgotPasswordForm } from "@/components/pages/PasswordResetForms";
import styles from "@/components/pages/pages.module.css";

export const metadata: Metadata = {
  title: "Forgot password | HealthArabia",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <>
      <main className={styles.authPageWrapper} style={{ gridTemplateColumns: "1fr" }}>
        <section className={styles.authFormSide}>
          <Suspense fallback={<div className={styles.authCard}>Loading...</div>}>
            <ForgotPasswordForm />
          </Suspense>
        </section>
      </main>
      <SimpleAuthFooter />
    </>
  );
}
