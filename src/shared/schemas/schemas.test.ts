import { describe, expect, it } from "vitest";
import { PASSWORD_RULES, signInSchema, signUpSchema } from "./auth";
import { profileStepSchema, toE164, updateProfileSchema } from "./profile";

const validSignUp = {
  firstName: "Ada",
  lastName: "Obi-Okeke",
  email: "  Ada@Example.COM ",
  password: "Str0ng!pass",
  confirmPassword: "Str0ng!pass",
};

describe("password policy", () => {
  it.each([
    ["short1!A", true],
    ["Sh0rt!", false], // too short
    ["alllower1!", false],
    ["ALLUPPER1!", false],
    ["NoDigits!!", false],
    ["NoSymbol11", false],
  ])("%s -> valid=%s", (pw, ok) => {
    expect(PASSWORD_RULES.every((r) => r.test(pw))).toBe(ok);
  });
});

describe("sign-up schema", () => {
  it("normalises email and accepts valid input", () => {
    const r = signUpSchema.parse(validSignUp);
    expect(r.email).toBe("ada@example.com");
  });
  it("rejects mismatched confirmation on the confirm field", () => {
    const r = signUpSchema.safeParse({ ...validSignUp, confirmPassword: "Other1!pass" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["confirmPassword"]);
  });
  it("rejects weak passwords and bad names", () => {
    expect(
      signUpSchema.safeParse({ ...validSignUp, password: "weak", confirmPassword: "weak" }).success,
    ).toBe(false);
    expect(signUpSchema.safeParse({ ...validSignUp, firstName: "<script>" }).success).toBe(false);
  });
  it("sign-in only requires a non-empty password (policy is not leaked)", () => {
    expect(signInSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
});

describe("phone numbers", () => {
  it("normalises Nigerian numbers to E.164", () => {
    expect(toE164("0803 123 4567", "NG")).toBe("+2348031234567");
    expect(toE164("+234 803 123 4567", "NG")).toBe("+2348031234567");
  });
  it("rejects numbers that are invalid for the country", () => {
    expect(toE164("12345", "NG")).toBeNull();
    expect(profileStepSchema.safeParse({ country: "NG", phone: "12345" }).success).toBe(false);
  });
  it("PATCH /me schema is strict (no mass assignment of role/kyc)", () => {
    expect(updateProfileSchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ kycStatus: "approved" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ expectedSalaryDay: 31 }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ expectedSalaryDay: 32 }).success).toBe(false);
  });
});
