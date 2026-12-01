import { z } from "zod";

/** Money crosses the API as an integer kobo STRING (no floats). */
export const koboString = z
  .string()
  .regex(/^\d{1,15}$/, "Amount must be a whole number of kobo")
  .refine((v) => BigInt(v) > 0n, "Amount must be greater than zero");

export const WALLET_CATEGORIES = [
  "Savings",
  "Emergency",
  "Rent",
  "Bills",
  "Education",
  "Travel",
  "Investment",
  "Other",
] as const;
export const BENEFICIARY_CATEGORIES = [
  "Family",
  "Personal",
  "Rent",
  "Utilities",
  "Education",
  "Bills",
  "Other",
] as const;

const name = z.string().trim().min(1, "Name is required").max(50, "Keep it under 50 characters");

export const createWalletSchema = z.object({
  name,
  category: z.enum(WALLET_CATEGORIES),
  targetKobo: koboString.nullable().optional(),
  description: z.string().trim().max(200).nullable().optional(),
});
export const updateWalletSchema = createWalletSchema.partial().strict();
export type CreateWalletInput = z.infer<typeof createWalletSchema>;

export const accountNumberSchema = z.string().regex(/^\d{10}$/, "Account number must be 10 digits");
export const resolveAccountSchema = z.object({
  accountNumber: accountNumberSchema,
  bankCode: z.string().trim().min(2).max(10),
});

export const createBeneficiarySchema = z.object({
  name,
  category: z.enum(BENEFICIARY_CATEGORIES),
  bankCode: z.string().trim().min(2).max(10),
  accountNumber: accountNumberSchema,
  narration: z.string().trim().max(100).nullable().optional(),
});
export const updateBeneficiarySchema = z
  .object({
    name: name.optional(),
    category: z.enum(BENEFICIARY_CATEGORIES).optional(),
    narration: z.string().trim().max(100).nullable().optional(),
  })
  .strict();
export type CreateBeneficiaryInput = z.infer<typeof createBeneficiarySchema>;

export const ruleBaseSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  destinationType: z.enum(["wallet", "beneficiary"]),
  destinationId: z.uuid(),
  method: z.enum(["fixed", "percentage"]),
  amountKobo: koboString.optional(),
  percentBps: z
    .number()
    .int()
    .min(1, "Must be more than 0%")
    .max(10000, "Cannot exceed 100%")
    .optional(),
  priority: z.number().int().min(1).max(10),
  activate: z.boolean().optional(),
});
export const createRuleSchema = ruleBaseSchema.superRefine((v, ctx) => {
  if (v.method === "fixed" && !v.amountKobo) {
    ctx.addIssue({ code: "custom", path: ["amountKobo"], message: "Enter an amount" });
  }
  if (v.method === "percentage" && v.percentBps === undefined) {
    ctx.addIssue({ code: "custom", path: ["percentBps"], message: "Enter a percentage" });
  }
});
export type CreateRuleInput = z.infer<typeof createRuleSchema>;

export const updateRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    method: z.enum(["fixed", "percentage"]).optional(),
    amountKobo: koboString.optional(),
    percentBps: z.number().int().min(1).max(10000).optional(),
    priority: z.number().int().min(1).max(10).optional(),
  })
  .strict();
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;

export const reorderRulesSchema = z.object({
  order: z
    .array(z.object({ id: z.uuid(), priority: z.number().int().min(1).max(10) }))
    .min(1)
    .max(50),
});

export const runSplitSchema = z.object({ salaryPaymentId: z.uuid().optional() });
