import type { Metadata } from "next";
import { Landmark, Wallet } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  CreateBeneficiaryDialog,
  CreateWalletDialog,
} from "@/components/destinations/create-dialogs";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { ApiButton, Card, StatusChip } from "@/components/ui-kit";
import { Progress } from "@/components/ui/progress";
import { getCurrentUser } from "@/server/auth/session";
import { formatNaira } from "@/server/core/money";
import { getDb } from "@/server/db";
import { listBeneficiaries, listWallets } from "@/server/services/destinations";

export const metadata: Metadata = { title: "Destination" };

export default async function DestinationsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const { tab = "wallets" } = await searchParams;
  const [wallets, beneficiaries] = await Promise.all([
    listWallets(getDb(), user.id),
    listBeneficiaries(getDb(), user.id),
  ]);
  const total = wallets.reduce((s, w) => s + w.balanceKobo, 0n);

  return (
    <>
      <PageHeader
        title="Destination"
        description={`Wallets hold ${formatNaira(total)} across ${wallets.length} wallet${wallets.length === 1 ? "" : "s"}.`}
        actions={
          <>
            <CreateBeneficiaryDialog />
            <CreateWalletDialog />
          </>
        }
      />
      <nav
        aria-label="Destination type"
        className="mb-6 inline-flex rounded-lg border bg-white p-1"
      >
        {[
          ["wallets", `Wallets (${wallets.length})`],
          ["beneficiaries", `Beneficiaries (${beneficiaries.length})`],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={`/destinations?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={`rounded-md px-4 py-2 text-sm font-medium ${tab === key ? "bg-primary-700 text-white" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "wallets" ? (
        wallets.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No wallets yet"
            description="Create a savings wallet, then add a split rule to fill it every pay day."
            action={<CreateWalletDialog triggerLabel="Create your first wallet" />}
          />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {wallets.map((w) => {
              const pct = w.targetKobo ? Number((w.balanceKobo * 100n) / w.targetKobo) : null;
              return (
                <li key={w.id}>
                  <Card className="h-full space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="font-semibold">{w.name}</h2>
                        <p className="text-xs text-muted-foreground">{w.category}</p>
                      </div>
                      {w.rule ? (
                        <StatusChip status={w.rule.status} />
                      ) : (
                        <StatusChip status="draft" className="opacity-80" />
                      )}
                    </div>
                    <p className="text-2xl font-semibold tabular-nums">
                      {formatNaira(w.balanceKobo)}
                    </p>
                    {pct !== null && (
                      <div className="space-y-1">
                        <Progress
                          value={Math.min(100, pct)}
                          aria-label={`${pct}% of target`}
                          className="h-2"
                        />
                        <p className="text-xs text-muted-foreground">
                          {pct}% of {formatNaira(w.targetKobo!)} target
                        </p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        href={
                          w.rule ? `/split-rules#${w.rule.id}` : `/split-rules?new=wallet:${w.id}`
                        }
                        className="text-sm font-medium text-primary-700 underline-offset-4 hover:underline"
                      >
                        {w.rule ? "Reconfigure rule" : "Create split rule"}
                      </Link>
                      <span className="ml-auto">
                        <ApiButton
                          path={`/api/v1/wallets/${w.id}`}
                          method="DELETE"
                          variant="ghost"
                          size="sm"
                          confirm={`Delete wallet "${w.name}"?`}
                          success="Wallet deleted"
                        >
                          Delete
                        </ApiButton>
                      </span>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )
      ) : beneficiaries.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No beneficiaries yet"
          description="Add a bank account for family, rent or bills."
          action={<CreateBeneficiaryDialog />}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {beneficiaries.map((b) => (
            <li key={b.id}>
              <Card className="h-full space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">{b.name}</h2>
                    <p className="text-xs text-muted-foreground">{b.category}</p>
                  </div>
                  {b.rule ? <StatusChip status={b.rule.status} /> : null}
                </div>
                <p className="text-sm">{b.accountName}</p>
                <p className="text-sm text-gray-700">
                  {b.bankName} · {b.accountNumberMasked}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href={
                      b.rule ? `/split-rules#${b.rule.id}` : `/split-rules?new=beneficiary:${b.id}`
                    }
                    className="text-sm font-medium text-primary-700 underline-offset-4 hover:underline"
                  >
                    {b.rule ? "Reconfigure rule" : "Create split rule"}
                  </Link>
                  <span className="ml-auto">
                    <ApiButton
                      path={`/api/v1/beneficiaries/${b.id}`}
                      method="DELETE"
                      variant="ghost"
                      size="sm"
                      confirm={`Remove beneficiary "${b.name}"?`}
                      success="Beneficiary removed"
                    >
                      Remove
                    </ApiButton>
                  </span>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
