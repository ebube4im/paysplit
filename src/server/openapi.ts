/**
 * OpenAPI 3.1 description of /api/v1, served at /api/openapi.json and rendered at /api/docs.
 * Request bodies reference the same rules as the Zod schemas in src/shared/schemas.
 * Auth: send `Authorization: Bearer <Supabase access token>` (scripts/get-token.ts).
 */
type Op = {
  summary: string;
  tag: string;
  body?: Record<string, unknown>;
  query?: string[];
  headers?: string[];
  auth?: "user" | "admin" | "none";
};

const s = (type: string, extra: Record<string, unknown> = {}) => ({ type, ...extra });
const kobo = s("string", { pattern: "^\\d+$", description: "Integer kobo as a string (₦1 = 100)" });

const OPS: Record<string, Record<string, Op>> = {
  "/auth/sign-up": {
    post: {
      tag: "Auth",
      auth: "none",
      summary: "Create an account (sends verification email)",
      body: {
        firstName: s("string"),
        lastName: s("string"),
        email: s("string"),
        password: s("string"),
        confirmPassword: s("string"),
      },
    },
  },
  "/auth/sign-in": {
    post: {
      tag: "Auth",
      auth: "none",
      summary: "Sign in; returns an access token for API clients",
      body: { email: s("string"), password: s("string") },
    },
  },
  "/auth/sign-out": { post: { tag: "Auth", summary: "Sign out" } },
  "/auth/resend-verification": {
    post: {
      tag: "Auth",
      auth: "none",
      summary: "Resend verification email",
      body: { email: s("string") },
    },
  },
  "/auth/forgot-password": {
    post: {
      tag: "Auth",
      auth: "none",
      summary: "Request a password reset email",
      body: { email: s("string") },
    },
  },
  "/auth/reset-password": {
    post: {
      tag: "Auth",
      summary: "Set a new password (recovery session)",
      body: { password: s("string"), confirmPassword: s("string") },
    },
  },
  "/me": {
    get: { tag: "Profile", summary: "Current user profile" },
    patch: {
      tag: "Profile",
      summary: "Update profile, country, phone, timezone, expected salary day",
      body: {
        firstName: s("string"),
        lastName: s("string"),
        country: s("string", { example: "NG" }),
        phone: s("string"),
        timezone: s("string"),
        expectedSalaryDay: s("integer", { minimum: 1, maximum: 31, nullable: true }),
      },
    },
  },
  "/me/onboarding": { get: { tag: "Profile", summary: "Setup checklist state" } },
  "/kyc/identity": {
    post: {
      tag: "KYC",
      summary: "Verify BVN or NIN (Dojah)",
      body: {
        method: s("string", { enum: ["bvn", "nin"] }),
        idNumber: s("string", { pattern: "^\\d{11}$", example: "22222222222" }),
      },
    },
  },
  "/kyc/liveness": {
    post: {
      tag: "KYC",
      summary: "Submit selfie for liveness (base64 image)",
      body: { image: s("string") },
    },
  },
  "/kyc/status": { get: { tag: "KYC", summary: "KYC status" } },
  "/salary-account": {
    get: { tag: "Salary account", summary: "Dedicated account details and balance" },
  },
  "/salary-account/provision": {
    post: {
      tag: "Salary account",
      summary: "Provision the dedicated account (KYC required, idempotent)",
    },
  },
  "/wallets": {
    get: { tag: "Wallets", summary: "List wallets with balances" },
    post: {
      tag: "Wallets",
      summary: "Create a wallet",
      body: {
        name: s("string"),
        category: s("string", {
          enum: [
            "Savings",
            "Emergency",
            "Rent",
            "Bills",
            "Education",
            "Travel",
            "Investment",
            "Other",
          ],
        }),
        targetKobo: kobo,
        description: s("string"),
      },
    },
  },
  "/wallets/{id}": {
    get: { tag: "Wallets", summary: "Wallet detail" },
    patch: {
      tag: "Wallets",
      summary: "Update a wallet",
      body: { name: s("string"), targetKobo: kobo },
    },
    delete: { tag: "Wallets", summary: "Archive a wallet (balance must be zero)" },
  },
  "/wallets/{id}/activity": { get: { tag: "Wallets", summary: "Wallet ledger activity" } },
  "/banks": { get: { tag: "Beneficiaries", summary: "Nigerian banks (cached 24h)" } },
  "/beneficiaries/resolve": {
    post: {
      tag: "Beneficiaries",
      summary: "Resolve account name",
      body: {
        accountNumber: s("string", { example: "0000000000" }),
        bankCode: s("string", { example: "001" }),
      },
    },
  },
  "/beneficiaries": {
    get: { tag: "Beneficiaries", summary: "List beneficiaries (account numbers masked)" },
    post: {
      tag: "Beneficiaries",
      summary: "Add a beneficiary (name resolved server-side)",
      body: {
        name: s("string"),
        category: s("string"),
        bankCode: s("string"),
        accountNumber: s("string"),
        narration: s("string"),
      },
    },
  },
  "/beneficiaries/{id}": {
    get: { tag: "Beneficiaries", summary: "Beneficiary detail" },
    patch: { tag: "Beneficiaries", summary: "Update name/category/narration" },
    delete: { tag: "Beneficiaries", summary: "Remove beneficiary" },
  },
  "/beneficiaries/{id}/reveal": {
    post: { tag: "Beneficiaries", summary: "Reveal full account number (audited)" },
  },
  "/beneficiaries/{id}/transfers": {
    get: { tag: "Beneficiaries", summary: "Transfers to this beneficiary" },
  },
  "/split-rules": {
    get: { tag: "Split rules", summary: "List rules, warnings and next expected date" },
    post: {
      tag: "Split rules",
      summary: "Create a rule (draft unless activate=true)",
      body: {
        name: s("string"),
        destinationType: s("string", { enum: ["wallet", "beneficiary"] }),
        destinationId: s("string", { format: "uuid" }),
        method: s("string", { enum: ["fixed", "percentage"] }),
        amountKobo: kobo,
        percentBps: s("integer", {
          minimum: 1,
          maximum: 10000,
          description: "Basis points: 12.5% = 1250",
        }),
        priority: s("integer", { minimum: 1, maximum: 10 }),
        activate: s("boolean"),
      },
    },
  },
  "/split-rules/{id}": {
    get: { tag: "Split rules", summary: "Rule detail and history" },
    patch: { tag: "Split rules", summary: "Edit a rule" },
    delete: { tag: "Split rules", summary: "Delete a rule (history kept)" },
  },
  "/split-rules/{id}/activate": {
    post: { tag: "Split rules", summary: "Activate (blocked if active percentages exceed 100%)" },
  },
  "/split-rules/{id}/pause": { post: { tag: "Split rules", summary: "Pause" } },
  "/split-rules/{id}/resume": { post: { tag: "Split rules", summary: "Resume" } },
  "/split-rules/reorder": {
    patch: {
      tag: "Split rules",
      summary: "Set priorities",
      body: {
        order: s("array", {
          items: {
            type: "object",
            properties: { id: { type: "string" }, priority: { type: "integer" } },
          },
        }),
      },
    },
  },
  "/split-executions/preview": {
    post: {
      tag: "Splits",
      summary: "Preview Run Now (no writes)",
      body: { salaryPaymentId: s("string", { format: "uuid" }) },
    },
  },
  "/split-executions": {
    get: { tag: "Splits", summary: "Split history" },
    post: {
      tag: "Splits",
      summary: "Run Now (requires Idempotency-Key)",
      headers: ["Idempotency-Key"],
      body: { salaryPaymentId: s("string", { format: "uuid" }) },
    },
  },
  "/split-executions/{id}": {
    get: { tag: "Splits", summary: "Split detail with per-rule breakdown" },
  },
  "/transactions": {
    get: {
      tag: "Transactions",
      summary: "Salary-account transactions from the ledger",
      query: ["type", "from", "to", "q"],
    },
  },
  "/statements": {
    get: {
      tag: "Transactions",
      summary: "Statement (CSV or JSON) that reconciles to the ledger",
      query: ["from", "to", "format"],
    },
  },
  "/notifications": { get: { tag: "Notifications", summary: "Notifications and unread count" } },
  "/notifications/{id}/read": { post: { tag: "Notifications", summary: "Mark one as read" } },
  "/notifications/read-all": { post: { tag: "Notifications", summary: "Mark all as read" } },
  "/admin/overview": { get: { tag: "Admin", auth: "admin", summary: "Platform totals" } },
  "/admin/users": {
    get: { tag: "Admin", auth: "admin", summary: "Users with pay-in eligibility", query: ["q"] },
  },
  "/admin/salary-transactions": {
    get: { tag: "Admin", auth: "admin", summary: "Platform salary payments" },
  },
  "/admin/payins": {
    get: { tag: "Admin", auth: "admin", summary: "Test pay-in runs" },
    post: {
      tag: "Admin",
      auth: "admin",
      summary: "Send a signed test salary pay-in through the webhook path",
      body: { userId: s("string", { format: "uuid" }), amountKobo: kobo },
    },
  },
  "/admin/payins/{id}": {
    get: { tag: "Admin", auth: "admin", summary: "Pay-in run detail with split result" },
  },
  "/admin/reconciliation": {
    get: { tag: "Admin", auth: "admin", summary: "Reconciliation runs and open issues" },
  },
  "/admin/reconciliation/run": {
    post: { tag: "Admin", auth: "admin", summary: "Reconcile the last 7 days against Paystack" },
  },
  "/admin/audit-logs": { get: { tag: "Admin", auth: "admin", summary: "Audit log" } },
};

const errorSchema = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        fields: { type: "object", additionalProperties: { type: "string" } },
      },
    },
  },
};

export function buildOpenApi(serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [path, methods] of Object.entries(OPS)) {
    paths[path] = {};
    for (const [method, op] of Object.entries(methods)) {
      const params = [
        ...(path.includes("{id}")
          ? [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }]
          : []),
        ...(op.query ?? []).map((q) => ({
          name: q,
          in: "query",
          required: false,
          schema: { type: "string" },
        })),
        ...(op.headers ?? []).map((h) => ({
          name: h,
          in: "header",
          required: true,
          schema: { type: "string" },
        })),
      ];
      paths[path][method] = {
        tags: [op.tag],
        summary: op.summary,
        security: op.auth === "none" ? [] : [{ bearer: [] }],
        parameters: params.length ? params : undefined,
        requestBody: op.body
          ? {
              required: true,
              content: { "application/json": { schema: { type: "object", properties: op.body } } },
            }
          : undefined,
        responses: {
          "200": { description: "OK" },
          "401": {
            description: "Not signed in",
            content: { "application/json": { schema: errorSchema } },
          },
          "403": {
            description: "Not allowed (e.g. KYC_REQUIRED)",
            content: { "application/json": { schema: errorSchema } },
          },
          "404": {
            description: "Not found (also returned for other users' resources)",
            content: { "application/json": { schema: errorSchema } },
          },
          "422": {
            description: "Validation error",
            content: { "application/json": { schema: errorSchema } },
          },
          "429": { description: "Rate limited" },
        },
      };
    }
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "PaySplit API",
      version: "1.0.0",
      description:
        "Salary splitting API. Money is integer kobo as strings. Authenticate with `Authorization: Bearer <token>` (get one via POST /auth/sign-in or scripts/get-token.ts). Webhook: POST /api/webhooks/paystack (HMAC-SHA512 signed).",
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
    paths,
  };
}
