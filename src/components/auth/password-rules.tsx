import { Check, X } from "lucide-react";
import { PASSWORD_RULES } from "@/shared/schemas/auth";
import { cn } from "@/lib/utils";

/** Live password requirements. Status is conveyed by icon + text, not colour alone. */
export function PasswordRules({ password }: { password: string }) {
  return (
    <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2" aria-label="Password requirements">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(password);
        return (
          <li
            key={r.id}
            className={cn(
              "flex items-center gap-1.5 text-xs",
              ok ? "text-success-strong" : "text-gray-700",
            )}
          >
            {ok ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <X className="size-3.5" aria-hidden="true" />
            )}
            <span>
              {r.label}
              <span className="sr-only">{ok ? " — met" : " — not met"}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
