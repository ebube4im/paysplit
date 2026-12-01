import { type CountryCode, getCountries, parsePhoneNumberFromString } from "libphonenumber-js/min";
import { z } from "zod";

export const SUPPORTED_COUNTRIES = getCountries();

/** Countries with a live KYC + payments integration. Others are configured as extension points. */
export const LIVE_COUNTRIES: CountryCode[] = ["NG"];

export function countryName(code: string, locale = "en"): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Normalise a phone number for the given country to E.164, or null if invalid. */
export function toE164(phone: string, country: string): string | null {
  const parsed = parsePhoneNumberFromString(phone, country as CountryCode);
  return parsed?.isValid() ? parsed.number : null;
}

export const countrySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((c) => (SUPPORTED_COUNTRIES as string[]).includes(c), "Select a valid country");

export const timezoneSchema = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Invalid timezone");

/** PATCH /me — every field optional; phone is validated against the (new or current) country. */
export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    country: countrySchema.optional(),
    phone: z.string().trim().min(5).max(20).optional(),
    timezone: timezoneSchema.optional(),
    expectedSalaryDay: z.number().int().min(1).max(31).nullable().optional(),
  })
  .strict();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/** Onboarding profile step: country + phone are both required. */
export const profileStepSchema = z
  .object({ country: countrySchema, phone: z.string().trim().min(5, "Enter your phone number") })
  .superRefine((v, ctx) => {
    if (!toE164(v.phone, v.country)) {
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: `Enter a valid ${countryName(v.country)} phone number`,
      });
    }
  });
export type ProfileStepInput = z.infer<typeof profileStepSchema>;
