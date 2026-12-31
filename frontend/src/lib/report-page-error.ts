import { useEffect } from "react";

/**
 * Tells the laboratory that a page could not be shown: which page, nothing about
 * the visitor or the error. Without connection the failure is not the portal's.
 */
export function useReportPageError() {
  useEffect(() => {
    if (!navigator.onLine) return;

    fetch("/api/public/page-errors", {
      method: "POST",
      keepalive: true,
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page: window.location.pathname }),
    })
      // Unread, the answer keeps its connection open.
      .then((response) => response.text())
      .catch(() => undefined);
  }, []);
}
