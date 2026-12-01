/**
 * Dojah (sandbox) implementation of VerificationProvider.
 * Docs: https://api-docs.dojah.io — BVN /api/v1/kyc/bvn/full, NIN /api/v1/kyc/nin,
 * selfie liveness /api/v1/ml/liveness. Sandbox test values: BVN 22222222222, NIN 70123456789.
 */
import { randomUUID } from "node:crypto";
import { ProviderRejectedError, ProviderUnavailableError } from "@/server/ports/PaymentProvider";
import type {
  IdMethod,
  IdentityLookup,
  LivenessResult,
  VerificationProvider,
} from "@/server/ports/VerificationProvider";

export interface DojahConfig {
  appId: string;
  secretKey: string;
  baseUrl: string;
}

export class DojahVerificationProvider implements VerificationProvider {
  readonly name = "dojah";
  readonly sandbox: boolean;

  constructor(private readonly config: DojahConfig) {
    this.sandbox = /sandbox/.test(config.baseUrl);
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers: {
          AppId: this.config.appId,
          Authorization: this.config.secretKey,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    } catch (e) {
      throw new ProviderUnavailableError("dojah unreachable", e);
    }
    const json = (await res.json().catch(() => null)) as { entity?: T; error?: string } | null;
    if (res.status >= 500 || res.status === 429)
      throw new ProviderUnavailableError(`dojah ${res.status}`);
    if (!res.ok || !json?.entity)
      throw new ProviderRejectedError(json?.error ?? `dojah error ${res.status}`);
    return json.entity;
  }

  async lookupIdentity(method: IdMethod, idNumber: string): Promise<IdentityLookup> {
    const path =
      method === "bvn"
        ? `/api/v1/kyc/bvn/full?bvn=${encodeURIComponent(idNumber)}`
        : `/api/v1/kyc/nin?nin=${encodeURIComponent(idNumber)}`;
    try {
      const e = await this.call<{
        first_name?: string;
        last_name?: string;
        date_of_birth?: string;
      }>("GET", path);
      return {
        found: true,
        firstName: e.first_name,
        lastName: e.last_name,
        dateOfBirth: e.date_of_birth,
        providerReference: `dojah_${method}_${randomUUID()}`,
      };
    } catch (e) {
      if (e instanceof ProviderRejectedError) {
        return {
          found: false,
          providerReference: `dojah_${method}_${randomUUID()}`,
          failureReason: "We could not find a record for that number.",
        };
      }
      throw e;
    }
  }

  async checkLiveness(imageBase64: string): Promise<LivenessResult> {
    const image = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const providerReference = `dojah_liveness_${randomUUID()}`;
    try {
      const e = await this.call<{
        liveness?: { liveness_check?: boolean; liveness_probability?: number };
        face?: { face_detected?: boolean };
      }>("POST", "/api/v1/ml/liveness", { image });
      const passed = !!e.liveness?.liveness_check;
      return {
        status: passed ? "passed" : "failed",
        score: e.liveness?.liveness_probability,
        providerReference,
        failureReason: passed
          ? undefined
          : "We couldn't confirm a live selfie. Try again in good light, facing the camera.",
      };
    } catch (e) {
      if (e instanceof ProviderRejectedError) {
        return {
          status: "failed",
          providerReference,
          failureReason: "No clear face detected. Please retake your selfie.",
        };
      }
      throw e;
    }
  }
}
