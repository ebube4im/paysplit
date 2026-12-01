import { describe, expect, it } from "vitest";
import { compareRecords } from "./reconciliation";

describe("reconciliation comparison", () => {
  it("flags missing, amount and status mismatches; ignores simulated and matching records", () => {
    const issues = compareRecords(
      {
        payins: [
          { reference: "p_ok", amountKobo: 100n },
          { reference: "p_missing", amountKobo: 100n },
          { reference: "p_amount", amountKobo: 100n },
        ],
        transfers: [
          {
            reference: "psx_ok",
            amountKobo: 50n,
            status: "success",
            providerTransferCode: "TRF_1",
          },
          {
            reference: "psx_status",
            amountKobo: 50n,
            status: "pending",
            providerTransferCode: "TRF_2",
          },
          {
            reference: "psx_sim",
            amountKobo: 50n,
            status: "success",
            providerTransferCode: "TRF_SIM_x",
          },
          {
            reference: "psx_failed_never_sent",
            amountKobo: 50n,
            status: "failed",
            providerTransferCode: null,
          },
        ],
      },
      [
        { reference: "p_ok", kind: "payin", amountKobo: 100n, status: "success" },
        { reference: "p_amount", kind: "payin", amountKobo: 999n, status: "success" },
        { reference: "psx_ok", kind: "transfer", amountKobo: 50n, status: "success" },
        { reference: "psx_status", kind: "transfer", amountKobo: 50n, status: "failed" },
        { reference: "psx_orphan", kind: "transfer", amountKobo: 70n, status: "success" },
        {
          reference: "ch_ours",
          kind: "payin",
          amountKobo: 10n,
          status: "success",
          customerCode: "CUS_ours",
        },
        {
          reference: "ch_other",
          kind: "payin",
          amountKobo: 10n,
          status: "success",
          customerCode: "CUS_other",
        },
      ],
      new Set(["CUS_ours"]),
    );
    expect(issues.map((i) => `${i.type}:${i.reference}`).sort()).toEqual([
      "amount_mismatch:p_amount",
      "missing_at_provider:p_missing",
      "missing_locally:ch_ours",
      "missing_locally:psx_orphan",
      "status_mismatch:psx_status",
    ]);
  });
});
