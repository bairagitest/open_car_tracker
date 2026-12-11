import type { Metadata } from "next";
import { AutoDownload } from "./AutoDownload";

export const metadata: Metadata = {
  title: "Install OpenCarTrack",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const DEFAULT_APK_URL =
  "https://github.com/bairagimuduli/OpenCarTrack/releases/latest/download/opencartrack.apk";

interface InstallConfig {
  api_url: string;
  api_secret: string;
  dialer_code: string;
  mileage_kmpl?: number;
  rate_per_km?: number;
  vehicle_reg_no?: string;
}

function decodeConfig(raw: string | undefined): InstallConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      typeof parsed?.api_url === "string" &&
      typeof parsed?.api_secret === "string" &&
      typeof parsed?.dialer_code === "string"
    ) {
      return parsed as InstallConfig;
    }
    return null;
  } catch {
    return null;
  }
}

export default async function InstallPage({
  searchParams,
}: {
  searchParams: Promise<{ config?: string }>;
}) {
  const { config: rawConfig } = await searchParams;
  const config = decodeConfig(rawConfig);
  const apkUrl = process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL?.trim() || DEFAULT_APK_URL;

  if (!config) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Invalid install link</h1>
          <p className="mt-2 text-sm text-slate-600">
            This link is missing its setup data. Generate a new QR code from the dashboard.
          </p>
        </div>
      </main>
    );
  }

  // Keep the link self-contained so it can be reopened from history.
  const appLink = `/install?config=${rawConfig}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <AutoDownload href={apkUrl} />
      <div className="w-full max-w-sm space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="text-center">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">OpenCarTrack</h1>
          <p className="mt-1 text-sm text-slate-500">Setup for your car&apos;s telemetry app</p>
        </div>

        <ol className="space-y-2 text-sm text-slate-700">
          <li>1. Your download starts automatically. If it doesn&apos;t, tap below.</li>
          <li>2. Open the APK and allow installs from this browser when asked.</li>
          <li>3. Tap &quot;Open &amp; Auto-Configure&quot; to finish setup.</li>
        </ol>

        <a
          href={apkUrl}
          download="opencartrack.apk"
          className="block w-full rounded-lg bg-slate-900 px-4 py-3 text-center text-sm font-semibold text-white hover:bg-slate-800"
        >
          Download APK
        </a>

        <a
          href={appLink}
          className="block w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-center text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Open &amp; Auto-Configure
        </a>

        <p className="break-all text-center font-mono text-[11px] text-slate-400">{config.api_url}</p>
      </div>
    </main>
  );
}
