"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { applyApiError } from "@/components/auth/apply-errors";
import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api-client";
import {
  LIVE_COUNTRIES,
  type ProfileStepInput,
  SUPPORTED_COUNTRIES,
  countryName,
  profileStepSchema,
} from "@/shared/schemas/profile";

const PHONE_HINT: Record<string, string> = { NG: "e.g. 0803 123 4567" };

export function ProfileForm({
  defaultCountry,
  defaultPhone,
}: {
  defaultCountry?: string | null;
  defaultPhone?: string | null;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const countries = useMemo(
    () =>
      [...SUPPORTED_COUNTRIES]
        .map((code) => ({ code, name: countryName(code) }))
        .sort((a, b) =>
          a.code === "NG" ? -1 : b.code === "NG" ? 1 : a.name.localeCompare(b.name),
        ),
    [],
  );
  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProfileStepInput>({
    resolver: zodResolver(profileStepSchema),
    defaultValues: { country: defaultCountry ?? "NG", phone: defaultPhone ?? "" },
  });
  const country = watch("country");
  const live = (LIVE_COUNTRIES as string[]).includes(country);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api("/api/v1/me", { method: "PATCH", body: values });
      router.push("/onboarding/kyc");
      router.refresh();
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormError message={formError} />
      <div className="space-y-1.5">
        <Label htmlFor="country">Country of residence</Label>
        <select
          id="country"
          className="h-11 w-full rounded-md border border-input bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
          aria-invalid={!!errors.country || undefined}
          aria-describedby="country-hint"
          {...register("country")}
        >
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
        <p id="country-hint" className="text-xs text-muted-foreground">
          {live
            ? "Identity verification uses your BVN or NIN."
            : "Verification for this country isn't live yet; you can still set up wallets and rules."}
        </p>
        {errors.country && (
          <p className="text-xs font-medium text-danger-strong">{errors.country.message}</p>
        )}
      </div>
      <Field
        label="Phone number"
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        hint={PHONE_HINT[country] ?? "Include your area code"}
        error={errors.phone?.message}
        {...register("phone")}
      />
      <Button type="submit" className="h-11 w-full" disabled={isSubmitting}>
        {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
        Save and continue
      </Button>
    </form>
  );
}
