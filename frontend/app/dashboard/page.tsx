"use client"

import { useState, useEffect, useCallback } from "react"
import {
  Home,
  LayoutDashboard,
  Users,
  History,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  Loader2,
  TrendingUp,
  Leaf,
  Repeat,
  BarChart2,
} from "lucide-react"
import Image from "next/image"
import { config } from "@/lib/config"

// ── Constants ──────────────────────────────────────────────────────────────────

const API_BASE = config.apiUrl
const CONTRACT = config.tokenCA
const SOLSCAN_TX = "https://solscan.io/tx/"
const ITEMS_PER_PAGE = 10

// ── Types (matching the real backend API) ──────────────────────────────────────

interface ApiStats {
  totalDistributed: string
  totalRounds: number
  totalClaims: number
  totalClaimedSol: string
  currentHolders: number
  qualifiedHolders: number
  lastClaimAt: string | null
  lastDistributionAt: string | null
  avgPerRound: string
  tokenMint: string
}

interface ApiHolder {
  wallet: string
  balance: number
  percentage: number
}

interface ApiHoldersResponse {
  holders: ApiHolder[]
  snapshot: {
    id: number
    createdAt: string
    holderCount: number
    totalSupply: string | number
  } | null
}

interface ApiDistribution {
  id: number
  claimRoundId: number | null
  snapshotId: number | null
  totalAmountSol: string
  holderCount: number
  status: string
  createdAt: string
  completedAt: string | null
}

interface ApiPayment {
  id: number
  wallet: string
  amountSol: string
  tokenBalance: string | number
  percentage: string | number
  txSignature: string | null
  status: string
  errorMessage: string | null
  sentAt: string | null
}

interface ApiDistributionDetail {
  distribution: ApiDistribution
  payments: ApiPayment[]
}

interface DistPagination {
  page: number
  limit: number
  total: number
  totalPages: number
}

// ── Helpers ────────────────────────────────────────────────────────────────────

const truncate = (w: string) =>
  w && w.length >= 8 ? `${w.slice(0, 4)}...${w.slice(-4)}` : w ?? "—"

/** Amounts from the API are already SOL decimal strings — just format them. */
const fmtSol = (s: string | number | undefined | null) => {
  const n = typeof s === "string" ? parseFloat(s) : (s ?? 0)
  if (isNaN(n)) return "0.0000"
  return n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 })
}

/** Distributed amounts are $COFFEE token quantities (despite the legacy *Sol field names). */
const fmtCoffee = (s: string | number | undefined | null) => {
  const n = typeof s === "string" ? parseFloat(s) : (s ?? 0)
  if (isNaN(n)) return "0.00"
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const fmtNum = (n: number | undefined | null) =>
  (n ?? 0).toLocaleString("en-US")

const fmtDate = (s: string | null | undefined) =>
  s
    ? new Date(s).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—"

const distStatusBadge = (status: string) => {
  const s = status?.toLowerCase()
  if (s === "completed") return { cls: "bg-emerald-100 text-emerald-700 border border-emerald-300", label: "DONE" }
  if (s === "pending")   return { cls: "bg-amber-100 text-amber-700 border border-amber-300", label: "PENDING" }
  if (s === "processing")return { cls: "bg-amber-100 text-amber-700 border border-amber-300", label: "PROCESSING" }
  return { cls: "bg-red-100 text-red-700 border border-red-300", label: status?.toUpperCase() ?? "—" }
}

// ── Skeleton ───────────────────────────────────────────────────────────────────

function Sk({ className = "" }: { className?: string }) {
  return <div className={`bg-[#C9DBC7]/40 animate-pulse rounded ${className}`} />
}

// ── Main Component ─────────────────────────────────────────────────────────────

export default function DashboardPage() {
  type Tab = "dashboard" | "holders" | "history"
  const [tab, setTab] = useState<Tab>("dashboard")

  // Data
  const [stats, setStats]               = useState<ApiStats | null>(null)
  const [holdersData, setHoldersData]   = useState<ApiHoldersResponse | null>(null)
  const [distributions, setDistributions] = useState<ApiDistribution[]>([])
  const [distPagination, setDistPagination] = useState<DistPagination>({
    page: 1, limit: ITEMS_PER_PAGE, total: 0, totalPages: 0,
  })
  const [distributionDetails, setDistributionDetails] = useState<
    Record<number, ApiDistributionDetail | null>
  >({})

  // UI
  const [loading, setLoading]               = useState(true)
  const [loadingDist, setLoadingDist]       = useState(false)
  const [refreshing, setRefreshing]         = useState(false)
  const [expandedDist, setExpandedDist]     = useState<number | null>(null)
  const [loadingDetail, setLoadingDetail]   = useState<number | null>(null)
  const [copiedWallet, setCopiedWallet]     = useState<string | null>(null)
  const [currentPage, setCurrentPage]       = useState(1)

  // ── Fetch ────────────────────────────────────────────────────────────────────

  const fetchCoreData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true)
    else setLoading(true)
    try {
      const res  = await fetch(`${API_BASE}/api/stats`)
      const json = await res.json()
      setStats(json)
    } catch (err) {
      console.error("fetchCoreData:", err)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  const fetchHolders = useCallback(async () => {
    try {
      const res  = await fetch(`${API_BASE}/api/holders`)
      const json = await res.json()
      setHoldersData(json)
    } catch (err) {
      console.error("fetchHolders:", err)
    }
  }, [])

  const fetchDistributions = useCallback(async (page: number) => {
    setLoadingDist(true)
    try {
      const res  = await fetch(`${API_BASE}/api/distributions?limit=${ITEMS_PER_PAGE}&page=${page}`)
      const json = await res.json()
      setDistributions(json.distributions ?? [])
      if (json.pagination) setDistPagination(json.pagination)
    } catch (err) {
      console.error("fetchDistributions:", err)
    } finally {
      setLoadingDist(false)
    }
  }, [])

  const fetchDistributionDetail = useCallback(
    async (id: number) => {
      if (id in distributionDetails) return
      setLoadingDetail(id)
      try {
        const res  = await fetch(`${API_BASE}/api/distributions/${id}`)
        const json = await res.json()
        setDistributionDetails((prev) => ({ ...prev, [id]: json }))
      } catch (err) {
        console.error("fetchDistributionDetail:", err)
        setDistributionDetails((prev) => ({ ...prev, [id]: null }))
      } finally {
        setLoadingDetail(null)
      }
    },
    [distributionDetails]
  )

  // ── Effects ──────────────────────────────────────────────────────────────────

  useEffect(() => {
    fetchCoreData()
    fetchHolders()
    fetchDistributions(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-refresh stats + holders every 30 s
  useEffect(() => {
    const id = setInterval(() => {
      fetchCoreData(true)
      fetchHolders()
    }, 30_000)
    return () => clearInterval(id)
  }, [fetchCoreData, fetchHolders])

  // Re-fetch distributions when page changes (only in history tab)
  useEffect(() => {
    if (tab === "history") fetchDistributions(currentPage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, tab])

  // ── Handlers ─────────────────────────────────────────────────────────────────

  const handleExpand = (id: number) => {
    if (expandedDist === id) {
      setExpandedDist(null)
    } else {
      setExpandedDist(id)
      fetchDistributionDetail(id)
    }
  }

  const copyWallet = (wallet: string) => {
    navigator.clipboard.writeText(wallet)
    setCopiedWallet(wallet)
    setTimeout(() => setCopiedWallet(null), 2000)
  }

  // ── Derived ───────────────────────────────────────────────────────────────────

  const { totalPages, total: totalDist } = distPagination

  const pageNumbers = (() => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1)
    const half  = 2
    let   start = Math.max(1, currentPage - half)
    const end   = Math.min(totalPages, start + 4)
    start        = Math.max(1, end - 4)
    return Array.from({ length: end - start + 1 }, (_, i) => start + i)
  })()

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-[#F1F6F0]">

      {/* ── Header ────────────────────────────────────────────────────────────── */}
      <header className="border-b border-[#C9DBC7]/50 bg-[#FFFFFF] sticky top-0 z-50 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <nav className="flex items-center gap-1">
            <a
              href="/"
              className="flex items-center gap-1.5 px-3 py-1.5 text-[#456B54] font-bold text-sm hover:text-[#12351F] hover:bg-[#E7F0E5]/60 rounded-lg transition-colors"
            >
              <Home className="w-4 h-4" />
              HOME
            </a>
            <a
              href="/dashboard"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#176B3B] text-white font-bold text-sm rounded-lg hover:bg-[#115530] transition-colors"
            >
              <LayoutDashboard className="w-4 h-4" />
              DASHBOARD
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <button
              onClick={() => { fetchCoreData(true); fetchHolders() }}
              className="flex items-center gap-1.5 px-2 py-2 text-[#6E8E7B] hover:text-[#12351F] hover:bg-[#E7F0E5]/60 rounded-lg transition-colors"
              title="Refresh data"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <a
              href="https://pump.fun"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center w-9 h-9 bg-[#E7F0E5]/60 hover:bg-[#D7E6D4] rounded-lg transition-colors"
              aria-label="Buy on Pump.fun"
            >
              <Image src="/pump-logomark.svg" alt="Pump.fun" width={20} height={20} />
            </a>
            {config.twitterUrl && (
              <a
                href={config.twitterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center w-9 h-9 bg-[#E7F0E5]/60 text-[#456B54] hover:bg-[#D7E6D4] hover:text-[#12351F] rounded-lg transition-colors"
                aria-label={`Follow ${config.tokenName} on X`}
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* ── Tab Bar ───────────────────────────────────────────────────────────── */}
      <div className="bg-[#FFFFFF] border-b border-[#C9DBC7]/30">
        <div className="max-w-7xl mx-auto px-4 flex items-center gap-1 py-2">
          {(
            [
              { id: "dashboard", Icon: LayoutDashboard, label: "DASHBOARD" },
              { id: "holders",   Icon: Users,            label: "HOLDERS"   },
              { id: "history",   Icon: History,          label: "HISTORY"   },
            ] as const
          ).map(({ id, Icon, label }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-4 py-2 font-black text-sm rounded-lg transition-colors ${
                tab === id
                  ? "bg-[#F8FBF7] text-[#6E8E7B] shadow-sm border border-[#C9DBC7]/50"
                  : "text-[#456B54] hover:text-[#12351F] hover:bg-[#F8FBF7]"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
          {/* Live indicator */}
          <div className="ml-auto flex items-center gap-2 pr-1">
            <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
            <span className="text-xs font-bold text-emerald-600 hidden sm:inline">LIVE · AUTO-REFRESH 30s</span>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 py-6">

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 1 — DASHBOARD
        ═══════════════════════════════════════════════════════════════════════ */}
        {tab === "dashboard" && (
          <div className="space-y-4">

            {/* Stat cards — 2×2 → 4-col */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">

              {/* Total Claimed SOL */}
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <Leaf className="w-4 h-4 text-[#176B3B]" />
                  <p className="text-xs font-bold text-[#176B3B]">TOTAL CLAIMED</p>
                </div>
                {loading ? (
                  <Sk className="h-9 w-3/4 mb-1" />
                ) : (
                  <p className="text-2xl font-black text-[#12351F] leading-none">
                    ◎{fmtSol(stats?.totalClaimedSol)}
                  </p>
                )}
                <p className="text-xs text-[#6E8E7B] mt-1">SOL</p>
              </div>

              {/* Total Distributed */}
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-4 h-4 text-[#176B3B]" />
                  <p className="text-xs font-bold text-[#176B3B]">TOTAL DISTRIBUTED</p>
                </div>
                {loading ? (
                  <Sk className="h-9 w-3/4 mb-1" />
                ) : (
                  <p className="text-2xl font-black text-[#12351F] leading-none">
                    {fmtCoffee(stats?.totalDistributed)}
                  </p>
                )}
                <p className="text-xs text-[#6E8E7B] mt-1">$COFFEE</p>
              </div>

              {/* Total Rounds */}
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <Repeat className="w-4 h-4 text-[#6E8E7B]" />
                  <p className="text-xs font-bold text-[#6E8E7B]">TOTAL ROUNDS</p>
                </div>
                {loading ? (
                  <Sk className="h-9 w-1/2 mb-1" />
                ) : (
                  <p className="text-2xl font-black text-[#12351F] leading-none">
                    {fmtNum(stats?.totalRounds)}
                  </p>
                )}
                <p className="text-xs text-[#6E8E7B] mt-1">COMPLETED</p>
              </div>

              {/* Avg Per Round */}
              <div className="bg-[#F8FBF7] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <BarChart2 className="w-4 h-4 text-[#176B3B]" />
                  <p className="text-xs font-bold text-[#176B3B]">AVG PER ROUND</p>
                </div>
                {loading ? (
                  <Sk className="h-9 w-3/4 mb-1" />
                ) : (
                  <p className="text-2xl font-black text-[#12351F] leading-none">
                    {fmtCoffee(stats?.avgPerRound)}
                  </p>
                )}
                <p className="text-xs text-[#6E8E7B] mt-1">$COFFEE / ROUND</p>
              </div>
            </div>

            {/* Status panel + Last activity */}
            <div className="grid md:grid-cols-2 gap-4">

              {/* Distribution Status */}
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-6 shadow-sm">
                <p className="text-xs font-bold text-[#176B3B] mb-4 uppercase tracking-wide">DISTRIBUTION STATUS</p>
                <div className="flex items-center gap-3 mb-5">
                  <span className="w-3 h-3 bg-emerald-500 rounded-full animate-pulse flex-shrink-0" />
                  <span className="font-black text-lg text-[#12351F] leading-tight">
                    ACTIVE — AUTO-DISTRIBUTING
                  </span>
                </div>
                <div className="space-y-3 mb-4">
                  <div>
                    <p className="text-xs font-bold text-[#6E8E7B] mb-1">LAST DISTRIBUTION</p>
                    <p className="font-mono text-sm font-bold text-[#12351F]">
                      {loading ? "—" : fmtDate(stats?.lastDistributionAt)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#6E8E7B] mb-1">LAST CLAIM</p>
                    <p className="font-mono text-sm font-bold text-[#12351F]">
                      {loading ? "—" : fmtDate(stats?.lastClaimAt)}
                    </p>
                  </div>
                </div>
                <div className="bg-[#F8FBF7] border border-[#C9DBC7] rounded-lg p-2">
                  <p className="text-xs font-bold text-[#6E8E7B] mb-0.5">TOKEN MINT</p>
                  <p className="font-mono text-xs text-[#12351F] break-all">{CONTRACT || "CA WILL UPDATE SOON…"}</p>
                </div>
              </div>

              {/* Stats summary */}
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-6 shadow-sm">
                <p className="text-xs font-bold text-[#176B3B] mb-4 uppercase tracking-wide">HOLDER STATS</p>
                {loading ? (
                  <div className="space-y-3">
                    <Sk className="h-6 w-2/3" />
                    <Sk className="h-6 w-1/2" />
                    <Sk className="h-6 w-2/3" />
                    <Sk className="h-6 w-1/3" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-[#C9DBC7]/30 pb-3">
                      <span className="text-xs text-[#6E8E7B] font-bold">CURRENT HOLDERS</span>
                      <span className="font-black text-[#12351F] text-xl">
                        {fmtNum(stats?.currentHolders)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-[#C9DBC7]/30 pb-3">
                      <span className="text-xs text-[#6E8E7B] font-bold">QUALIFIED HOLDERS</span>
                      <span className="font-black text-[#6E8E7B] text-xl">
                        {fmtNum(stats?.qualifiedHolders)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-[#C9DBC7]/30 pb-3">
                      <span className="text-xs text-[#6E8E7B] font-bold">TOTAL CLAIMS</span>
                      <span className="font-black text-[#12351F] text-xl">
                        {fmtNum(stats?.totalClaims)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#6E8E7B] font-bold">TOTAL ROUNDS</span>
                      <span className="font-black text-[#12351F] text-xl">
                        {fmtNum(stats?.totalRounds)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Recent Distributions preview */}
            <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 overflow-hidden shadow-sm">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#C9DBC7]/30">
                <h3 className="font-black text-[#12351F] text-sm">RECENT DISTRIBUTIONS</h3>
                <button
                  onClick={() => setTab("history")}
                  className="text-xs font-bold text-[#6E8E7B] hover:text-[#12351F] transition-colors"
                >
                  VIEW ALL →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[500px]">
                  <thead>
                    <tr className="border-b border-[#C9DBC7]/30 bg-[#F8FBF7]">
                      {["ID", "DATE", "DISTRIBUTED", "HOLDERS", "STATUS"].map((h, i) => (
                        <th
                          key={h}
                          className={`text-xs font-bold text-[#6E8E7B] px-4 py-2.5 ${
                            i >= 2 ? "text-right" : "text-left"
                          } ${i === 4 ? "text-center" : ""}`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {loading || loadingDist
                      ? Array.from({ length: 5 }).map((_, i) => (
                          <tr key={i} className="border-b border-[#C9DBC7]/20">
                            <td className="px-4 py-3"><Sk className="h-4 w-10" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-32" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-20 ml-auto" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-12 ml-auto" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-14 mx-auto" /></td>
                          </tr>
                        ))
                      : distributions.slice(0, 5).map((d) => {
                          const badge = distStatusBadge(d.status)
                          return (
                            <tr
                              key={d.id}
                              className="border-b border-[#C9DBC7]/20 hover:bg-[#F8FBF7] transition-colors"
                            >
                              <td className="px-4 py-3 font-mono text-sm text-[#12351F] font-bold">
                                #{d.id}
                              </td>
                              <td className="px-4 py-3 text-xs text-[#6E8E7B]">
                                {fmtDate(d.createdAt)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-sm text-[#12351F]">
                                {fmtCoffee(d.totalAmountSol)} $COFFEE
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-sm text-[#6E8E7B]">
                                {d.holderCount}
                              </td>
                              <td className="px-4 py-3 text-center">
                                <span className={`text-xs font-black px-2 py-0.5 rounded ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 2 — HOLDERS
        ═══════════════════════════════════════════════════════════════════════ */}
        {tab === "holders" && (
          <div className="space-y-4">

            {/* Summary cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <p className="text-xs font-bold text-[#6E8E7B] mb-2">TOTAL HOLDERS</p>
                {loading ? (
                  <Sk className="h-9 w-1/2" />
                ) : (
                  <p className="text-3xl font-black text-[#12351F]">
                    {fmtNum(stats?.currentHolders ?? holdersData?.snapshot?.holderCount)}
                  </p>
                )}
              </div>
              <div className="bg-[#F8FBF7] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <p className="text-xs font-bold text-[#176B3B] mb-2">QUALIFIED</p>
                {loading ? (
                  <Sk className="h-9 w-1/2" />
                ) : (
                  <p className="text-3xl font-black text-[#12351F]">
                    {fmtNum(stats?.qualifiedHolders)}
                  </p>
                )}
              </div>
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <p className="text-xs font-bold text-[#6E8E7B] mb-2">TOTAL CLAIMS</p>
                {loading ? (
                  <Sk className="h-9 w-1/2" />
                ) : (
                  <p className="text-3xl font-black text-[#12351F]">
                    {fmtNum(stats?.totalClaims)}
                  </p>
                )}
              </div>
              <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-4 shadow-sm">
                <p className="text-xs font-bold text-[#176B3B] mb-2">TOTAL SUPPLY</p>
                {!holdersData ? (
                  <Sk className="h-9 w-1/2" />
                ) : (
                  <p className="text-3xl font-black text-[#12351F]">
                    {holdersData.snapshot
                      ? fmtNum(Number(holdersData.snapshot.totalSupply))
                      : "—"}
                  </p>
                )}
              </div>
            </div>

            {/* Holders table */}
            <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-[#C9DBC7]/30">
                <h3 className="font-black text-[#12351F] text-sm">HODLERS' LEDGER</h3>
                <p className="text-xs text-[#6E8E7B] mt-0.5">
                  Click a wallet address to copy · Snapshot updated periodically
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px]">
                  <thead>
                    <tr className="border-b border-[#C9DBC7]/30 bg-[#F8FBF7]">
                      <th className="text-left text-xs font-bold text-[#6E8E7B] px-4 py-3">RANK</th>
                      <th className="text-left text-xs font-bold text-[#6E8E7B] px-4 py-3">WALLET</th>
                      <th className="text-right text-xs font-bold text-[#6E8E7B] px-4 py-3">BALANCE</th>
                      <th className="text-right text-xs font-bold text-[#6E8E7B] px-4 py-3">SHARE %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!holdersData
                      ? Array.from({ length: 10 }).map((_, i) => (
                          <tr key={i} className="border-b border-[#C9DBC7]/20">
                            <td className="px-4 py-3"><Sk className="h-4 w-8" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-28" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-24 ml-auto" /></td>
                            <td className="px-4 py-3"><Sk className="h-4 w-14 ml-auto" /></td>
                          </tr>
                        ))
                      : holdersData.holders.length === 0
                      ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-[#6E8E7B] text-sm font-bold">
                            No holder snapshot available yet — check back soon.
                          </td>
                        </tr>
                      )
                      : holdersData.holders.map((h, i) => (
                          <tr
                            key={h.wallet}
                            className="border-b border-[#C9DBC7]/20 hover:bg-[#F8FBF7] transition-colors group"
                          >
                            <td className="px-4 py-3 font-mono text-sm text-[#6E8E7B] font-bold">
                              {i + 1}
                            </td>
                            <td className="px-4 py-3">
                              <button
                                onClick={() => copyWallet(h.wallet)}
                                className="flex items-center gap-2 font-mono text-sm text-[#12351F] hover:text-[#6E8E7B] transition-colors"
                              >
                                {truncate(h.wallet)}
                                {copiedWallet === h.wallet ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3 opacity-0 group-hover:opacity-50 transition-opacity" />
                                )}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-sm text-[#12351F]">
                              {fmtNum(h.balance)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <div className="hidden sm:block w-16 h-1.5 bg-[#C9DBC7]/40 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#6E8E7B] rounded-full"
                                    style={{ width: `${Math.min(100, Number(h.percentage))}%` }}
                                  />
                                </div>
                                <span className="font-mono text-sm text-[#6E8E7B] font-bold">
                                  {Number(h.percentage).toFixed(2)}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 3 — HISTORY
        ═══════════════════════════════════════════════════════════════════════ */}
        {tab === "history" && (
          <div className="space-y-4">
            <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-[#C9DBC7]/30 flex items-center justify-between">
                <div>
                  <h3 className="font-black text-[#12351F] text-sm">DISTRIBUTION HISTORY</h3>
                  <p className="text-xs text-[#6E8E7B] mt-0.5">
                    Click a row to expand per-holder payments
                  </p>
                </div>
                <span className="text-xs font-bold text-[#6E8E7B]">
                  {totalDist} distributions
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px]">
                  <thead>
                    <tr className="border-b border-[#C9DBC7]/30 bg-[#F8FBF7]">
                      <th className="w-10 px-3 py-3" />
                      <th className="text-left text-xs font-bold text-[#6E8E7B] px-4 py-3">ID</th>
                      <th className="text-left text-xs font-bold text-[#6E8E7B] px-4 py-3">DATE</th>
                      <th className="text-right text-xs font-bold text-[#6E8E7B] px-4 py-3">DISTRIBUTED</th>
                      <th className="text-right text-xs font-bold text-[#6E8E7B] px-4 py-3">HOLDERS</th>
                      <th className="text-center text-xs font-bold text-[#6E8E7B] px-4 py-3">STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingDist
                      ? Array.from({ length: ITEMS_PER_PAGE }).map((_, i) => (
                          <tr key={i} className="border-b border-[#C9DBC7]/20">
                            {Array.from({ length: 6 }).map((_, j) => (
                              <td key={j} className="px-4 py-3">
                                <Sk className="h-4 w-full" />
                              </td>
                            ))}
                          </tr>
                        ))
                      : distributions.map((dist) => {
                          const badge = distStatusBadge(dist.status)
                          return (
                            <>
                              {/* Main row */}
                              <tr
                                key={dist.id}
                                className="border-b border-[#C9DBC7]/20 hover:bg-[#F8FBF7] transition-colors cursor-pointer select-none"
                                onClick={() => handleExpand(dist.id)}
                              >
                                <td className="px-3 py-3 text-center">
                                  {expandedDist === dist.id ? (
                                    <ChevronUp className="w-4 h-4 text-[#6E8E7B] mx-auto" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-[#6E8E7B] mx-auto" />
                                  )}
                                </td>
                                <td className="px-4 py-3 font-mono text-sm text-[#12351F] font-bold">
                                  #{dist.id}
                                </td>
                                <td className="px-4 py-3 text-xs text-[#6E8E7B]">
                                  {fmtDate(dist.createdAt)}
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-sm text-[#12351F]">
                                  {fmtCoffee(dist.totalAmountSol)} $COFFEE
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-sm text-[#6E8E7B]">
                                  {dist.holderCount}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <span className={`text-xs font-black px-2 py-0.5 rounded ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                </td>
                              </tr>

                              {/* Expanded payments row */}
                              {expandedDist === dist.id && (
                                <tr key={`${dist.id}-detail`} className="border-b border-[#C9DBC7]/30">
                                  <td colSpan={6} className="bg-[#F8FBF7] px-4 py-4">
                                    {loadingDetail === dist.id ? (
                                      <div className="flex items-center gap-2 text-[#6E8E7B] text-sm py-2">
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Loading payments...
                                      </div>
                                    ) : distributionDetails[dist.id] === null ? (
                                      <p className="text-xs text-red-500">
                                        Failed to load distribution details.
                                      </p>
                                    ) : distributionDetails[dist.id] ? (
                                      <div>
                                        {/* Distribution meta */}
                                        <div className="flex flex-wrap items-center gap-4 mb-3 pb-3 border-b border-[#C9DBC7]/30">
                                          {dist.claimRoundId && (
                                            <span className="text-xs font-bold text-[#6E8E7B]">
                                              ROUND <span className="text-[#12351F]">#{dist.claimRoundId}</span>
                                            </span>
                                          )}
                                          {dist.completedAt && (
                                            <span className="text-xs font-bold text-[#6E8E7B]">
                                              COMPLETED <span className="text-[#12351F]">{fmtDate(dist.completedAt)}</span>
                                            </span>
                                          )}
                                        </div>

                                        {/* Payments table */}
                                        {distributionDetails[dist.id]!.payments.length === 0 ? (
                                          <p className="text-xs text-[#6E8E7B]">
                                            No payments recorded for this distribution.
                                          </p>
                                        ) : (
                                          <div className="overflow-x-auto">
                                            <table className="w-full min-w-[520px]">
                                              <thead>
                                                <tr className="border-b border-[#C9DBC7]/30">
                                                  <th className="text-left text-xs font-bold text-[#6E8E7B] pb-2 pr-4">
                                                    WALLET
                                                  </th>
                                                  <th className="text-right text-xs font-bold text-[#6E8E7B] pb-2 px-4">
                                                    AMOUNT ($COFFEE)
                                                  </th>
                                                  <th className="text-right text-xs font-bold text-[#6E8E7B] pb-2 px-4">
                                                    SHARE %
                                                  </th>
                                                  <th className="text-center text-xs font-bold text-[#6E8E7B] pb-2 px-4">
                                                    STATUS
                                                  </th>
                                                  <th className="text-right text-xs font-bold text-[#6E8E7B] pb-2 pl-4">
                                                    TX
                                                  </th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {distributionDetails[dist.id]!.payments.map((p, idx) => {
                                                  const pBadge = distStatusBadge(p.status)
                                                  return (
                                                    <tr
                                                      key={idx}
                                                      className="border-b border-[#C9DBC7]/20"
                                                    >
                                                      <td className="py-2 pr-4">
                                                        <button
                                                          onClick={(e) => {
                                                            e.stopPropagation()
                                                            copyWallet(p.wallet)
                                                          }}
                                                          className="flex items-center gap-1.5 font-mono text-xs text-[#12351F] hover:text-[#6E8E7B] transition-colors"
                                                        >
                                                          {truncate(p.wallet)}
                                                          {copiedWallet === p.wallet ? (
                                                            <Check className="w-3 h-3 text-emerald-500" />
                                                          ) : (
                                                            <Copy className="w-3 h-3 opacity-40" />
                                                          )}
                                                        </button>
                                                      </td>
                                                      <td className="py-2 px-4 text-right font-mono text-xs text-[#12351F]">
                                                        {fmtCoffee(p.amountSol)}
                                                      </td>
                                                      <td className="py-2 px-4 text-right font-mono text-xs text-[#6E8E7B]">
                                                        {Number(p.percentage).toFixed(4)}%
                                                      </td>
                                                      <td className="py-2 px-4 text-center">
                                                        <span className={`text-xs font-black px-1.5 py-0.5 rounded ${pBadge.cls}`}>
                                                          {pBadge.label}
                                                        </span>
                                                      </td>
                                                      <td className="py-2 pl-4 text-right">
                                                        {p.txSignature ? (
                                                          <a
                                                            href={`${SOLSCAN_TX}${p.txSignature}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="inline-flex items-center gap-1 text-xs font-mono text-[#6E8E7B] hover:text-[#12351F] transition-colors"
                                                          >
                                                            {truncate(p.txSignature)}
                                                            <ExternalLink className="w-3 h-3" />
                                                          </a>
                                                        ) : (
                                                          <span className="text-xs text-[#6E8E7B]">—</span>
                                                        )}
                                                      </td>
                                                    </tr>
                                                  )
                                                })}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                      </div>
                                    ) : null}
                                  </td>
                                </tr>
                              )}
                            </>
                          )
                        })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="px-4 py-3 border-t border-[#C9DBC7]/30 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold text-[#6E8E7B]">
                    PAGE {currentPage} of {totalPages} · {totalDist} total distributions
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="px-3 py-1.5 bg-[#F8FBF7] rounded-lg text-[#12351F] text-xs font-bold disabled:opacity-30 hover:bg-[#176B3B] hover:text-white transition-colors border border-[#C9DBC7]/50"
                    >
                      ← PREV
                    </button>
                    {pageNumbers.map((pg) => (
                      <button
                        key={pg}
                        onClick={() => setCurrentPage(pg)}
                        className={`w-8 h-8 rounded-lg text-xs font-black transition-colors border ${
                          pg === currentPage
                            ? "bg-[#176B3B] text-white border-[#176B3B]/50 shadow-sm"
                            : "bg-[#F8FBF7] text-[#12351F] border-[#C9DBC7]/50 hover:bg-[#176B3B] hover:text-white hover:border-[#176B3B]/50"
                        }`}
                      >
                        {pg}
                      </button>
                    ))}
                    <button
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="px-3 py-1.5 bg-[#F8FBF7] rounded-lg text-[#12351F] text-xs font-bold disabled:opacity-30 hover:bg-[#176B3B] hover:text-white transition-colors border border-[#C9DBC7]/50"
                    >
                      NEXT →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ── Footer ────────────────────────────────────────────────────────────── */}
      <footer className="bg-[#F8FBF7] border-t border-[#C9DBC7]/30 mt-6">
        <div className="max-w-7xl mx-auto px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Image
              src="/coffeebank-mascot.jpg"
              alt={`${config.tokenName} mascot`}
              width={24}
              height={24}
              className="rounded"
            />
            <p className="text-[#456B54] text-sm font-bold">{config.tokenName} © 2026 · BUILT ON SOLANA</p>
          </div>
          <div className="flex items-center gap-4">
            <a href="/dashboard" className="text-[#456B54] text-sm font-bold hover:text-[#12351F] transition-colors">
              DASHBOARD
            </a>
            {config.twitterUrl && (
              <a
                href={config.twitterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-[#456B54] text-sm font-bold hover:text-[#12351F] transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                FOLLOW
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  )
}
