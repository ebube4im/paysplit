/**
 * Drizzle schema. Tables are added phase by phase (PLAN.md §3):
 * Phase 2 adds users, ledger_*, split_* tables; later phases add the rest.
 *
 * Conventions: money = bigint kobo (mode "bigint"), percentages = basis points int,
 * timestamptz everywhere, uuid PKs, every user-owned row carries user_id.
 */
export {};
