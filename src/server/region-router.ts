/**
 * Region router (Scope App. B): picks the KYC adapter for a user's country. Nigeria is live
 * (Dojah sandbox). Other countries are configured in KYC_FIELDS_BY_COUNTRY as an extension
 * point: adding one means writing an adapter for the VerificationProvider port and mapping it here.
 */
import { DojahVerificationProvider } from "@/server/adapters/dojah/dojah-verification-provider";
import { DomainError } from "@/server/core/errors";
import {
  KYC_FIELDS_BY_COUNTRY,
  type VerificationProvider,
} from "@/server/ports/VerificationProvider";

let dojah: VerificationProvider | undefined;
let override: VerificationProvider | undefined;

export function setVerificationProviderForTests(p: VerificationProvider | undefined) {
  override = p;
}

export function getVerificationProvider(country: string | null): VerificationProvider {
  if (override) return override;
  const cfg = country ? KYC_FIELDS_BY_COUNTRY[country] : undefined;
  if (!country || !cfg?.live) {
    throw new DomainError(
      "PROVIDER_UNAVAILABLE",
      "Identity verification isn't available for your country yet. You can still set up wallets and rules.",
    );
  }
  if (country === "NG") {
    if (!dojah) {
      const appId = process.env.DOJAH_APP_ID;
      const secretKey = process.env.DOJAH_SECRET_KEY;
      if (!appId || !secretKey) {
        throw new DomainError(
          "PROVIDER_UNAVAILABLE",
          "Identity verification is temporarily unavailable.",
        );
      }
      dojah = new DojahVerificationProvider({
        appId,
        secretKey,
        baseUrl: process.env.DOJAH_BASE_URL ?? "https://sandbox.dojah.io",
      });
    }
    return dojah;
  }
  throw new DomainError(
    "PROVIDER_UNAVAILABLE",
    "Identity verification isn't available for your country yet.",
  );
}
