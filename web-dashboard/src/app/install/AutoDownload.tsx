"use client";

import { useEffect } from "react";

/** Starts the APK download once the page has loaded. Browsers may block this; the button is the fallback. */
export function AutoDownload({ href }: { href: string }) {
  useEffect(() => {
    const link = document.createElement("a");
    link.href = href;
    link.download = "opencartrack.apk";
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [href]);

  return null;
}
