"use client";

import { Camera, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api-client";

interface Kyc {
  status: string;
  identityStatus: string;
  livenessStatus: string;
  method: string | null;
  idNumberLast4: string | null;
  failureReason: string | null;
}

export function KycFlow({ initial, sandbox }: { initial: Kyc; sandbox: boolean }) {
  const router = useRouter();
  const [kyc, setKyc] = useState(initial);
  const [method, setMethod] = useState<"bvn" | "nin">("bvn");
  const [idNumber, setIdNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const step =
    kyc.status === "approved" ? "done" : kyc.identityStatus === "passed" ? "liveness" : "identity";

  async function submitIdentity(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ kyc: Kyc }>("/api/v1/kyc/identity", { body: { method, idNumber } });
      setKyc(r.kyc);
      if (r.kyc.identityStatus !== "passed")
        setError(r.kyc.failureReason ?? "We couldn't verify that number.");
    } catch (err) {
      setError(
        err instanceof ApiError ? (err.fields?.idNumber ?? err.message) : "Something went wrong",
      );
    } finally {
      setBusy(false);
    }
  }

  async function submitSelfie(image: string) {
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ kyc: Kyc }>("/api/v1/kyc/liveness", { body: { image } });
      setKyc(r.kyc);
      if (r.kyc.status !== "approved")
        setError(r.kyc.failureReason ?? "Liveness check failed. Try again.");
      else router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5" aria-live="polite">
      <ol className="flex gap-2 text-xs font-medium" aria-label="Verification steps">
        {["Identity number", "Liveness selfie", "Approved"].map((label, i) => {
          const active =
            (step === "identity" && i === 0) ||
            (step === "liveness" && i === 1) ||
            (step === "done" && i === 2);
          const done = (step === "liveness" && i === 0) || (step === "done" && i < 2);
          return (
            <li
              key={label}
              className={`flex-1 rounded-full px-3 py-1.5 text-center ${active ? "bg-primary-700 text-white" : done ? "bg-success/15 text-success-strong" : "bg-gray-100 text-gray-700"}`}
            >
              {done ? "✓ " : ""}
              {label}
            </li>
          );
        })}
      </ol>
      <FormError message={error} />

      {step === "identity" && (
        <form onSubmit={submitIdentity} className="space-y-4" noValidate>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Verify with</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["bvn", "nin"] as const).map((m) => (
                <Label
                  key={m}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm ${method === m ? "border-primary-700 bg-primary-50 text-primary-900" : ""}`}
                >
                  <input
                    type="radio"
                    name="method"
                    value={m}
                    checked={method === m}
                    onChange={() => setMethod(m)}
                    className="sr-only"
                  />
                  {m === "bvn" ? "BVN" : "NIN"}
                </Label>
              ))}
            </div>
          </fieldset>
          <Field
            label={
              method === "bvn"
                ? "Bank Verification Number (11 digits)"
                : "National Identity Number (11 digits)"
            }
            inputMode="numeric"
            autoComplete="off"
            maxLength={11}
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ""))}
            hint={
              sandbox
                ? `Sandbox test number: ${method === "bvn" ? "22222222222" : "70123456789"}`
                : "We store this encrypted and only show the last 4 digits."
            }
          />
          <Button type="submit" className="h-11 w-full" disabled={busy || idNumber.length !== 11}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            Verify number
          </Button>
        </form>
      )}

      {step === "liveness" && (
        <Selfie
          busy={busy}
          onCapture={submitSelfie}
          verifiedWith={`${kyc.method?.toUpperCase()} ••••${kyc.idNumberLast4 ?? ""}`}
        />
      )}

      {step === "done" && (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto size-12 text-success-strong" aria-hidden="true" />
          <p className="font-medium">You&apos;re verified. Your salary account is being set up.</p>
          <Button className="h-11 w-full" onClick={() => router.push("/dashboard")}>
            Go to dashboard
          </Button>
        </div>
      )}
    </div>
  );
}

function Selfie({
  busy,
  onCapture,
  verifiedWith,
}: {
  busy: boolean;
  onCapture: (img: string) => void;
  verifiedWith: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  async function start() {
    setCamError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: 640, height: 480 },
      });
      setStream(s);
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play();
      }
    } catch {
      setCamError("Camera access was blocked. Allow camera access, or upload a selfie instead.");
    }
  }

  function capture() {
    const v = video.current;
    if (!v) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 480;
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    onCapture(c.toDataURL("image/jpeg", 0.85));
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  }

  function upload(file: File) {
    const r = new FileReader();
    r.onload = () => onCapture(String(r.result));
    r.readAsDataURL(file);
  }

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success-strong">
        <ShieldCheck className="size-4" aria-hidden="true" /> {verifiedWith} verified
      </p>
      <p className="text-sm text-gray-700">
        Now take a selfie so we can confirm it&apos;s really you. Face the camera in good light,
        without glasses or a hat.
      </p>
      <div className="overflow-hidden rounded-xl bg-gray-900">
        <video
          ref={video}
          playsInline
          muted
          className={`aspect-[4/3] w-full object-cover ${stream ? "" : "hidden"}`}
          aria-label="Camera preview"
        />
        {!stream && (
          <div className="flex aspect-[4/3] items-center justify-center text-gray-300">
            <Camera className="size-10" aria-hidden="true" />
          </div>
        )}
      </div>
      {camError && <p className="text-sm text-danger-strong">{camError}</p>}
      {stream ? (
        <Button className="h-11 w-full" onClick={capture} disabled={busy}>
          Capture selfie
        </Button>
      ) : (
        <Button className="h-11 w-full" onClick={start} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {busy ? "Checking…" : "Start camera"}
        </Button>
      )}
      <label className="block text-center text-sm text-primary-700 underline-offset-4 hover:underline">
        <input
          type="file"
          accept="image/*"
          capture="user"
          className="sr-only"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        Or upload a selfie
      </label>
    </div>
  );
}
