/** Identity verification port (Scope App. B). Nigeria: Dojah; other regions: extension point. */
export type IdMethod = "bvn" | "nin";

export interface IdentityLookup {
  found: boolean;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  providerReference: string;
  failureReason?: string;
}

export interface LivenessResult {
  status: "passed" | "failed";
  score?: number;
  providerReference: string;
  failureReason?: string;
}

export interface VerificationProvider {
  readonly name: string;
  readonly sandbox: boolean;
  lookupIdentity(method: IdMethod, idNumber: string): Promise<IdentityLookup>;
  checkLiveness(imageBase64: string): Promise<LivenessResult>;
}

/** Fields each jurisdiction requires (drives the KYC form). Only NG is live. */
export const KYC_FIELDS_BY_COUNTRY: Record<
  string,
  { live: boolean; methods: string[]; liveness: boolean }
> = {
  NG: { live: true, methods: ["bvn", "nin"], liveness: true },
  GH: { live: false, methods: ["ghana_card"], liveness: true },
  KE: { live: false, methods: ["national_id"], liveness: true },
  GB: { live: false, methods: ["passport", "driving_licence"], liveness: true },
  US: { live: false, methods: ["ssn_last4", "passport"], liveness: true },
};
