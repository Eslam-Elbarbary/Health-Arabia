import { useEffect } from "react";
import { useRouter } from "../router";

/** Replaces the current URL with `to` (old links keep working). */
export function Redirect({ to }: { to: string }) {
  const { navigate } = useRouter();
  useEffect(() => navigate(to, { replace: true }), [navigate, to]);
  return null;
}
