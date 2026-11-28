"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownToLine,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Gift,
  Pencil,
  Plus,
  Search,
  Settings2,
  Star,
  Tag,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { apiJson, ApiError } from "@/lib/api";
import { POINTS_PER_ACCEPTED_ORDER, formatMoney } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";

type Program = {
  name: string;
  description: string;
  pointsPerCurrency: number;
  silverTierPoints: number;
  goldTierPoints: number;
  redemptionDescription: string;
};

type Reward = {
  id: string;
  name: string;
  description: string | null;
  pointsCost: number;
  active: boolean;
};

type Member = {
  id: string;
  customerId: string;
  name: string;
  phone: string | null;
  email: string | null;
  pointsBalance: number;
  tier: string;
  active: boolean;
  joinedAt: string;
  completedOrders: number;
  totalSpent: number;
};

type CustomerOption = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
};

type Redemption = {
  id: string;
  customerId: string;
  customerName: string;
  reward: string;
  pointsUsed: number;
  status: string;
  createdAt: string;
};

type LeaderboardMember = Pick<
  Member,
  "id" | "customerId" | "name" | "phone" | "email" | "pointsBalance" | "tier" | "completedOrders" | "totalSpent"
> & { rankingPoints: number };

type DashboardData = {
  program: Program;
  metrics: {
    totalRewardsIssued: number;
    loyalCustomers: number;
    pointsRedeemed: number;
    averageOrderValue: number;
    completedLoyaltyOrders: number;
  };
  members: Member[];
  membersTotal: number;
  memberPages: number;
  topMembers: LeaderboardMember[];
  topRange: "all" | "7d" | "month";
  tierCounts: { bronze: number; silver: number; gold: number };
  rewards: Reward[];
  recentRewards: Redemption[];
};

type MemberDetails = Member & {
  transactions: { id: string; kind: string; points: number; reason: string | null; createdAt: string; staffName: string | null }[];
  redemptions: { id: string; rewardName: string; pointsUsed: number; status: string; createdAt: string }[];
  orders: { id: string; orderNumber: string; total: number; createdAt: string }[];
};

type FormMode = "program" | "reward" | "adjust" | "redeem";

const EMPTY_PROGRAM: Program = {
  name: "Cafe Foodizo Rewards",
  description: `Earn ${POINTS_PER_ACCEPTED_ORDER} points when the restaurant accepts your order.`,
  pointsPerCurrency: 1,
  silverTierPoints: 1000,
  goldTierPoints: 5000,
  redemptionDescription: "Rewards are redeemed using the points shown on each reward.",
};

const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

const tierClass: Record<string, string> = {
  Bronze: "bg-[var(--gold-dim)]/20 text-[var(--gold-dim)]",
  Silver: "bg-[var(--text-muted)]/20 text-[var(--text)]",
  Gold: "bg-[var(--gold)]/20 text-[var(--gold-bright)]",
};

type DeletableKind = "reward" | "transaction" | "member";

const deleteCopy: Record<DeletableKind, { title: string; effect: string; done: string }> = {
  reward: {
    title: "Remove reward?",
    effect: " will no longer be offered. Points already earned or redeemed stay unchanged.",
    done: "Reward removed.",
  },
  transaction: {
    title: "Remove redemption record?",
    effect: " will be deleted permanently. The points spent on it return to that member's balance.",
    done: "Redemption record removed.",
  },
  member: {
    title: "Delete member record?",
    effect:
      " loses their loyalty membership and points history. Their orders, printed bills and customer record stay.",
    done: "Member record deleted.",
  },
};

export function RewardsManager({ canManage }: { canManage: boolean }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState("");
  const [formMode, setFormMode] = useState<FormMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [memberStatus, setMemberStatus] = useState("all");
  const [topPeriod, setTopPeriod] = useState<"all" | "7d" | "month">("all");
  const [recentSearch, setRecentSearch] = useState("");
  const [memberDetails, setMemberDetails] = useState<MemberDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [selectedRewardId, setSelectedRewardId] = useState("");
  const [editingReward, setEditingReward] = useState<Reward | null>(null);
  const [programForm, setProgramForm] = useState(EMPTY_PROGRAM);
  const [rewardForm, setRewardForm] = useState({ name: "", description: "", pointsCost: "100", active: true });
  const [adjustForm, setAdjustForm] = useState({ customerId: "", points: "", direction: 1, reason: "" });
  const [redemptionKey, setRedemptionKey] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ kind: DeletableKind; id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });
      if (search.trim()) params.set("q", search.trim());
      if (tier) params.set("tier", tier);
      if (memberStatus !== "all") params.set("status", memberStatus);
      params.set("topRange", topPeriod);
      const response = await apiJson<DashboardData>(`/api/dashboard/rewards?${params.toString()}`, {
        cache: "no-store",
      });
      setData(response);
      setProgramForm(response.program);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load rewards and loyalty data.");
    } finally {
      setLoading(false);
    }
  }, [memberStatus, page, search, tier, topPeriod]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setTimeout(() => void load(), search ? 250 : 0);
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, search]);

  async function loadCustomers(query = "", membersOnly = false) {
    try {
      const params = new URLSearchParams({ customerOptions: "1" });
      if (query.trim()) params.set("q", query.trim());
      if (membersOnly) params.set("membersOnly", "1");
      const response = await apiJson<{ customers: CustomerOption[] }>(
        `/api/dashboard/rewards?${params.toString()}`,
        { cache: "no-store" }
      );
      setCustomers(response.customers);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not load customers.");
    }
  }

  function openForm(mode: FormMode, member?: Member, reward?: Reward) {
    setFormMode(mode);
    setEditingReward(mode === "reward" ? reward ?? null : null);
    if (mode === "program" && data) setProgramForm(data.program);
    if (mode === "reward") {
      setRewardForm(
        reward
          ? { name: reward.name, description: reward.description ?? "", pointsCost: String(reward.pointsCost), active: reward.active }
          : { name: "", description: "", pointsCost: "100", active: true }
      );
    }
    if (mode === "adjust") {
      setAdjustForm({ customerId: member?.customerId ?? "", points: "", direction: 1, reason: "" });
      setCustomerSearch(member?.name ?? "");
      void loadCustomers(member?.name ?? "");
    }
    if (mode === "redeem") {
      setSelectedMemberId(member?.customerId ?? "");
      setSelectedRewardId(reward?.id ?? "");
      setRedemptionKey(crypto.randomUUID());
      setCustomerSearch(member?.name ?? "");
      void loadCustomers(member?.name ?? "", true);
    }
  }

  async function openMember(memberId: string) {
    setDetailsLoading(true);
    setMemberDetails(null);
    try {
      const result = await apiJson<{ member: MemberDetails }>(
        `/api/dashboard/rewards?memberId=${encodeURIComponent(memberId)}`,
        { cache: "no-store" }
      );
      setMemberDetails(result.member);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not load member details.");
    } finally {
      setDetailsLoading(false);
    }
  }

  async function saveForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formMode || saving) return;
    setSaving(true);
    try {
      if (formMode === "program") {
        if (Number(programForm.goldTierPoints) <= Number(programForm.silverTierPoints)) {
          toast.error("Gold tier must require more points than Silver.");
          return;
        }
        await apiJson("/api/dashboard/rewards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "program",
            ...programForm,
            pointsPerCurrency: Number(programForm.pointsPerCurrency),
            silverTierPoints: Number(programForm.silverTierPoints),
            goldTierPoints: Number(programForm.goldTierPoints),
          }),
        });
        toast.success("Loyalty program updated.");
      } else if (formMode === "reward") {
        const pointsCost = Number(rewardForm.pointsCost);
        if (!Number.isInteger(pointsCost) || pointsCost < 1) {
          toast.error("Enter a whole-number points cost greater than zero.");
          return;
        }
        await apiJson("/api/dashboard/rewards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: editingReward ? "reward-update" : "reward",
            ...(editingReward ? { id: editingReward.id, active: rewardForm.active } : {}),
            name: rewardForm.name,
            description: rewardForm.description,
            pointsCost,
          }),
        });
        toast.success(editingReward ? "Reward updated." : "Reward created.");
      } else if (formMode === "adjust") {
        const points = Number(adjustForm.points) * adjustForm.direction;
        if (!Number.isInteger(points) || points === 0) {
          toast.error("Enter a whole-number point adjustment greater than zero.");
          return;
        }
        await apiJson("/api/dashboard/rewards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "adjust",
            customerId: adjustForm.customerId,
            points,
            reason: adjustForm.reason,
          }),
        });
        toast.success("Points adjustment recorded.");
      } else {
        await apiJson("/api/dashboard/rewards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "redeem",
            customerId: selectedMemberId,
            rewardId: selectedRewardId,
            idempotencyKey: redemptionKey,
          }),
        });
        toast.success("Reward redeemed and points deducted.");
      }
      setFormMode(null);
      setMemberDetails(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save this loyalty change.");
    } finally {
      setSaving(false);
    }
  }

  async function exportReport() {
    try {
      const report = await apiJson<{
        members: { name: string; phone: string | null; email: string | null; pointsBalance: number; tier: string; active: boolean; joinedAt: string; completedOrders: number; totalSpent: number }[];
        redemptions: { customer: string; reward: string; pointsUsed: number; status: string; createdAt: string }[];
      }>("/api/dashboard/rewards?export=1", { cache: "no-store" });
      const quote = (value: string | number | boolean | null) => {
        const text = String(value ?? "");
        const safeText =
          typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replaceAll('"', '""')}"`;
      };
      const rows = [
        ["Members", "Name", "Phone", "Email", "Points", "Tier", "Completed Orders", "Total Spend", "Active", "Joined"],
        ...report.members.map((member) => [
          "Member",
          member.name,
          member.phone,
          member.email,
          member.pointsBalance,
          member.tier,
          member.completedOrders,
          member.totalSpent,
          member.active,
          member.joinedAt,
        ]),
        ["Redemptions", "Customer", "Reward", "Points Used", "Status", "Date"],
        ...report.redemptions.map((redemption) => [
          "Redemption",
          redemption.customer,
          redemption.reward,
          redemption.pointsUsed,
          redemption.status,
          redemption.createdAt,
        ]),
      ];
      const csv = rows.map((row) => row.map(quote).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "foodizo-loyalty-report.csv";
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Loyalty report exported.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not export the loyalty report.");
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await apiJson("/api/dashboard/rewards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: `${pendingDelete.kind}-delete`, id: pendingDelete.id }),
      });
      toast.success(deleteCopy[pendingDelete.kind].done);
      setPendingDelete(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not remove this item.");
    } finally {
      setDeleting(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading rewards and loyalty…" />;
  if (error && !data) return <ErrorBlock message={error} onRetry={() => void load()} retrying={false} />;
  if (!data) return null;

  const closeModal = () => {
    if (!saving) {
      setFormMode(null);
      setMemberDetails(null);
    }
  };

  const activeRewards = data.rewards.filter((reward) => reward.active);
  const visibleRecentRewards = data.recentRewards.filter((redemption) =>
    `${redemption.customerName} ${redemption.reward} ${redemption.status}`
      .toLowerCase()
      .includes(recentSearch.trim().toLowerCase())
  );
  const selectedReward = data.rewards.find((reward) => reward.id === selectedRewardId);

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--gold-dim)]">
            <span className="h-px w-6 bg-[var(--gold)]" /> Rewards that bring them back
          </p>
          <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Rewards &amp; Loyalty</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">Reward your customers. Build lasting relationships.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-muted)] lg:inline-flex">
            Based on records through {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date())}
          </span>
          {canManage && (
            <button type="button" onClick={() => openForm("program")} className="btn-secondary inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs">
              <Settings2 className="h-4 w-4" /> Edit Program
            </button>
          )}
          <button type="button" onClick={() => void exportReport()} className="btn-secondary inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs">
            <ArrowDownToLine className="h-4 w-4" /> Export Report
          </button>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={Gift} label="Total Rewards Issued" value={data.metrics.totalRewardsIssued.toLocaleString()} accent="gold" hint="redeemed rewards on record" />
        <MetricCard icon={UsersRound} label="Loyal Customers" value={data.metrics.loyalCustomers.toLocaleString()} accent="green" hint="active loyalty memberships" />
        <MetricCard icon={Star} label="Points Redeemed" value={data.metrics.pointsRedeemed.toLocaleString()} accent="purple" hint="points used on redeemed rewards" />
        <MetricCard icon={Tag} label="Avg. Order Value (Loyalty)" value={formatMoney(data.metrics.averageOrderValue)} accent="orange" hint={`${data.metrics.completedLoyaltyOrders.toLocaleString()} completed loyalty orders`} />
      </section>

      <section className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(290px,0.8fr)]">
        <section className="card flex min-w-0 flex-col overflow-hidden xl:h-[26rem]" id="recent-rewards">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--gold)]/10 text-[var(--gold-dim)]"><Gift className="h-4 w-4" /></span>
              <h2 className="truncate font-display text-base font-semibold">Recent Rewards</h2>
              {data.recentRewards.length > 0 && <span className="shrink-0 rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--text-muted)]">{visibleRecentRewards.length}</span>}
            </div>
            <label className="relative w-full sm:max-w-xs sm:min-w-[190px] sm:w-auto">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
              <input value={recentSearch} onChange={(event) => setRecentSearch(event.target.value)} placeholder="Search customer, reward or status" aria-label="Search recent rewards" className="input-theme h-9 w-full rounded-xl py-2 pl-9 pr-3 text-xs" />
            </label>
          </div>
          {data.recentRewards.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center">
              <Gift className="mb-2 h-7 w-7 text-[var(--text-dim)]" />
              <p className="font-medium">No reward redemptions yet</p>
              <p className="mt-1 text-sm text-[var(--text-muted)]">Completed redemptions will appear here.</p>
            </div>
          ) : visibleRecentRewards.length === 0 ? (
            <p className="flex-1 px-5 py-10 text-center text-sm text-[var(--text-muted)]">No redemptions match “{recentSearch.trim()}”.</p>
          ) : (
            <ul className="grid max-h-[21rem] flex-1 auto-rows-min content-start gap-2.5 overflow-y-auto p-3 sm:grid-cols-2 xl:max-h-none">
              {visibleRecentRewards.map((redemption) => (
                <li key={redemption.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/70 p-3 transition hover:border-[var(--gold)]/40 hover:bg-[var(--gold)]/[0.04]">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--gold)]/15 text-[11px] font-bold uppercase text-[var(--gold-dim)]">{redemption.customerName.slice(0, 1)}</span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm" title={redemption.customerName}>{redemption.customerName}</b>
                      <small className="mt-0.5 block truncate text-xs text-[var(--text-muted)]" title={redemption.reward}>{redemption.reward}</small>
                    </span>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--gold)]/10 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--gold-dim)]">{redemption.pointsUsed.toLocaleString()} pts</span>
                  </div>
                  <div className="flex min-w-0 items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--success)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]">{redemption.status}</span>
                      <small className="truncate text-[10px] text-[var(--text-dim)]">{dateLabel(redemption.createdAt)}</small>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <button type="button" onClick={() => void openMember(redemption.customerId)} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--gold-dim)] transition hover:bg-[var(--gold)]/10">Details</button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              kind: "transaction",
                              id: redemption.id,
                              name: `${redemption.customerName} · ${redemption.reward}`,
                            })
                          }
                          aria-label={`Remove ${redemption.customerName} · ${redemption.reward}`}
                          className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="flex min-w-0 flex-col xl:h-[26rem]">
          <section className="card flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--gold)]/10 text-[var(--gold-dim)]"><Gift className="h-4 w-4" /></span><h2 className="truncate font-display text-base font-semibold">Available Rewards</h2>{activeRewards.length > 0 && <span className="shrink-0 rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--text-muted)]">{activeRewards.length}</span>}</div>
              {canManage && <button type="button" onClick={() => openForm("reward")} aria-label="Add reward" className="shrink-0 rounded-lg p-1.5 text-[var(--gold-dim)] transition hover:bg-[var(--bg-soft)]"><Plus className="h-4 w-4" /></button>}
            </div>
            <div className="max-h-[21rem] flex-1 divide-y divide-[var(--border)] overflow-y-auto xl:max-h-none">
              {activeRewards.length === 0 ? <p className="px-4 py-6 text-sm text-[var(--text-muted)]">No active rewards have been configured.</p> : activeRewards.map((reward) => (
                <div key={reward.id} className="flex min-w-0 items-center gap-3 px-4 py-2.5 transition hover:bg-[var(--bg-elevated)]/70">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--gold)]/10 text-[var(--gold-dim)]"><Gift className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1"><b className="block truncate text-sm" title={reward.name}>{reward.name}</b><small className="mt-0.5 block truncate text-xs text-[var(--text-muted)]" title={reward.description || `${reward.pointsCost.toLocaleString()} points to redeem`}>{reward.description || `${reward.pointsCost.toLocaleString()} points to redeem`}</small></span>
                  <div className="flex shrink-0 flex-col items-end gap-1"><span className="whitespace-nowrap rounded-full bg-[var(--gold)]/10 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--gold-dim)]">{reward.pointsCost.toLocaleString()} pts</span><div className="flex items-center gap-1"><button type="button" onClick={() => openForm("redeem", undefined, reward)} className="rounded-lg px-2 py-1 text-[10px] font-semibold text-[var(--gold-dim)] transition hover:bg-[var(--gold)]/10">Redeem</button>{canManage && <button type="button" onClick={() => openForm("reward", undefined, reward)} aria-label={`Edit ${reward.name}`} className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-soft)] hover:text-[var(--text)]"><Pencil className="h-3.5 w-3.5" /></button>}{canManage && <button type="button" onClick={() => setPendingDelete({ kind: "reward", id: reward.id, name: reward.name })} aria-label={`Remove ${reward.name}`} className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"><Trash2 className="h-3.5 w-3.5" /></button>}</div></div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </section>

      <section className="grid items-stretch gap-4 lg:grid-cols-2">
        <section className="card flex min-h-0 flex-col overflow-hidden lg:h-[24rem]">
          <div className="border-b border-[var(--border)] px-4 py-3.5 sm:px-5">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--gold)]/10 text-[var(--gold-dim)]"><UsersRound className="h-4.5 w-4.5" /></span>
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold">Loyalty Members</h2>
                <p className="mt-0.5 break-words text-xs text-[var(--text-muted)]">{data.program.name} · {POINTS_PER_ACCEPTED_ORDER} points per accepted order</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-[var(--text-dim)]">{data.program.description}</p>
              </div>
            </div>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(96px,128px)_minmax(0,1fr)] items-center gap-4 p-4 sm:p-5">
            <div
              className="relative mx-auto grid aspect-square w-full max-w-32 place-items-center rounded-full"
              style={{
                background: `conic-gradient(var(--gold) 0 ${tierShare(data.tierCounts.bronze, data.tierCounts)}%, var(--border-strong) ${tierShare(data.tierCounts.bronze, data.tierCounts)}% ${tierShare(data.tierCounts.bronze + data.tierCounts.silver, data.tierCounts)}%, var(--gold-bright) ${tierShare(data.tierCounts.bronze + data.tierCounts.silver, data.tierCounts)}% 100%)`,
              }}
            >
              <div className="grid h-[76%] w-[76%] place-items-center rounded-full bg-[var(--bg-card)] text-center">
                <span><b className="block font-display text-2xl tabular-nums">{data.metrics.loyalCustomers.toLocaleString()}</b><small className="text-[10px] text-[var(--text-muted)]">Active members</small></span>
              </div>
            </div>
            <div className="min-w-0 space-y-3 text-xs">
              <TierCount label="Bronze" count={data.tierCounts.bronze} color="bg-[var(--gold-dim)]" />
              <TierCount label="Silver" count={data.tierCounts.silver} color="bg-[var(--text-muted)]" />
              <TierCount label="Gold" count={data.tierCounts.gold} color="bg-[var(--gold)]" />
            </div>
          </div>
          <div className="mt-auto grid grid-cols-2 border-t border-[var(--border)] text-center">
            <div className="p-3"><b className="block font-display text-lg tabular-nums">{data.membersTotal.toLocaleString()}</b><span className="text-[10px] leading-tight text-[var(--text-muted)] sm:text-xs">Members matching filter</span></div>
            <div className="border-l border-[var(--border)] p-3"><b className="block font-display text-lg tabular-nums">{data.metrics.completedLoyaltyOrders.toLocaleString()}</b><span className="text-[10px] leading-tight text-[var(--text-muted)] sm:text-xs">Eligible completed orders</span></div>
          </div>
        </section>

        <section className="card flex min-h-0 flex-col overflow-hidden lg:h-[24rem]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3.5">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold"><Award className="h-4.5 w-4.5 text-[var(--gold-dim)]" /> Top Members</h2>
            <select
              aria-label="Top member ranking period"
              value={topPeriod}
              onChange={(event) => setTopPeriod(event.target.value as "all" | "7d" | "month")}
              className="input-theme h-8 min-w-0 rounded-lg px-2 py-1.5 text-[10px]"
            >
              <option value="all">Current balance</option>
              <option value="7d">Last 7 days</option>
              <option value="month">This month</option>
            </select>
          </div>
          <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto p-3">
            {data.topMembers.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-[var(--text-muted)]">No loyalty members yet.</p>
            ) : data.topMembers.map((member, index) => (
              <button key={member.id} type="button" onClick={() => void openMember(member.id)} className="flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2.5 text-left transition hover:border-[var(--gold)]/40 hover:bg-[var(--gold)]/[0.04]">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--gold)]/15 text-xs font-bold text-[var(--gold-dim)]">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5"><b className="truncate text-sm">{member.name}</b><span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${tierClass[member.tier] ?? "bg-[var(--bg-soft)] text-[var(--text-muted)]"}`}>{member.tier}</span></span>
                  <small className="mt-0.5 block truncate text-[10px] text-[var(--text-muted)]">{member.completedOrders.toLocaleString()} orders · {formatMoney(member.totalSpent)} spent</small>
                  <small className="block truncate text-[10px] text-[var(--text-dim)]">{topPeriod === "all" ? "Current balance" : `${member.rankingPoints.toLocaleString()} net points in period`}</small>
                </span>
                <span className="shrink-0 text-right"><b className="block text-xs tabular-nums">{member.pointsBalance.toLocaleString()}</b><small className="text-[9px] text-[var(--text-muted)]">points</small></span>
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-dim)]" />
              </button>
            ))}
          </div>
        </section>
      </section>

      <section className="card overflow-hidden" id="loyalty-members">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3.5 sm:px-5">
          <div><h2 className="font-display text-lg font-semibold">Member Records</h2><p className="text-xs text-[var(--text-muted)]">Registered customer accounts ranked by current points balance.</p></div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--text-muted)]">{data.membersTotal.toLocaleString()} member records</span>
            <button type="button" onClick={() => openForm("adjust")} className="btn-secondary inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs">
              <Award className="h-4 w-4" /> Manage Points
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-b border-[var(--border)] px-4 py-3">
          <label className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
            <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name, email, phone…" className="input-theme w-full rounded-xl py-2 pl-9 pr-3 text-sm" />
          </label>
          <select value={tier} onChange={(event) => { setTier(event.target.value); setPage(1); }} aria-label="Filter members by tier" className="input-theme rounded-xl px-3 py-2 text-sm">
            <option value="">All tiers</option><option value="Bronze">Bronze</option><option value="Silver">Silver</option><option value="Gold">Gold</option>
          </select>
          <select aria-label="Filter member status" className="input-theme rounded-xl px-3 py-2 text-sm" value={memberStatus} onChange={(event) => { setMemberStatus(event.target.value); setPage(1); }}>
            <option value="all">All membership statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
        </div>
        {data.members.length === 0 ? (
          <div className="px-5 py-12 text-center"><UsersRound className="mx-auto mb-3 h-8 w-8 text-[var(--text-dim)]" /><p className="font-medium">No loyalty members found</p><p className="mt-1 text-sm text-[var(--text-muted)]">Customer accounts join loyalty when they first earn or receive points.</p></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="bg-[var(--bg-elevated)] text-xs text-[var(--text-muted)]"><tr><th className="px-4 py-2.5 font-medium">Member</th><th className="px-4 py-2.5 font-medium">Points</th><th className="px-4 py-2.5 font-medium">Tier</th><th className="px-4 py-2.5 font-medium">Completed orders</th><th className="px-4 py-2.5 font-medium">Total spend</th><th className="px-4 py-2.5 font-medium">Member since</th><th className="px-4 py-2.5 font-medium">Status</th><th className="px-4 py-2.5 text-right font-medium">Action</th></tr></thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.members.map((member) => (
                  <tr key={member.id} className="transition hover:bg-[var(--bg-elevated)]/70">
                    <td className="px-4 py-2.5"><button type="button" onClick={() => void openMember(member.id)} className="text-left"><b className="block hover:text-[var(--gold-dim)]">{member.name}</b><span className="text-xs text-[var(--text-muted)]">{[member.phone, member.email].filter(Boolean).join(" · ") || "No contact details"}</span></button></td>
                    <td className="px-4 py-2.5 font-semibold tabular-nums">{member.pointsBalance.toLocaleString()} pts</td>
                    <td className="px-4 py-2.5"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tierClass[member.tier] ?? ""}`}>{member.tier}</span></td>
                    <td className="px-4 py-2.5 tabular-nums">{member.completedOrders.toLocaleString()}</td>
                    <td className="px-4 py-2.5 tabular-nums">{formatMoney(member.totalSpent)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-[var(--text-muted)]">{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(member.joinedAt))}</td>
                    <td className="px-4 py-2.5"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${member.active ? "bg-[var(--success)]/10 text-[var(--success)]" : "bg-[var(--bg-soft)] text-[var(--text-muted)]"}`}>{member.active ? "Active" : "Inactive"}</span></td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button type="button" onClick={() => openForm("adjust", member)} className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--gold)]/50">Manage</button>
                        {canManage && <button type="button" onClick={() => setPendingDelete({ kind: "member", id: member.id, name: member.name })} aria-label={`Delete member record for ${member.name}`} className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"><Trash2 className="h-4 w-4" /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.memberPages > 1 && (
          <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-3 text-xs">
            <span className="text-[var(--text-muted)]">Page {page} of {data.memberPages}</span>
            <div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="btn-secondary rounded-lg px-2 py-1 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button type="button" disabled={page >= data.memberPages} onClick={() => setPage((current) => current + 1)} className="btn-secondary rounded-lg px-2 py-1 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div>
          </div>
        )}
      </section>

      {(formMode || memberDetails || detailsLoading) && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3 sm:p-5" onClick={closeModal}>
          <section role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()} className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-2xl sm:max-h-[calc(100dvh-2.5rem)]">
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <div><h2 className="font-display text-xl">{formMode ? formTitle(formMode, editingReward) : "Member details"}</h2><p className="text-xs text-[var(--text-muted)]">{formMode ? "Changes are saved to the loyalty records." : memberDetails?.name ?? "Loading member record…"}</p></div>
              <button type="button" onClick={closeModal} disabled={saving} aria-label="Close dialog" className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-soft)] disabled:opacity-50"><X className="h-4 w-4" /></button>
            </div>
            {detailsLoading ? <div className="p-8"><LoadingBlock label="Loading member details…" /></div> : formMode ? (
              <form onSubmit={(event) => void saveForm(event)} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {formMode === "program" && <ProgramFields value={programForm} onChange={setProgramForm} />}
                  {formMode === "reward" && <RewardFields value={rewardForm} onChange={setRewardForm} />}
                  {formMode === "adjust" && <AdjustFields value={adjustForm} onChange={setAdjustForm} customers={customers} search={customerSearch} onSearch={(value) => { setCustomerSearch(value); void loadCustomers(value); }} />}
                  {formMode === "redeem" && <RedeemFields customerId={selectedMemberId} rewardId={selectedRewardId} customers={customers} rewards={activeRewards} onCustomer={setSelectedMemberId} onReward={setSelectedRewardId} selectedReward={selectedReward} search={customerSearch} onSearch={(value) => { setCustomerSearch(value); void loadCustomers(value, true); }} />}
                </div>
                <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--border)] px-5 py-4">
                  <button type="button" onClick={closeModal} disabled={saving} className="btn-secondary rounded-xl px-4 py-2 text-sm">Cancel</button>
                  <button type="submit" disabled={saving || (formMode === "redeem" && (!selectedMemberId || !selectedRewardId))} className="btn-primary rounded-xl px-5 py-2 text-sm disabled:opacity-50">{saving ? "Saving…" : formMode === "redeem" ? "Confirm Redemption" : "Save Changes"}</button>
                </div>
              </form>
            ) : memberDetails ? (
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-elevated)] p-4">
                  <div><b className="text-lg">{memberDetails.name}</b><p className="text-xs text-[var(--text-muted)]">{[memberDetails.phone, memberDetails.email].filter(Boolean).join(" · ") || "No contact information"}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{memberDetails.completedOrders} completed order(s) · {formatMoney(memberDetails.totalSpent)} spent</p></div>
                  <div className="text-right"><b className="block text-xl">{memberDetails.pointsBalance.toLocaleString()} pts</b><span className={`rounded-full px-2 py-1 text-xs font-semibold ${tierClass[memberDetails.tier]}`}>{memberDetails.tier}</span></div>
                </div>
                <div className="flex gap-2"><button type="button" onClick={() => openForm("adjust", memberDetails)} className="btn-secondary rounded-lg px-3 py-2 text-xs">Adjust Points</button><button type="button" onClick={() => openForm("redeem", memberDetails)} className="btn-primary rounded-lg px-3 py-2 text-xs">Redeem Reward</button></div>
                <h3 className="font-semibold">Points history</h3>
                {memberDetails.transactions.length ? <div className="space-y-2">{memberDetails.transactions.map((transaction) => <div key={transaction.id} className="flex items-center justify-between rounded-lg border border-[var(--border)] px-3 py-2 text-xs"><span><b>{transaction.kind.replaceAll("_", " ")}</b><small className="block text-[var(--text-muted)]">{transaction.reason || "Points transaction"}{transaction.staffName ? ` · by ${transaction.staffName}` : ""} · {dateLabel(transaction.createdAt)}</small></span><b className={transaction.points >= 0 ? "text-[var(--success)]" : "text-[var(--danger)]"}>{transaction.points > 0 ? "+" : ""}{transaction.points}</b></div>)}</div> : <p className="text-sm text-[var(--text-muted)]">No points transactions.</p>}
                <h3 className="font-semibold">Reward history</h3>
                {memberDetails.redemptions.length ? <div className="space-y-2">{memberDetails.redemptions.map((redemption) => <div key={redemption.id} className="flex justify-between rounded-lg border border-[var(--border)] px-3 py-2 text-xs"><span>{redemption.rewardName}<small className="block text-[var(--text-muted)]">{dateLabel(redemption.createdAt)} · {redemption.status}</small></span><b>{redemption.pointsUsed} pts</b></div>)}</div> : <p className="text-sm text-[var(--text-muted)]">No reward redemptions.</p>}
                <h3 className="font-semibold">Recent completed orders</h3>
                {memberDetails.orders.length ? <div className="space-y-2">{memberDetails.orders.map((order) => <div key={order.id} className="flex justify-between rounded-lg border border-[var(--border)] px-3 py-2 text-xs"><span>{order.orderNumber}<small className="ml-2 text-[var(--text-muted)]">{dateLabel(order.createdAt)}</small></span><b>{formatMoney(order.total)}</b></div>)}</div> : <p className="text-sm text-[var(--text-muted)]">No completed linked orders.</p>}
              </div>
            ) : <p className="p-5 text-sm text-[var(--text-muted)]">No member details to show.</p>}
          </section>
        </div>
      )}
      {pendingDelete && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-3 sm:p-5" onClick={() => { if (!deleting) setPendingDelete(null); }}>
          <section role="dialog" aria-modal="true" aria-label={`Remove ${pendingDelete.name}`} onClick={(event) => event.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-2xl">
            <h2 className="font-display text-lg">
              {deleteCopy[pendingDelete.kind].title}
            </h2>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              <b className="text-[var(--text)]">{pendingDelete.name}</b>
              {deleteCopy[pendingDelete.kind].effect}
            </p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} disabled={deleting} className="btn-secondary flex-1 rounded-xl px-4 py-2 text-sm disabled:opacity-50">Cancel</button>
              <button type="button" onClick={() => void confirmDelete()} disabled={deleting} className="flex-1 rounded-xl bg-[var(--danger)] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50">{deleting ? "Removing…" : "Remove"}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, accent, hint }: { icon: typeof Gift; label: string; value: string; accent: string; hint: string }) {
  const colors: Record<string, string> = {
    gold: "bg-[var(--gold)]/15 text-[var(--gold-bright)]",
    green: "bg-[var(--success)]/15 text-[var(--success)]",
    purple: "bg-[var(--gold-dim)]/20 text-[var(--champagne)]",
    orange: "bg-[var(--orange)]/15 text-[var(--orange)]",
  };
  return <article className="card flex items-start gap-3 p-4 sm:p-5"><span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${colors[accent]}`}><Icon className="h-5 w-5" /></span><div className="min-w-0"><p className="text-xs text-[var(--text-muted)]">{label}</p><b className="mt-1 block truncate font-display text-2xl tabular-nums">{value}</b><small className="mt-1 block text-[10px] text-[var(--text-dim)]">{hint}</small></div></article>;
}

function TierCount({ label, count, color }: { label: string; count: number; color: string }) {
  return <div className="flex items-center justify-between"><span className="flex items-center gap-2"><i className={`h-2.5 w-2.5 rounded-full ${color}`} />{label}</span><b>{count.toLocaleString()}</b></div>;
}

function tierShare(value: number, tiers: { bronze: number; silver: number; gold: number }) {
  const total = tiers.bronze + tiers.silver + tiers.gold;
  return total ? (value / total) * 100 : 0;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">{label}</span>{children}</label>;
}

const inputClass = "input-theme w-full rounded-xl px-3 py-2.5 text-sm";

function ProgramFields({ value, onChange }: { value: Program; onChange: (value: Program) => void }) {
  return <><Field label="Program name"><input required maxLength={100} className={inputClass} value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} /></Field><Field label="Description"><textarea maxLength={500} rows={2} className={inputClass} value={value.description} onChange={(event) => onChange({ ...value, description: event.target.value })} /></Field><p className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2.5 text-xs text-[var(--text-muted)]">Earning is fixed: <b className="text-[var(--text)]">{POINTS_PER_ACCEPTED_ORDER} points</b> are credited once, when staff accepts the order.</p><div className="grid gap-3 sm:grid-cols-2"><Field label="Silver tier starts at"><input required type="number" min="1" className={inputClass} value={value.silverTierPoints} onChange={(event) => onChange({ ...value, silverTierPoints: Number(event.target.value) })} /></Field><Field label="Gold tier starts at"><input required type="number" min="2" className={inputClass} value={value.goldTierPoints} onChange={(event) => onChange({ ...value, goldTierPoints: Number(event.target.value) })} /></Field></div><Field label="Redemption rules"><textarea required maxLength={500} rows={3} className={inputClass} value={value.redemptionDescription} onChange={(event) => onChange({ ...value, redemptionDescription: event.target.value })} /></Field></>;
}

function RewardFields({ value, onChange }: { value: { name: string; description: string; pointsCost: string; active: boolean }; onChange: (value: { name: string; description: string; pointsCost: string; active: boolean }) => void }) {
  return <><Field label="Reward name"><input required maxLength={100} className={inputClass} value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} /></Field><Field label="Description"><textarea maxLength={300} rows={2} className={inputClass} value={value.description} onChange={(event) => onChange({ ...value, description: event.target.value })} /></Field><Field label="Points required"><input required type="number" min="1" step="1" className={inputClass} value={value.pointsCost} onChange={(event) => onChange({ ...value, pointsCost: event.target.value })} /></Field><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.active} onChange={(event) => onChange({ ...value, active: event.target.checked })} /> Reward is active</label><p className="flex items-center gap-2 text-xs text-[var(--text-muted)]"><Check className="h-4 w-4 text-[var(--success)]" /> Existing redemptions keep their historical reward name and point cost.</p></>;
}

function AdjustFields({ value, onChange, customers, search, onSearch }: { value: { customerId: string; points: string; direction: number; reason: string }; onChange: (value: { customerId: string; points: string; direction: number; reason: string }) => void; customers: CustomerOption[]; search: string; onSearch: (value: string) => void }) {
  return <><Field label="Find customer"><input className={inputClass} value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search by name, phone, or email" /></Field><Field label="Customer"><select required className={inputClass} value={value.customerId} onChange={(event) => onChange({ ...value, customerId: event.target.value })}><option value="">Choose a customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></Field><div className="grid gap-3 sm:grid-cols-[1fr_2fr]"><Field label="Adjustment"><select className={inputClass} value={value.direction} onChange={(event) => onChange({ ...value, direction: Number(event.target.value) })}><option value={1}>Add points</option><option value={-1}>Deduct points</option></select></Field><Field label="Points"><input required type="number" min="1" max="1000000" step="1" className={inputClass} value={value.points} onChange={(event) => onChange({ ...value, points: event.target.value })} /></Field></div><Field label="Reason (required for audit history)"><textarea required minLength={3} maxLength={300} rows={3} className={inputClass} value={value.reason} onChange={(event) => onChange({ ...value, reason: event.target.value })} /></Field><p className="text-xs text-[var(--text-muted)]">Your staff account and timestamp are recorded with this adjustment.</p></>;
}

function RedeemFields({ customerId, rewardId, customers, rewards, onCustomer, onReward, selectedReward, search, onSearch }: { customerId: string; rewardId: string; customers: CustomerOption[]; rewards: Reward[]; onCustomer: (value: string) => void; onReward: (value: string) => void; selectedReward?: Reward; search: string; onSearch: (value: string) => void }) {
  return <><Field label="Find loyalty member"><input className={inputClass} value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search by name, phone, or email" /></Field><Field label="Customer"><select required className={inputClass} value={customerId} onChange={(event) => onCustomer(event.target.value)}><option value="">Choose an active loyalty member</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></Field><Field label="Reward"><select required className={inputClass} value={rewardId} onChange={(event) => onReward(event.target.value)}><option value="">Choose a reward</option>{rewards.map((reward) => <option key={reward.id} value={reward.id}>{reward.name} · {reward.pointsCost.toLocaleString()} points</option>)}</select></Field>{selectedReward && <p className="rounded-xl bg-[var(--bg-elevated)] p-3 text-sm">This will deduct <b>{selectedReward.pointsCost.toLocaleString()} points</b> and record the reward as redeemed immediately.</p>}</>;
}

function formTitle(mode: FormMode, reward: Reward | null) {
  if (mode === "program") return "Edit Loyalty Program";
  if (mode === "reward") return reward ? "Edit Reward" : "Add Reward";
  if (mode === "adjust") return "Manage Points";
  return "Redeem a Reward";
}
