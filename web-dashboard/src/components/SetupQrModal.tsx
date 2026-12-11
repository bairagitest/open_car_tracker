"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Loader2, QrCode, X } from "lucide-react";
import type { SetupQrPayload } from "@/lib/types";
import { normalizeRegNo } from "@/lib/vehicle";

/** The QR encodes an HTTPS install link, so a standard phone camera can open it. */

interface SetupQrModalProps {
  open: boolean;
  onClose: () => void;
}

type Status = "loading" | "ready" | "needs-pin" | "error";

/**
 * Provisioning QR for the Android app. Everything is fetched from /api/provision,
 * so the admin never types the API URL, secret, or dialer code.
 */
export function SetupQrModal({ open, onClose }: SetupQrModalProps) {
  const [status, setStatus] = useState<Status>("loading");
  const [payload, setPayload] = useState<(SetupQrPayload & { install_url: string }) | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [pin, setPin] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [mileageInput, setMileageInput] = useState("");
  const [rateInput, setRateInput] = useState("");
  const [regNoInput, setRegNoInput] = useState("");
  // Values baked into the QR. Changing the inputs only takes effect on "Generate QR".
  const [appliedMileage, setAppliedMileage] = useState("");
  const [appliedRate, setAppliedRate] = useState("");
  const [appliedRegNo, setAppliedRegNo] = useState("");

  // Fetch provisioning values when the modal opens, after a PIN is submitted, or on regenerate.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStatus("loading");
    setErrorMessage("");

    const headers: Record<string, string> = {};
    if (pin) headers["x-admin-pin"] = pin;

    const params = new URLSearchParams();
    if (appliedMileage.trim()) params.set("mileage_kmpl", appliedMileage.trim());
    if (appliedRate.trim()) params.set("rate_per_km", appliedRate.trim());
    if (appliedRegNo.trim()) params.set("reg_no", appliedRegNo.trim());
    const query = params.toString();

    fetch(`/api/provision${query ? `?${query}` : ""}`, { cache: "no-store", headers })
      .then(async (res) => {
        if (res.status === 401) {
          if (active) setStatus("needs-pin");
          return null;
        }
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `HTTP ${res.status}`);
        }
        return (await res.json()) as SetupQrPayload & { install_url: string };
      })
      .then(async (data) => {
        if (!data || !active) return;
        const qr = await QRCode.toDataURL(data.install_url, {
          width: 260,
          margin: 2,
          color: { dark: "#0f172a", light: "#ffffff" },
        });
        if (!active) return;
        setPayload(data);
        setQrDataUrl(qr);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : "Unknown error");
        setStatus("error");
      });

    return () => {
      active = false;
    };
  }, [open, pin, attempt, appliedMileage, appliedRate, appliedRegNo]);

  if (!open) return null;

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinInput.trim();
    if (!trimmed) return;
    setPin(trimmed);
    setAttempt((n) => n + 1);
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedMileage(mileageInput);
    setAppliedRate(rateInput);
    setAppliedRegNo(regNoInput);
    setAttempt((n) => n + 1);
  };

  const mileageValid = mileageInput.trim() === "" || (Number(mileageInput) >= 1 && Number(mileageInput) <= 60);
  const rateValid = rateInput.trim() === "" || (Number(rateInput) >= 0 && Number(rateInput) <= 500);
  const regNoValid = regNoInput.trim() === "" || normalizeRegNo(regNoInput) !== null;
  const formValid = mileageValid && rateValid && regNoValid;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-qr-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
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
                Scan from the app&apos;s Setup screen. Nothing to type.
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
        <div className="flex flex-col items-center p-6">
          {status !== "needs-pin" && (
            <form onSubmit={handleGenerate} className="mb-5 grid w-full grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Mileage (km/L)
                <input
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={60}
                  step="0.1"
                  value={mileageInput}
                  onChange={(e) => setMileageInput(e.target.value)}
                  placeholder="e.g. 22"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Rate per km (₹)
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={500}
                  step="0.5"
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                  placeholder="e.g. 12"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </label>
              <label className="col-span-2 space-y-1 text-xs font-medium text-slate-600">
                Car registration no.
                <input
                  type="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  maxLength={14}
                  value={regNoInput}
                  onChange={(e) => setRegNoInput(e.target.value.toUpperCase())}
                  placeholder="e.g. OD02 AB 1234"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </label>
              {!formValid && (
                <p className="col-span-2 text-[11px] text-rose-600">
                  Mileage must be 1–60 km/L, rate 0–500 ₹/km, and the registration letters and digits only.
                </p>
              )}
              <button
                type="submit"
                disabled={!formValid}
                className="col-span-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Generate QR
              </button>
            </form>
          )}

          {status === "loading" && (
            <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-dashed border-slate-300 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          )}

          {status === "ready" && qrDataUrl && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt="OpenCarTrack Setup QR Code"
                className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
              />
              <p className="mt-3 break-all text-center font-mono text-[11px] text-slate-500">
                {payload?.api_url}
              </p>
              <a
                href={qrDataUrl}
                download="opencartrack-setup-qr.png"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Save PNG
              </a>
            </>
          )}

          {status === "needs-pin" && (
            <form onSubmit={handlePinSubmit} className="w-full max-w-xs space-y-3">
              <p className="text-center text-xs text-slate-500">
                This dashboard is PIN-protected.
              </p>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Admin PIN"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Unlock QR
              </button>
              {pin && (
                <p className="text-center text-[11px] text-rose-600">
                  Incorrect PIN. Try again.
                </p>
              )}
            </form>
          )}

          {status === "error" && (
            <div className="w-full rounded-lg border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-700">
              Could not load provisioning data: {errorMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
