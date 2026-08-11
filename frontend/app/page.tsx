"use client"

import { useState, useEffect } from "react"
import { Home, LayoutDashboard, Copy, Check, Plus } from "lucide-react"
import Image from "next/image"
import { config } from "@/lib/config"

export default function TokenPage() {
  const [countdown, setCountdown] = useState(300)
  const [copied, setCopied] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const [activeStep, setActiveStep] = useState(0)
  const [stepPinnedAt, setStepPinnedAt] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown(prev => {
        if (prev > 0) return prev - 1
        return 300
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Auto-advance THE DROP RUN steps, pausing briefly after a manual click
  useEffect(() => {
    const timer = setInterval(() => {
      if (Date.now() - stepPinnedAt > 12000) {
        setActiveStep(prev => (prev + 1) % 3)
      }
    }, 6000)
    return () => clearInterval(timer)
  }, [stepPinnedAt])

  const selectStep = (index: number) => {
    setActiveStep(index)
    setStepPinnedAt(Date.now())
  }

  const formatCountdown = (seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  }

  const handleCopy = () => {
    if (!config.tokenCA) return
    navigator.clipboard.writeText(config.tokenCA)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const faqItems = [
    {
      question: "DO I NEED TO STAKE OR CLAIM ANYTHING?",
      answer: `No. $COFFEE is deposited into your wallet automatically, every distribution cycle. Just hold ${config.tokenName} and let the Bank work — no staking, no claiming, no paperwork. Built on trust.`
    },
    {
      question: "WHAT IS THE REWARD TOKEN?",
      answer: "$COFFEE. Every cycle the Bank claims its creator rewards in SOL, keeps 20% for operations, and market-buys $COFFEE with the other 80% — then deposits it straight into your wallet. The most trusted teller on Solana."
    },
    {
      question: "HOW IS MY INTEREST CALCULATED?",
      answer: `Your share is proportional to your ${config.tokenName} balance at each snapshot relative to total eligible supply. The bigger your account, the bigger your interest payment. Jeets fund the vault — account holders collect it.`
    },
    {
      question: "IS THERE A MINIMUM TO OPEN AN ACCOUNT?",
      answer: `Yes. You need at least 200,000 ${config.tokenName} at snapshot time to qualify for the $COFFEE payouts. And there's a whale cap: wallets holding 3.8% of supply or more don't receive interest — the Bank serves its community, not mega-whales.`
    }
  ]

  const flowSteps = [
    {
      number: "01",
      title: "JEETS FUND THE VAULT",
      tagline: "Every trade is a deposit",
      image: "/drop-01.jpg",
      description: `Every buy and sell of ${config.tokenName} generates trading fees that accrue to the Bank automatically. Every panic sell is another deposit in the vault.`
    },
    {
      number: "02",
      title: "THE BANK BUYS $COFFEE",
      tagline: "80% buys the rewards, 20% runs the Bank",
      image: "/drop-02.jpg",
      description: "Every cycle the Bank claims its creator rewards, keeps 20% for operations and market-buys $COFFEE with the other 80%. The vault fills itself, cup by cup."
    },
    {
      number: "03",
      title: "INTEREST FOR HODLERS",
      tagline: "$COFFEE straight to your wallet",
      image: "/drop-03.jpg",
      description: "Every wallet holding 200k+ $COFFEEBANK is snapshotted and receives $COFFEE pro-rata, cycle after cycle. From jeets to account holders, straight to your balance. Just hold and collect."
    }
  ]

  const marqueeText = "★ AUTOMATIC $COFFEE AIRDROPS ● BUILT ON TRUST ● INTEREST EVERY CYCLE ● JUST HOLD AND COLLECT ● NO STAKING NO CLAIMING ● EST. 2024 ● "

  return (
    <div className="relative min-h-screen bg-[#F1F6F0]">

      {/* ── Hero backdrop ─────────────────────────────────────────────────────── */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[620px] md:h-[780px] bg-cover bg-top pointer-events-none"
        style={{ backgroundImage: "url('/background.jpg')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-[#F1F6F0]/60 via-[#F1F6F0]/45 to-[#F1F6F0]" />
      </div>

      {/* ── Header ────────────────────────────────────────────────────────────── */}
      <header className="border-b border-[#C9DBC7]/50 bg-[#FFFFFF]/70 backdrop-blur-md sticky top-0 z-50 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <nav className="flex items-center gap-1">
            <a
              href="/"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#176B3B] text-white font-bold text-sm rounded-lg hover:bg-[#115530] transition-colors"
            >
              <Home className="w-4 h-4" />
              HOME
            </a>
            <a
              href="/dashboard"
              className="flex items-center gap-1.5 px-3 py-1.5 text-[#456B54] font-bold text-sm hover:text-[#12351F] hover:bg-[#E7F0E5]/60 rounded-lg transition-colors"
            >
              <LayoutDashboard className="w-4 h-4" />
              DASHBOARD
            </a>
          </nav>
          <div className="flex items-center gap-2">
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

      <main className="relative z-10 max-w-7xl mx-auto px-4 py-6 space-y-6">

        {/* ── Hero Section ───────────────────────────────────────────────────── */}
        <div className="grid md:grid-cols-[300px_1fr] gap-4">

          {/* Left Card — Mascot */}
          <div className="bg-gradient-to-b from-[#E7F0E5]/90 to-[#FFFFFF]/95 backdrop-blur-sm rounded-xl border border-[#C9DBC7]/40 overflow-hidden flex flex-col min-h-[280px] shadow-md">
            <Image
              src="/coffeebank-mascot.jpg"
              alt={`${config.tokenName} mascot`}
              width={600}
              height={600}
              className="w-full h-auto"
              priority
            />
            <div className="p-5 flex flex-col flex-1 justify-between">
              <div className="flex flex-col items-center gap-1.5">
                <h1 className="text-4xl font-black leading-none text-[#12351F]">
                  COFFEEBANK
                </h1>
                <p className="text-sm font-black text-[#1E8E4D] tracking-widest">BUILT ON TRUST. EST. 2024</p>
              </div>
              <div className="space-y-3 mt-4">
                <div className="inline-flex items-center gap-2 bg-[#DFEDDD] text-[#12351F] text-xs font-bold px-3 py-1.5 rounded-full border border-[#C9DBC7]">
                  <span className="w-2 h-2 bg-[#1E8E4D] rounded-full animate-pulse" />
                  STATUS: DISTRIBUTING
                </div>
                <p className="text-sm text-[#456B54]">
                  {config.tokenDescription}
                </p>
                <p className="text-sm text-[#12351F] font-medium">
                  NEXT PAYOUT IN{" "}
                  <span className="bg-[#1E8E4D] text-[#F1F6F0] font-mono font-bold px-2 py-0.5 rounded text-xs">
                    {formatCountdown(countdown)}
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* Right Card — Hero BG */}
          <div
            className="relative rounded-xl flex items-end overflow-hidden bg-cover bg-center min-h-[280px] md:min-h-[420px] shadow-xl shadow-black/40"
            style={{ backgroundImage: "url('/coffeebank-hero-bg.jpg')" }}
          >
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
            <div className="relative z-10 w-full p-5 md:p-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
              <div>
                <h2 className="text-2xl md:text-3xl font-black text-white leading-tight tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                  JEETS FUND THE VAULT<br />
                  <span className="text-[#7DDFA5]">HODLERS EARN THE INTEREST</span> 🏦
                </h2>
                <p className="text-emerald-50/85 text-xs md:text-sm max-w-md mt-2 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
                  Automatic $COFFEE airdrops, paid on-chain to every account holder with 200k+ $COFFEEBANK. No staking. No claiming. The most trusted bank on Solana.
                </p>
              </div>
              <a
                href="/dashboard"
                className="self-start sm:self-end shrink-0 inline-block bg-[#1E8E4D] text-[#F1F6F0] font-bold text-sm px-5 py-2.5 rounded-lg hover:bg-[#24A45B] transition-colors whitespace-nowrap shadow-lg"
              >
                LIVE DASHBOARD →
              </a>
            </div>
          </div>
        </div>

        {/* ── SOL Section ────────────────────────────────────────────────────── */}
        <div className="grid md:grid-cols-[1fr_1.5fr] gap-4">

          {/* Reward Token Card */}
          <div className="min-w-0 bg-[#F8FBF7] rounded-xl border border-[#C9DBC7]/30 p-6 shadow-sm">
            <p className="text-xs font-bold text-[#176B3B] mb-2 uppercase tracking-wide">REWARD TOKEN</p>
            <h3 className="text-4xl md:text-5xl font-black text-[#12351F] mb-2">
              $COFFEE<span className="text-[#1E8E4D]"></span>
            </h3>
            <p className="text-sm font-black text-[#1E8E4D] tracking-widest mb-4">THE MOST TRUSTED CUP</p>
            <p className="text-sm text-[#456B54]">
              80% of the Bank&apos;s creator rewards market-buy $COFFEE every cycle, deposited straight to every wallet holding 200k+ $COFFEEBANK. 20% keeps the Bank running.
            </p>
          </div>

          {/* Why COFFEEBANK Card */}
          <div className="min-w-0 bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-6 shadow-sm">
            <h3 className="text-2xl font-black mb-4 text-[#12351F]">WHY $COFFEEBANK?</h3>
            <p className="text-sm text-[#456B54] mb-4">
              {"The market is full of jeets dumping their bags. COFFEEBANK flips the script: every trade pays creator rewards, the Bank keeps 20% for operations and buys $COFFEE with the other 80% — deposited straight into every account holding 200k+ $COFFEEBANK. No staking, no claiming, no complicated DeFi. Just open an account and watch the $COFFEE compound while the Bank does the work. Built on trust."}
            </p>
            <button
              onClick={handleCopy}
              className="w-full flex items-center justify-between bg-[#F8FBF7] border border-[#C9DBC7] rounded-lg p-3 font-mono text-xs hover:bg-[#E7F0E5] transition-colors text-[#12351F]"
            >
              <span className="truncate">{config.tokenCA || "CA WILL UPDATE SOON…"}</span>
              {copied
                ? <Check className="w-4 h-4 text-[#1E8E4D] flex-shrink-0 ml-2" />
                : <Copy className="w-4 h-4 flex-shrink-0 ml-2 text-[#6E8E7B]" />
              }
            </button>
            <p className="text-xs text-[#6E8E7B] mt-1.5 font-semibold">CONTRACT ADDRESS</p>
          </div>
        </div>

        {/* ── The Drop Run Section — interactive stepper ────────────────────────── */}
        <div className="bg-[#F8FBF7] rounded-xl border border-[#C9DBC7]/30 p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-6 pb-4 border-b border-[#C9DBC7]/30">
            <span className="w-1 h-7 bg-[#1E8E4D] rounded-full" />
            <h3 className="text-3xl font-black text-[#12351F]">THE TRUST CYCLE</h3>
            <div className="ml-auto flex items-center gap-1.5">
              {flowSteps.map((step, i) => (
                <button
                  key={step.number}
                  onClick={() => selectStep(i)}
                  aria-label={`Step ${step.number}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === activeStep ? "w-7 bg-[#1E8E4D]" : "w-2.5 bg-[#C9DBC7] hover:bg-[#1E8E4D]/50"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="grid lg:grid-cols-[1.25fr_1fr] gap-5 items-stretch">

            {/* Step image — 16:9 (w-full keeps aspect-ratio from forcing width past the grid track) */}
            <div className="relative min-w-0 w-full rounded-xl overflow-hidden border border-[#C9DBC7]/40 aspect-video shadow-lg shadow-black/30">
              {flowSteps.map((step, i) => (
                <Image
                  key={step.number}
                  src={step.image}
                  alt={step.title}
                  fill
                  className={`object-cover transition-opacity duration-700 ${
                    i === activeStep ? "opacity-100" : "opacity-0"
                  }`}
                />
              ))}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
              <div className="absolute bottom-0 inset-x-0 p-4 md:p-5">
                <span className="inline-block bg-[#1E8E4D] text-[#F1F6F0] font-mono font-bold text-xs px-2 py-0.5 rounded mb-2">
                  STEP {flowSteps[activeStep].number}
                </span>
                <p className="text-xl md:text-2xl font-black text-white leading-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                  {flowSteps[activeStep].title}
                </p>
                <p className="text-xs md:text-sm text-emerald-50/85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
                  {flowSteps[activeStep].tagline}
                </p>
              </div>
            </div>

            {/* Step selector */}
            <div className="flex flex-col gap-3">
              {flowSteps.map((step, i) => (
                <button
                  key={step.number}
                  onClick={() => selectStep(i)}
                  className={`flex-1 text-left rounded-xl border p-4 transition-all duration-300 group ${
                    i === activeStep
                      ? "border-[#1E8E4D]/60 bg-[#DFEDDD] shadow-lg shadow-black/20"
                      : "border-[#C9DBC7]/40 bg-[#FCFEFB] hover:border-[#1E8E4D]/30 hover:bg-[#F8FBF7]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center font-mono font-bold text-sm transition-colors ${
                        i === activeStep
                          ? "bg-[#1E8E4D] text-[#F1F6F0]"
                          : "bg-[#F8FBF7] text-[#6E8E7B] border border-[#C9DBC7]/60 group-hover:text-[#1E8E4D]"
                      }`}
                    >
                      {step.number}
                    </span>
                    <div className="min-w-0">
                      <h4 className={`text-base font-black mb-1 transition-colors ${
                        i === activeStep ? "text-[#1E8E4D]" : "text-[#12351F]"
                      }`}>
                        {step.title}
                      </h4>
                      <p className="text-sm text-[#456B54]">{step.description}</p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── FAQ Section ────────────────────────────────────────────────────── */}
        <div className="bg-[#FFFFFF] rounded-xl border border-[#C9DBC7]/30 p-6 shadow-sm">
          <h3 className="text-2xl font-black mb-4 text-[#12351F]">FAQ READOUT</h3>
          <div className="space-y-1">
            {faqItems.map((item, index) => (
              <div key={index} className="border-b border-[#C9DBC7]/30 last:border-b-0">
                <button
                  onClick={() => setOpenFaq(openFaq === index ? null : index)}
                  className="w-full flex items-center justify-between py-3.5 text-left font-bold text-sm text-[#12351F] hover:text-[#1E8E4D] transition-colors"
                >
                  {item.question}
                  <Plus className={`w-5 h-5 flex-shrink-0 ml-2 transition-transform text-[#6E8E7B] ${openFaq === index ? "rotate-45" : ""}`} />
                </button>
                {openFaq === index && (
                  <p className="pb-4 text-sm text-[#456B54] leading-relaxed">{item.answer}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* ── Marquee ────────────────────────────────────────────────────────── */}
        <div className="bg-gradient-to-r from-[#176B3B] to-[#0F4526] rounded-xl overflow-hidden shadow-sm">
          <div className="py-3 flex">
            <div className="animate-marquee flex whitespace-nowrap">
              <span className="font-bold text-sm mx-4 text-white">{marqueeText}</span>
              <span className="font-bold text-sm mx-4 text-white">{marqueeText}</span>
            </div>
          </div>
        </div>

        {/* ── Drop Banner ───────────────────────────────────────────────── */}
        <div className="bg-[#F8FBF7] rounded-xl border border-[#C9DBC7]/30 overflow-hidden p-8 text-center shadow-sm">
          <p className="text-3xl md:text-4xl font-black text-[#12351F] mb-3">
            🏦 COFFEEBANK, BUILT ON TRUST 🏦
          </p>
          <p className="text-lg font-bold text-[#456B54] mb-2">
            Jeets fund the vault. Hodlers earn the interest. The Bank never closes.
          </p>
          <p className="text-sm font-black text-[#1E8E4D] tracking-widest">
            HOLD $COFFEEBANK → COLLECT $COFFEE INTEREST
          </p>
          <Image
            src="/footer.jpg"
            alt={`${config.tokenName} — built on trust`}
            width={1280}
            height={720}
            className="w-full h-auto rounded-xl border border-[#C9DBC7]/40 mt-6 shadow-lg shadow-black/30"
          />
        </div>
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
            <p className="text-[#456B54] text-sm font-bold">
              {config.tokenName} © 2026 · BUILT ON SOLANA
            </p>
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
