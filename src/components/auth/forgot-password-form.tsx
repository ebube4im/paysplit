"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { emailOnlySchema } from "@/shared/schemas/auth";
import { applyApiError } from "./apply-errors";

type Values = z.infer<typeof emailOnlySchema>;

export function ForgotPasswordForm({ expired }: { expired?: boolean }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(
    expired ? "That reset link has expired or was already used. Request a new one." : null,
  );
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(emailOnlySchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api("/api/v1/auth/forgot-password", { body: values });
      setSentTo(values.email);
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  if (sentTo) {
    return (
      <p role="status" className="rounded-xl bg-primary-50 p-4 text-sm text-primary-900">
        If an account exists for <strong className="break-all">{sentTo}</strong>, we&apos;ve sent a
        link to reset your password. It expires in 1 hour.
      </p>
    );
  }
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormError message={formError} />
      <Field
        label="Email address"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Button type="submit" className="h-11 w-full" disabled={isSubmitting}>
        {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
        Send reset link
      </Button>
    </form>
  );
}
