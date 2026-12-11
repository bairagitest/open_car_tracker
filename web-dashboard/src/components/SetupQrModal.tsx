"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Download, Eye, EyeOff, QrCode, X } from "lucide-react";
import type { SetupQrPayload } from "@/lib/types";

interface SetupQrModalProps {
  open: boolean;
  onClose: () => void;
}

export function SetupQrModal({ open, onClose }: SetupQrModalProps) {
  const [apiUrl, setApiUrl] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [carBtMac, setCarBtMac] = useState("");
  const [dialerCode, setDialerCode] = useState("*#*#39473#*#*");
  const [showSecret, setShowSecret] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open && !apiUrl && typeof window !== "undefined") {
      setApiUrl(window.location.origin);
    }
  }, [open, apiUrl]);

  const payload: SetupQrPayload = useMemo(
    () => ({
      api_url: apiUrl.trim(),
      api_secret: apiSecret.trim(),
      car_bt_mac: carBtMac.trim().toUpperCase(),
      dialer_code: dialerCode.trim() || "*#*#39473#*#*",
    }),
    [apiUrl, apiSecret, carBtMac, dialerCode]
  );

  const payloadJson = useMemo(() => JSON.stringify(payload), [payload]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(payloadJson, {
      width: 260,
      margin: 2,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error("QR generation failed:", err);
      });
    return () => {
      active = false;
    };
  }, [open, payloadJson]);

  if (!open) return null;

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(payloadJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-qr-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-lg bg-blue-50 p-2 text-blue-600">
              <QrCode className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="setup-qr-title"
                className="text-base font-semibold text-slate-900"
              >
                Android Daemon Provisioning QR
              </h2>
              <p className="text-xs text-slate-500">
                Scan from the OpenCarTrack Android Setup screen to configure
                endpoint & secret without typing.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
          <div className="space-y-4 md:col-span-7">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Vercel / API Base URL
              </label>
              <input
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://your-app.vercel.app"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                API Secret Token (Bearer)
              </label>
              <div className="relative mt-1">
                <input
                  type={showSecret ? "text" : "password"}
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                  placeholder="Matches API_SECRET in Vercel env"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  aria-label={showSecret ? "Hide secret" : "Show secret"}
                >
                  {showSecret ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {!apiSecret.trim() && (
                <p className="mt-1 text-[11px] text-amber-600">
                  Enter your <code>API_SECRET</code> before scanning on the
                  driver phone.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Car Bluetooth MAC (Optional)
                </label>
                <input
                  type="text"
                  value={carBtMac}
                  onChange={(e) => setCarBtMac(e.target.value)}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 uppercase focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Admin Secret Dialer Code
                </label>
                <input
                  type="text"
                  value={dialerCode}
                  onChange={(e) => setDialerCode(e.target.value)}
                  placeholder="*#*#39473#*#*"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Encoded JSON Payload
              </span>
              <pre className="mt-1 max-h-24 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                {JSON.stringify(
                  {
                    ...payload,
                    api_secret: payload.api_secret
                      ? showSecret
                        ? payload.api_secret
                        : "••••••••"
                      : "",
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          </div>

          {/* QR Preview Column */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-5 md:col-span-5">
            {qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt="OpenCarTrack Setup QR Code"
                className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">
                Generating QR…
              </div>
            )}

            <div className="mt-4 flex w-full gap-2">
              <button
                type="button"
                onClick={handleCopyJson}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy JSON
                  </>
                )}
              </button>

              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download="opencartrack-setup-qr.png"
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save PNG
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
