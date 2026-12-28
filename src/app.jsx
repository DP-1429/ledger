/* The Ledger — personal finance app (web, Android and desktop share this code).
   Everything is stored on this device. Vault notes and documents are encrypted
   with a passcode (PBKDF2 + AES-GCM) that is never stored. */
import React, { useState, useEffect, useMemo, useRef, useCallback, createContext, useContext } from "react";
import { createRoot } from "react-dom/client";

const APP_VERSION = "3.2.0";
const REPO = "DP-1429/ledger";
const native = () => window.LedgerNative || null;
const PLATFORM = window.LedgerNative ? "android" : /Electron\//.test(navigator.userAgent) ? "desktop" : "web";

/* ───────────── helpers ───────────── */
const pad = (n) => String(n).padStart(2, "0");
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const parseISO = (s) => { if (!s) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const daysBetween = (a, b) => Math.round((b - a) / 86400000);
const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const shiftMonth = (mk, delta) => { const [y, m] = mk.split("-").map(Number); return monthKey(new Date(y, m - 1 + delta, 1)); };
const monthLabel = (mk, opts = { month: "long", year: "numeric" }) => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("en-IN", opts); };
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const occ = (y, m, day) => { const base = new Date(y, m, 1); return new Date(base.getFullYear(), base.getMonth(), Math.min(day, daysInMonth(base.getFullYear(), base.getMonth()))); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const inrFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const money = (n) => { const v = num(n); return (v < 0 ? "−" : "") + "₹" + inrFmt.format(Math.abs(Math.round(v))); };
const navFmt = (n) => "₹" + num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const compact = (n) => {
  const v = Math.abs(num(n)); const s = num(n) < 0 ? "−" : "";
  const trim = (x) => x.replace(/\.?0+$/, "");
  if (v >= 1e7) return s + "₹" + trim((v / 1e7).toFixed(2)) + " Cr";
  if (v >= 1e5) return s + "₹" + trim((v / 1e5).toFixed(2)) + " L";
  if (v >= 1e4) return s + "₹" + trim((v / 1e3).toFixed(1)) + "k";
  return money(n);
};
const fmtDate = (iso, opts = { day: "numeric", month: "short" }) => { const d = parseISO(iso); return d && !isNaN(d) ? d.toLocaleDateString("en-IN", opts) : iso || ""; };
const fmtD = (d, opts = { day: "numeric", month: "short" }) => d.toLocaleDateString("en-IN", opts);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const ordinal = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const fmtBytes = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
const cmpVer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

const KEYS = { data: "ledger:data:v3", oldData: "ledger:data:v2", theme: "ledger:theme", last: "ledger:last", hide: "ledger:hide", vault: "ledger:vault:v1", lock: "ledger:applock", upd: "ledger:update", rem: "ledger:reminders", remAsked: "ledger:remAsked" };
const lsGet = (k) => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) {} };
const openExternal = (url) => { const n = native(); if (n && n.openUrl) n.openUrl(url); else window.open(url, "_blank", "noopener"); };

/* ───────────── categories ───────────── */
const CATS = [
  { id: "food", name: "Food & dining", icon: "food", tone: "amber", kind: "expense" },
  { id: "groceries", name: "Groceries", icon: "cart", tone: "green", kind: "expense" },
  { id: "transport", name: "Transport", icon: "car", tone: "sky", kind: "expense" },
  { id: "fuel", name: "Fuel", icon: "fuel", tone: "slate", kind: "expense" },
  { id: "shopping", name: "Shopping", icon: "bag", tone: "violet", kind: "expense" },
  { id: "bills", name: "Bills & utilities", icon: "bolt", tone: "amber", kind: "expense" },
  { id: "rent", name: "Rent", icon: "home", tone: "blue", kind: "expense" },
  { id: "emi", name: "EMI & loans", icon: "calendar", tone: "rose", kind: "expense" },
  { id: "health", name: "Health", icon: "heart", tone: "rose", kind: "expense" },
  { id: "entertainment", name: "Entertainment", icon: "film", tone: "violet", kind: "expense" },
  { id: "subscriptions", name: "Subscriptions", icon: "repeat", tone: "sky", kind: "expense" },
  { id: "education", name: "Education", icon: "book", tone: "teal", kind: "expense" },
  { id: "travel", name: "Travel", icon: "plane", tone: "sky", kind: "expense" },
  { id: "personal", name: "Personal care", icon: "sparkle", tone: "teal", kind: "expense" },
  { id: "family", name: "Family", icon: "users", tone: "green", kind: "expense" },
  { id: "gifts", name: "Gifts & donations", icon: "gift", tone: "rose", kind: "expense" },
  { id: "work", name: "Work (reimbursable)", icon: "briefcase", tone: "slate", kind: "expense" },
  { id: "other", name: "Other", icon: "dots", tone: "slate", kind: "expense" },
  { id: "invest", name: "Investments", icon: "pie", tone: "teal", kind: "expense", nonSpend: true },
  { id: "cardbill", name: "Card bill", icon: "card", tone: "slate", kind: "expense", nonSpend: true, hidden: true },
  { id: "adjust", name: "Balance correction", icon: "sliders", tone: "slate", kind: "expense", nonSpend: true, hidden: true },
  { id: "salary", name: "Salary", icon: "cash", tone: "green", kind: "income" },
  { id: "freelance", name: "Side income", icon: "briefcase", tone: "teal", kind: "income" },
  { id: "interest", name: "Interest", icon: "percent", tone: "teal", kind: "income" },
  { id: "refund", name: "Refund & cashback", icon: "undo", tone: "sky", kind: "income" },
  { id: "reimburse", name: "Reimbursement", icon: "briefcase", tone: "violet", kind: "income" },
  { id: "gift_in", name: "Gift received", icon: "gift", tone: "rose", kind: "income" },
  { id: "other_in", name: "Other", icon: "dots", tone: "slate", kind: "income" },
  { id: "adjust_in", name: "Balance correction", icon: "sliders", tone: "slate", kind: "income", nonIncome: true, hidden: true },
];
const TRANSFER_CAT = { id: "transfer", name: "Transfer", icon: "flow", tone: "blue", kind: "transfer" };
const allCats = (data) => [...CATS, ...(data.customCats || []).map((c) => ({ icon: "tag", tone: "slate", kind: "expense", ...c }))];
const catOf = (data, id, kind) => {
  if (kind === "transfer") return TRANSFER_CAT;
  return allCats(data).find((c) => c.id === id) || (kind === "income" ? CATS.find((c) => c.id === "other_in") : CATS.find((c) => c.id === "other"));
};
const isSpend = (data, t) => t.kind === "expense" && !catOf(data, t.category, t.kind).nonSpend;

function guessCategory(note, kind, cardNames) {
  const n = (note || "").toLowerCase();
  const has = (...w) => w.some((x) => n.includes(x));
  if (kind === "income") {
    if (has("salary", "payroll")) return "salary";
    if (has("interest", "dividend")) return "interest";
    if (has("refund", "cashback")) return "refund";
    if (has("reimburs")) return "reimburse";
    return "other_in";
  }
  if (has("sip:", "sip ")) return "invest";
  if (has("emi")) return "emi";
  if (has("card bill") || (has("bill") && cardNames.some((c) => c && n.includes(c.toLowerCase())))) return "cardbill";
  if (has("electric", "gas bill", "water bill", "recharge", "wifi", "broadband", "internet", "dth")) return "bills";
  if (has("rent")) return "rent";
  if (has("grocer", "bigbasket", "blinkit", "zepto", "dmart", "instamart")) return "groceries";
  if (has("tea", "coffee", "swiggy", "zomato", "food", "lunch", "dinner", "breakfast", "snack", "restaurant", "hotel")) return "food";
  if (has("rapido", "uber", "ola", "auto", "bus", "metro", "cab", "train ticket")) return "transport";
  if (has("petrol", "diesel", "fuel")) return "fuel";
  if (has("netflix", "spotify", "prime", "youtube", "hotstar", "subscription")) return "subscriptions";
  if (has("steam", "game", "movie", "pvr")) return "entertainment";
  if (has("medic", "pharma", "hospital", "doctor", "clinic")) return "health";
  if (has("amazon", "flipkart", "courier", "stationar")) return "shopping";
  return "other";
}

/* ───────────── credit card bill cycles ─────────────
   statementDay: day the bill is generated. dueDay: day it must be paid.
   billed: what's left to pay on the latest bill. unbilled: spent since that bill.
   cycle: date (ISO) of the latest bill. On each new bill date, unbilled rolls into billed. */
function lastStatementDate(sd, today = startOfToday()) {
  let d = occ(today.getFullYear(), today.getMonth(), sd);
  if (d > today) d = occ(today.getFullYear(), today.getMonth() - 1, sd);
  return d;
}
const nextStatementDate = (stmt, sd) => occ(stmt.getFullYear(), stmt.getMonth() + 1, sd);
function dueDateFor(stmt, dd) {
  let d = occ(stmt.getFullYear(), stmt.getMonth(), dd);
  if (d <= stmt) d = occ(stmt.getFullYear(), stmt.getMonth() + 1, dd);
  return d;
}
const cardOwed = (c) => num(c.billed) + num(c.unbilled);
function rollCards(d, today = startOfToday()) {
  let changed = false;
  d.cards.forEach((c) => {
    const sd = num(c.statementDay);
    if (!sd) return;
    const ls = isoOf(lastStatementDate(sd, today));
    if (!c.cycle) { c.cycle = ls; changed = true; return; }
    if (ls > c.cycle) {
      c.billed = Math.round((num(c.billed) + num(c.unbilled)) * 100) / 100;
      c.unbilled = 0;
      c.cycle = ls;
      changed = true;
    }
  });
  return changed;
}
function cardStatus(c, today = startOfToday()) {
  const sd = num(c.statementDay), dd = num(c.dueDay);
  if (!sd || !dd) return { needsSetup: true, label: "Add bill dates", tone: "warn" };
  const stmt = parseISO(c.cycle) || lastStatementDate(sd, today);
  const due = dueDateFor(stmt, dd);
  const next = nextStatementDate(stmt, sd);
  const billed = num(c.billed);
  if (billed > 0.5) {
    const diff = daysBetween(today, due);
    let label, tone;
    if (diff < 0) { label = `Overdue by ${plural(-diff, "day")}`; tone = "neg"; }
    else if (diff === 0) { label = "Due today"; tone = "neg"; }
    else if (diff <= 3) { label = `Due in ${plural(diff, "day")}`; tone = "neg"; }
    else if (diff <= 7) { label = `Due in ${diff} days`; tone = "warn"; }
    else { label = `Due in ${diff} days`; tone = "muted"; }
    return { label, tone, due, stmt, next, diff, open: true };
  }
  if (c.paidCycle && c.paidCycle === c.cycle) return { label: "Bill paid", tone: "pos", due, stmt, next, paid: true };
  return { label: "No bill due", tone: "muted", due, stmt, next };
}

/* ───────────── cash in hand & balance checks ─────────────
   An account with kind "cash" is the wallet. A balance check that doesn't match
   leaves a flag: diff = app balance minus the real balance. Entries made to explain
   it carry fixes: flag.id, and the flag clears itself once they add up. */
const isCash = (a) => !!a && a.kind === "cash";
const cashAcc = (data) => data.accounts.find(isCash);
const accIcon = (a) => (isCash(a) ? "cash" : "bank");
const round2 = (x) => Math.round(x * 100) / 100;
function effectOn(t, accId) {
  const a = num(t.amount);
  if (t.kind === "income") return t.sourceType !== "card" && t.sourceId === accId ? a : 0;
  if (t.kind === "expense") return t.sourceType !== "card" && t.sourceId === accId ? -a : 0;
  if (t.kind === "transfer") return (t.sourceId === accId ? -a : 0) + (t.toType !== "card" && t.toId === accId ? a : 0);
  return 0;
}
function flagLeft(data, acc) {
  const f = acc && acc.flag; if (!f) return 0;
  return round2(num(f.diff) + data.transactions.reduce((s, t) => s + (t.fixes === f.id ? effectOn(t, acc.id) : 0), 0));
}
function settleFlags(d) {
  const cleared = [];
  d.accounts.forEach((a) => { if (a.flag && Math.abs(flagLeft(d, a)) < 0.5) { a.lastMatch = todayISO(); delete a.flag; cleared.push(a.name); } });
  return cleared;
}
function diffText(diff, acc) {
  const amt = money(Math.abs(diff));
  if (isCash(acc)) return diff > 0 ? `You have ${amt} less cash than the app shows` : `You have ${amt} more cash than the app shows`;
  return diff > 0 ? `The app shows ${amt} more than ${acc.name}` : `${acc.name} has ${amt} more than the app shows`;
}
const lastEntryAt = (data) => data.transactions.reduce((m, t) => { const d = parseISO(t.date); return Math.max(m, num(t.at) || (d ? d.getTime() + 12 * 3600000 : 0)); }, 0);

/* ───────────── reminders ─────────────
   The app plans the next three weeks of notifications and hands them to the
   Android or desktop shell, which schedules them. Re-planned on every change. */
const REM_BASE = 5000;
const DEFAULT_REM = { on: false, times: ["13:00", "18:00", "22:00"], skipRecent: true, weekly: false };
const remBridge = () => { const n = native(); if (n && n.setReminders) return n; const d = window.LedgerDesktop; return d && d.setReminders ? d : null; };
const fmtTime = (hm) => { const [h, m] = hm.split(":").map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }); };
function planReminders(rem, lastAt, now = Date.now()) {
  const out = [];
  if (!rem || (!rem.on && !rem.weekly)) return out;
  const times = [...new Set((rem.times || []).filter((x) => /^\d{1,2}:\d{2}$/.test(x)))].sort();
  for (let d = 0; d < 21; d++) {
    const day = new Date(now); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() + d);
    if (rem.on) times.forEach((tm, i) => {
      const [h, m] = tm.split(":").map(Number);
      const at = new Date(day); at.setHours(h, m, 0, 0); const ts = at.getTime();
      if (ts <= now + 30000) return;
      if (rem.skipRecent && lastAt && ts > lastAt && ts - lastAt < 2 * 3600000) return;
      const since = lastAt ? Math.floor((ts - lastAt) / 86400000) : 0;
      const body = since >= 2 ? `Your last entry was ${since} days ago. Add what you've spent since, while you still remember.`
        : h < 15 ? "Spent anything this morning? Log it in a few seconds."
        : h < 20 ? "Time to log today's spends." : "Before you sleep: add today's spends and income.";
      out.push({ id: REM_BASE + d * 10 + i, at: ts, title: since >= 2 ? "Catch up on your spends" : "Update The Ledger", body, open: "add:out", kind: "log" });
    });
    if (rem.weekly && day.getDay() === 0) {
      const at = new Date(day); at.setHours(20, 0, 0, 0);
      if (at.getTime() > now + 30000) out.push({ id: REM_BASE + 600 + d, at: at.getTime(), title: "Weekly balance check", body: "Compare your bank apps and cash with The Ledger, and flag anything that's off.", open: "open:accounts", kind: "check" });
    }
  }
  return out;
}

/* ───────────── data model ───────────── */
const DEFAULT_DATA = {
  v: 3, accounts: [], cards: [], emis: [], lending: [],
  investments: { mutualFunds: [], epf: [], fds: [], others: [] },
  income: "", bufferMonths: 3, purchaseLog: [], transactions: [], budgets: {}, customCats: [],
  navUpdatedAt: 0, lastBackupAt: 0, updatedAt: 0,
};
/* Accepts the current format, the Claude-artifact format ({payload}), or an old backup with navs. */
function normalize(raw, navsDoc) {
  if (raw && typeof raw.payload === "string") { try { raw = JSON.parse(raw.payload); } catch (e) { raw = null; } }
  const d = clone(DEFAULT_DATA);
  if (!raw || typeof raw !== "object") return d;
  const out = { ...d, ...raw };
  out.investments = { ...d.investments, ...(raw.investments || {}) };
  ["accounts", "cards", "emis", "lending", "purchaseLog", "transactions", "customCats"].forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
  ["mutualFunds", "epf", "fds", "others"].forEach((k) => { if (!Array.isArray(out.investments[k])) out.investments[k] = []; });
  if (!out.budgets || typeof out.budgets !== "object") out.budgets = {};
  if (!num(out.bufferMonths)) out.bufferMonths = 3;
  out.cards.forEach((c) => {
    if (c.billed === undefined && c.unbilled === undefined) {
      c.billed = num(c.spent); c.unbilled = 0; c.statementDay = c.statementDay || ""; c.cycle = null;
      delete c.spent;
    }
  });
  const navFunds = (navsDoc && navsDoc.funds) || raw.navCache || {};
  out.investments.mutualFunds.forEach((m) => {
    const n = navFunds[m.id];
    if (n && !m.scheme) { m.scheme = { code: String(n.schemeCode), name: n.schemeName }; m.nav = { value: num(n.nav), date: n.navDate }; }
  });
  delete out.navCache;
  out.accounts.forEach((a) => { if (!a.kind) a.kind = "bank"; });
  const cardNames = out.cards.map((c) => c.name);
  out.transactions.forEach((t) => {
    if (!t.kind) t.kind = "expense";
    if (t.kind !== "transfer" && !t.category) t.category = guessCategory(t.note, t.kind, cardNames);
  });
  out.v = 3;
  return out;
}

function mfStats(m) {
  const invested = num(m.investedSoFar), units = num(m.units), nav = m.nav ? num(m.nav.value) : 0;
  if (m.scheme && nav > 0 && units > 0) return { live: true, value: units * nav, invested, units, nav, navDate: m.nav.date };
  return { live: false, value: num(m.currentValue) || invested, invested, units, nav };
}
function fdMaturity(f) {
  const p = num(f.principal), r = num(f.rate), m = num(f.tenureMonths);
  if (!p || !r || !m) return null;
  return p * Math.pow(1 + r / 100, m / 12);
}

function monthStats(data, mk) {
  const txs = data.transactions.filter((t) => (t.date || "").slice(0, 7) === mk);
  let spent = 0, income = 0; const byCat = {}; const byDay = {};
  txs.forEach((t) => {
    if (t.kind === "income" && !catOf(data, t.category, t.kind).nonIncome) income += num(t.amount);
    if (isSpend(data, t)) {
      spent += num(t.amount);
      byCat[t.category] = (byCat[t.category] || 0) + num(t.amount);
      byDay[t.date] = (byDay[t.date] || 0) + num(t.amount);
    }
  });
  return { spent, income, byCat, byDay, count: txs.length };
}
function avgMonthlySpend(data) {
  const cur = monthKey(); let total = 0, n = 0;
  for (let i = 1; i <= 3; i++) {
    const mk = shiftMonth(cur, -i);
    const txs = data.transactions.filter((t) => (t.date || "").slice(0, 7) === mk);
    if (!txs.length) continue;
    total += txs.filter((t) => isSpend(data, t) && t.category !== "emi").reduce((s, t) => s + num(t.amount), 0);
    n++;
  }
  return { avg: n ? total / n : 0, months: n };
}

function computeTotals(data) {
  const pending = (l) => (l.status || "pending") === "pending";
  const totalBank = data.accounts.reduce((s, a) => s + num(a.balance), 0); // banks + cash in hand
  const totalCash = data.accounts.filter(isCash).reduce((s, a) => s + num(a.balance), 0);
  const totalInBanks = totalBank - totalCash;
  const totalCardLimit = data.cards.reduce((s, c) => s + num(c.limit), 0);
  const totalCardOwed = data.cards.reduce((s, c) => s + cardOwed(c), 0);
  const totalBilled = data.cards.reduce((s, c) => s + Math.max(0, num(c.billed)), 0);
  const utilization = totalCardLimit > 0 ? (totalCardOwed / totalCardLimit) * 100 : 0;
  const activeEmis = data.emis.filter((e) => num(e.remainingMonths) > 0);
  const totalEMIMonthly = activeEmis.reduce((s, e) => s + num(e.monthlyAmount), 0);
  const totalEMIOutstanding = data.emis.reduce((s, e) => s + num(e.monthlyAmount) * num(e.remainingMonths), 0);
  const totalLent = data.lending.filter((l) => (l.type === "lent" || l.type === "reimbursement") && pending(l)).reduce((s, l) => s + num(l.amount), 0);
  const totalBorrowed = data.lending.filter((l) => l.type === "borrowed" && pending(l)).reduce((s, l) => s + num(l.amount), 0);
  const totalReimb = data.lending.filter((l) => l.type === "reimbursement" && pending(l)).reduce((s, l) => s + num(l.amount), 0);
  const inv = data.investments;
  const totalMonthlySip = inv.mutualFunds.reduce((s, m) => s + num(m.monthlySip), 0);
  const totalMFInvested = inv.mutualFunds.reduce((s, m) => s + num(m.investedSoFar), 0);
  const totalMFValue = inv.mutualFunds.reduce((s, m) => s + mfStats(m).value, 0);
  const totalEpf = inv.epf.reduce((s, e) => s + num(e.balance), 0);
  const totalEpfMonthly = inv.epf.reduce((s, e) => s + num(e.monthlyContribution), 0);
  const totalFD = inv.fds.reduce((s, f) => s + num(f.principal), 0);
  const totalOther = inv.others.reduce((s, o) => s + num(o.amount), 0);
  const totalInvestments = totalMFValue + totalEpf + totalFD + totalOther;
  const income = num(data.income);
  const spend = avgMonthlySpend(data);
  const livingCost = spend.months ? spend.avg : totalCardOwed * 0.05;
  const monthlyOutgo = totalEMIMonthly + totalMonthlySip + livingCost;
  const netWorth = totalBank + totalLent - totalBorrowed - totalCardOwed + totalInvestments;
  const monthlySurplus = income - monthlyOutgo;
  const runwayMonths = monthlyOutgo > 0 ? totalBank / monthlyOutgo : null;
  const bufferMonths = num(data.bufferMonths) || 3;
  let score = 0, parts = 0;
  const emiRatio = income > 0 ? (totalEMIMonthly / income) * 100 : null;
  if (totalCardLimit > 0) { score += Math.max(0, 100 - utilization) * 0.3; parts += 0.3; }
  if (emiRatio !== null) { score += Math.max(0, 100 - emiRatio * 2) * 0.3; parts += 0.3; }
  if (monthlyOutgo > 0) { score += Math.min(100, (runwayMonths / bufferMonths) * 100) * 0.4; parts += 0.4; }
  const healthScore = parts > 0 ? score / parts : totalBank > 0 ? 75 : 40;
  return {
    totalBank, totalCash, totalInBanks, totalCardLimit, totalCardOwed, totalBilled, utilization,
    totalEMIMonthly, totalEMIOutstanding, totalLent, totalBorrowed, totalReimb,
    totalMonthlySip, totalMFInvested, totalMFValue, totalEpf, totalEpfMonthly, totalFD, totalOther, totalInvestments,
    income, livingCost, spendMonths: spend.months, monthlyOutgo, netWorth, monthlySurplus, runwayMonths, bufferMonths, emiRatio, healthScore,
  };
}

/* Apply (sign 1) or reverse (sign -1) a transaction's effect on balances. */
function applyTxn(d, t, sign) {
  const amt = num(t.amount);
  const acc = (id) => d.accounts.find((a) => a.id === id);
  const card = (id) => d.cards.find((c) => c.id === id);
  const round = (x) => Math.round(x * 100) / 100;
  if (t.kind === "income") { const a = acc(t.sourceId); if (a) a.balance = round(num(a.balance) + amt * sign); return; }
  if (t.kind === "expense") {
    if (t.sourceType === "card") {
      const c = card(t.sourceId); if (!c) return;
      if (sign > 0) {
        const intoBilled = c.cycle && t.date && t.date < c.cycle;
        if (intoBilled) c.billed = round(num(c.billed) + amt); else c.unbilled = round(num(c.unbilled) + amt);
        t.applied = { bucket: intoBilled ? "billed" : "unbilled", cycle: c.cycle || null };
      } else {
        let left = amt;
        const first = t.applied && t.applied.bucket === "unbilled" && t.applied.cycle === c.cycle ? "unbilled" : (t.applied ? "billed" : "unbilled");
        const second = first === "billed" ? "unbilled" : "billed";
        const take1 = Math.min(left, Math.max(0, num(c[first]))); c[first] = round(num(c[first]) - take1); left -= take1;
        if (left > 0) c[second] = round(num(c[second]) - left);
      }
    } else { const a = acc(t.sourceId); if (a) a.balance = round(num(a.balance) - amt * sign); }
    return;
  }
  if (t.kind === "transfer") {
    const from = acc(t.sourceId); if (from) from.balance = round(num(from.balance) - amt * sign);
    if (t.toType === "card") {
      const c = card(t.toId); if (!c) return;
      if (sign > 0) {
        const fromBilled = Math.min(amt, Math.max(0, num(c.billed)));
        c.billed = round(num(c.billed) - fromBilled);
        c.unbilled = round(num(c.unbilled) - (amt - fromBilled));
        t.applied = { billed: fromBilled, unbilled: round(amt - fromBilled), cycle: c.cycle || null, hadBill: fromBilled > 0 };
        if (num(c.billed) <= 0.5 && (fromBilled > 0 || c.paidCycle === c.cycle)) c.paidCycle = c.cycle;
      } else {
        const ap = t.applied || { billed: amt, unbilled: 0, cycle: c.cycle };
        if (ap.cycle === c.cycle) { c.billed = round(num(c.billed) + ap.billed); c.unbilled = round(num(c.unbilled) + ap.unbilled); }
        else c.billed = round(num(c.billed) + amt);
        if (num(c.billed) > 0.5 && c.paidCycle === c.cycle) c.paidCycle = null;
      }
    } else { const to = acc(t.toId); if (to) to.balance = round(num(to.balance) + amt * sign); }
  }
}

/* ───────────── mutual fund NAVs (mfapi.in, free AMFI data) ───────────── */
const dmyToIso = (s) => { const [d, m, y] = (s || "").split("-"); return y ? `${y}-${m}-${d}` : ""; };
async function fetchLatestNav(code) {
  const r = await fetch(`https://api.mfapi.in/mf/${encodeURIComponent(code)}/latest`, { cache: "no-store" });
  if (!r.ok) throw new Error("nav " + r.status);
  const j = await r.json();
  const row = j && j.data && j.data[0];
  if (!row || !num(row.nav)) throw new Error("no nav");
  return { value: num(row.nav), date: dmyToIso(row.date), name: j.meta && j.meta.scheme_name };
}
async function searchFunds(q) {
  const r = await fetch(`https://api.mfapi.in/mf/search?q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error("search " + r.status);
  const j = await r.json();
  return Array.isArray(j) ? j.slice(0, 30) : [];
}
/* New app versions are published as GitHub releases (Android and desktop only) */
async function checkForUpdate() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (!r.ok) throw new Error("update " + r.status);
  const j = await r.json();
  const v = String(j.tag_name || "").replace(/^v/, "");
  return { version: v, url: j.html_url || `https://github.com/${REPO}/releases/latest`, newer: v && cmpVer(v, APP_VERSION) > 0, checkedAt: Date.now() };
}

/* ───────────── vault crypto + document store ───────────── */
const b64 = (buf) => { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; };
const VAULT_ITER = 310000;
const cryptoOK = () => !!(window.crypto && window.crypto.subtle);
async function deriveKey(pass, salt, iter = VAULT_ITER) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encBytes(key, bytes) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes); return { iv, ct: new Uint8Array(ct) }; }
async function decBytes(key, iv, ct) { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct)); }
async function sealVault(key, salt, contents) {
  const { iv, ct } = await encBytes(key, new TextEncoder().encode(JSON.stringify(contents)));
  return { v: 1, iter: VAULT_ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}
async function openVault(blob, pass) {
  const salt = unb64(blob.salt);
  const key = await deriveKey(pass, salt, blob.iter || VAULT_ITER);
  const plain = await decBytes(key, unb64(blob.iv), unb64(blob.ct)); // throws on a wrong passcode
  const c = JSON.parse(new TextDecoder().decode(plain));
  return { key, salt, contents: { notes: c.notes || [], docs: c.docs || [] } };
}
const DB_NAME = "ledger-vault", STORE = "docs";
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode); const st = tx.objectStore(STORE); let out;
    const r = fn(st); if (r) r.onsuccess = () => { out = r.result; };
    tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
}
const docPut = (id, val) => idbOp("readwrite", (st) => st.put(val, id));
const docGet = (id) => idbOp("readonly", (st) => st.get(id));
const docDel = (id) => idbOp("readwrite", (st) => st.delete(id));
const docClear = () => idbOp("readwrite", (st) => st.clear());
async function idbAll() {
  const db = await idb();
  return new Promise((res, rej) => {
    const out = {}; const tx = db.transaction(STORE, "readonly"); const st = tx.objectStore(STORE);
    const req = st.openCursor();
    req.onsuccess = () => { const c = req.result; if (c) { const v = c.value; out[c.key] = v.b64 ? v : { iv: b64(v.iv), ct: b64(v.ct), b64: true }; c.continue(); } };
    tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error);
  });
}

/* ───────────── file helpers ───────────── */
const isMobile = () => { try { return window.matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } };
async function saveFile(name, blob, preferShare) {
  const n = native();
  if (n && n.saveAndShare) {
    try { await n.saveAndShare(name, blob); return "shared"; }
    catch (e) { return /cancel/i.test(String(e && (e.message || e))) ? "cancelled" : "failed"; }
  }
  try {
    const file = new File([blob], name, { type: blob.type });
    if (preferShare && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return "shared"; }
  } catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
const readFileText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsText(file); });
const readFileBytes = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = () => rej(r.error); r.readAsArrayBuffer(file); });

/* ───────────── icons ───────────── */
const ICONS = {
  home: ["M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  bank: ["M3 21h18", "M5 18v-7", "M10 18v-7", "M14 18v-7", "M19 18v-7", "M2 9l10-6 10 6z"],
  card: ["M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M2 10h20", "M6 15h4"],
  calendar: ["M7 3v4", "M17 3v4", "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M3 10h18", "M8 14h.01", "M12 14h.01", "M16 14h.01", "M8 17.5h.01", "M12 17.5h.01"],
  users: ["M3 20a6 6 0 0 1 12 0", "M16 4.5a3.5 3.5 0 0 1 0 7", "M18 14.5a6 6 0 0 1 3 5.5", [9, 8, 3.5]],
  pie: ["M21 12A9 9 0 1 1 12 3v9z", "M15 3.5A9 9 0 0 1 20.5 9H15z"],
  flow: ["M7 4 3 8l4 4", "M3 8h14", "M17 12l4 4-4 4", "M21 16H7"],
  bag: ["M5 8h14l-1 13H6z", "M9 8V6a3 3 0 0 1 6 0v2"],
  plus: ["M12 5v14", "M5 12h14"],
  x: ["M6 6l12 12", "M18 6 6 18"],
  pencil: ["M4 20h4L19 9l-4-4L4 16z", "M13 7l4 4"],
  trash: ["M4 7h16", "M10 11v6", "M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
  sun: ["M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4", [12, 12, 4]],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"],
  sliders: ["M4 6h9", "M17 6h3", "M4 12h3", "M11 12h9", "M4 18h11", "M19 18h1", [15, 6, 2], [9, 12, 2], [17, 18, 2]],
  check: ["M5 12l5 5 9-10"],
  in: ["M17 7 7 17", "M16 17H7V8"],
  out: ["M7 17 17 7", "M8 7h9v9"],
  wallet: ["M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6", "M16 14h.01"],
  alert: ["M12 3 2 20h20z", "M12 10v4", "M12 17h.01"],
  shield: ["M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", "M9 12l2 2 4-4"],
  chevron: ["M9 6l6 6-6 6"],
  left: ["M15 6l-6 6 6 6"],
  grid: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  briefcase: ["M4 8h16v11H4z", "M9 8V5h6v3", "M4 13h16"],
  lock: ["M6 11h12v9H6z", "M8 11V8a4 4 0 0 1 8 0v3"],
  unlock: ["M6 11h12v9H6z", "M8 11V8a4 4 0 0 1 7.5-2"],
  gem: ["M7 4h10l4 5-9 11L3 9z", "M3 9h18", "M10 4 8 9l4 11 4-11-2-5"],
  info: [[12, 12, 9], "M12 11v5", "M12 8h.01"],
  clock: [[12, 12, 9], "M12 7v5l3 2"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z", [12, 12, 3]],
  eyeOff: ["M3 3l18 18", "M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9", "M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6", "M9.9 9.9a3 3 0 0 0 4.2 4.2"],
  device: ["M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M11 18h2"],
  receipt: ["M6 3h12v18l-3-2-3 2-3-2-3 2z", "M9 8h6", "M9 12h6", "M9 16h3"],
  trend: ["M3 17l6-6 4 4 8-8", "M15 7h6v6"],
  refresh: ["M4 12a8 8 0 1 0 2.4-5.7", "M4 4v4h4"],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  pulse: ["M3 12h4l3-7 4 14 3-7h4"],
  food: ["M4 8h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z", "M17 9h1.5a2.5 2.5 0 0 1 0 5H17", "M8 3v2", "M12 3v2"],
  cart: ["M3 4h2l2.4 11h10.2L20 8H6.2", [9, 19.5, 1.5], [17, 19.5, 1.5]],
  car: ["M5 17v2", "M19 17v2", "M3 17h18v-5l-2.2-5H5.2L3 12z", "M3 12h18", "M7 14.5h.01", "M17 14.5h.01"],
  fuel: ["M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16", "M3 21h12", "M7 8h4", "M14 11h2a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0V8l-3-3"],
  bolt: ["M13 2 4 14h7l-1 8 9-12h-7z"],
  film: ["M4 4h16v16H4z", "M8 4v16", "M16 4v16", "M4 9h4", "M4 15h4", "M16 9h4", "M16 15h4"],
  book: ["M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z", "M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"],
  plane: ["M22 2 11 13", "M22 2 15 22l-4-9-9-4z"],
  heart: ["M12 20s-7-4.4-9.3-8.8A4.8 4.8 0 0 1 12 6.3a4.8 4.8 0 0 1 9.3 4.9C19 15.6 12 20 12 20z"],
  gift: ["M3 8h18v4H3z", "M5 12v9h14v-9", "M12 8v13", "M12 8H8.5a2.5 2.5 0 1 1 0-5C11 3 12 8 12 8z", "M12 8h3.5a2.5 2.5 0 1 0 0-5C13 3 12 8 12 8z"],
  repeat: ["M17 2l3 3-3 3", "M4 11V9a4 4 0 0 1 4-4h12", "M7 22l-3-3 3-3", "M20 13v2a4 4 0 0 1-4 4H4"],
  dots: [[6, 12, 1.4], [12, 12, 1.4], [18, 12, 1.4]],
  sparkle: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"],
  cash: ["M3 6h18v12H3z", [12, 12, 2.5], "M6 9h.01", "M18 15h.01"],
  percent: ["M19 5 5 19", [7, 7, 2], [17, 17, 2]],
  undo: ["M9 14 4 9l5-5", "M4 9h11a5 5 0 0 1 0 10h-3"],
  tag: ["M3 12V3h9l9 9-9 9z", [7.5, 7.5, 1.3]],
  key: [[7.5, 15.5, 4.5], "M10.7 12.3 21 2", "M17 6l3 3", "M15 8l2 2"],
  search: [[11, 11, 7], "M21 21l-4.3-4.3"],
  download: ["M12 3v12", "M7 10l5 5 5-5", "M5 21h14"],
  upload: ["M12 21V9", "M7 14l5-5 5 5", "M5 3h14"],
  target: [[12, 12, 9], [12, 12, 5], [12, 12, 1]],
  file: ["M6 2h8l5 5v15H6z", "M14 2v5h5"],
  image: ["M3 5h18v14H3z", [8.5, 10, 1.5], "M21 16l-5-5L5 19"],
  note: ["M5 3h14v18H5z", "M9 8h6", "M9 12h6", "M9 16h4"],
  wifiOff: ["M2 2l20 20", "M8.5 16.5a5 5 0 0 1 7 0", "M5 12.9a10 10 0 0 1 5.2-2.8", "M19 12.9a10 10 0 0 0-2.2-1.6", "M12 20h.01"],
  external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v6H4V6h6"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8", "M10.3 21a1.9 1.9 0 0 0 3.4 0"],
  flag: ["M5 21V4", "M5 4h11l-2 4 2 4H5"],
  scale: ["M12 3v18", "M7 21h10", "M5 7h14", "M5 7l-3 6a3 3 0 0 0 6 0z", "M19 7l-3 6a3 3 0 0 0 6 0z"],
};
function Icon({ name, size = 18, stroke = 1.8, className }) {
  const parts = ICONS[name] || [];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {parts.map((p, i) => (typeof p === "string" ? <path key={i} d={p} /> : <circle key={i} cx={p[0]} cy={p[1]} r={p[2]} />))}
    </svg>
  );
}

/* ───────────── primitives ───────────── */
function Btn({ variant = "default", size, icon, children, className = "", ...rest }) {
  return (
    <button type="button" className={`btn btn-${variant}${size ? " btn-" + size : ""} ${className}`} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 15 : 17} />}
      {children}
    </button>
  );
}
function IconBtn({ icon, label, onClick, className = "" }) {
  return <button type="button" className={`icon-btn ${className}`} onClick={onClick} aria-label={label} title={label}><Icon name={icon} size={18} /></button>;
}
function Chip({ tone, icon, size = 40 }) {
  return <span className={`chip tone-${tone}`} style={{ width: size, height: size }}><Icon name={icon} size={Math.round(size * 0.47)} /></span>;
}
function Badge({ tone = "muted", children }) { return <span className={`badge badge-${tone}`}>{children}</span>; }
function Panel({ title, action, children, className = "", flush }) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && <div className="panel-head">{title && <h3>{title}</h3>}{action}</div>}
      <div className={flush ? "panel-body flush" : "panel-body"}>{children}</div>
    </section>
  );
}
function Stat({ label, value, sub, tone, icon, chipTone }) {
  return (
    <div className="stat">
      <div className="stat-top">{icon && <Chip tone={chipTone || "blue"} icon={icon} size={30} />}<span className="stat-label">{label}</span></div>
      <div className={`stat-value num ${tone ? "t-" + tone : ""}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}
function Empty({ icon, title, text, action }) {
  return (
    <div className="empty">
      <Chip tone="slate" icon={icon} size={48} />
      <div className="empty-title">{title}</div>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}
function Bar({ value, tone = "blue" }) {
  const v = Math.max(0, Math.min(100, value));
  return <div className="bar" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}><span className={`bar-fill fill-${tone}`} style={{ width: v + "%" }} /></div>;
}
function ConfirmBtn({ onConfirm, label = "Delete", confirmLabel = "Confirm delete", icon = "trash" }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3500); return () => clearTimeout(t); }, [armed]);
  if (armed) return <Btn size="sm" variant="danger" onClick={onConfirm}>{confirmLabel}</Btn>;
  return <IconBtn icon={icon} label={label} onClick={() => setArmed(true)} className="subtle" />;
}
function Row({ icon, tone, title, sub, value, valueTone, valueSub, badges, actions, children, muted, onClick }) {
  const clickable = !!onClick;
  return (
    <div className={`row${muted ? " row-muted" : ""}${clickable ? " row-click" : ""}`}
      {...(clickable ? { role: "button", tabIndex: 0, onClick, onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } } : {})}>
      <Chip tone={tone} icon={icon} />
      <div className="row-main">
        <div className="row-line">
          <div className="row-text">
            <div className="row-title">{title}{badges}</div>
            {sub && <div className="row-sub">{sub}</div>}
          </div>
          {value !== undefined && (
            <div className="row-val">
              <div className={`num ${valueTone ? "t-" + valueTone : ""}`}>{value}</div>
              {valueSub && <div className="row-sub">{valueSub}</div>}
            </div>
          )}
        </div>
        {children}
        {actions && <div className="row-actions" onClick={(e) => e.stopPropagation()}>{actions}</div>}
      </div>
    </div>
  );
}
function Seg({ options, value, onChange, label, className = "" }) {
  return (
    <div className={`seg ${className}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value}
          className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
function MoneyInput({ value, onChange, autoFocus, id, placeholder = "0", big }) {
  return (
    <div className={`money-input${big ? " big" : ""}`}>
      <span aria-hidden="true">₹</span>
      <input id={id} inputMode="decimal" value={value} autoFocus={autoFocus} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { let v = e.target.value.replace(/[^\d.]/g, ""); const p = v.split("."); if (p.length > 2) v = p[0] + "." + p.slice(1).join(""); onChange(v); }} />
    </div>
  );
}
function MonthSwitch({ value, onChange }) {
  const cur = monthKey();
  return (
    <div className="month-switch">
      <IconBtn icon="left" label="Previous month" onClick={() => onChange(shiftMonth(value, -1))} />
      <span className="month-label">{monthLabel(value)}</span>
      <IconBtn icon="chevron" label="Next month" onClick={() => value < cur && onChange(shiftMonth(value, 1))} className={value >= cur ? "is-disabled" : ""} />
    </div>
  );
}
function Field({ label, htmlFor, hint, optional, children }) {
  return (
    <div className="field">
      {label && (htmlFor ? <label className="field-label" htmlFor={htmlFor}>{label}{optional && <span className="opt"> (optional)</span>}</label> : <span className="field-label">{label}</span>)}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}
function ErrorNote({ text }) { return text ? <div className="form-err" role="alert"><Icon name="alert" size={15} />{text}</div> : null; }

/* ───────────── sheets ───────────── */
function Sheet({ title, onClose, children, footer, className = "" }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head"><h2>{title}</h2><IconBtn icon="x" label="Close" onClick={onClose} /></div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}
const enterSubmits = (fn) => (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); fn(); } };

function FormSheet({ title, fields, initial, onSave, onClose, saveLabel = "Save", note }) {
  const [f, setF] = useState(() => {
    const o = {};
    fields.forEach((x) => { const v = initial ? initial[x.key] : undefined; o[x.key] = v !== undefined && v !== null ? String(v) : x.default !== undefined ? x.default : ""; });
    return o;
  });
  const [err, setErr] = useState("");
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setErr(""); };
  const submit = () => {
    for (const x of fields) {
      const v = String(f[x.key] ?? "").trim();
      if (x.required && !v) { setErr(`Enter ${x.label.toLowerCase()}.`); return; }
      if ((x.type === "money" || x.type === "number") && v && isNaN(Number(v))) { setErr(`${x.label} needs to be a number.`); return; }
      if (x.validate) { const m = x.validate(v, f); if (m) { setErr(m); return; } }
    }
    const out = {};
    fields.forEach((x) => { const v = String(f[x.key] ?? "").trim(); out[x.key] = x.type === "money" || x.type === "number" ? (v === "" ? "" : Number(v)) : v; });
    onSave(out); onClose();
  };
  return (
    <Sheet title={title} onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={submit}>{saveLabel}</Btn></>}>
      <div className="form-grid" onKeyDown={enterSubmits(submit)}>
        {note}
        {fields.map((x, i) => {
          const id = "f-" + x.key;
          let control;
          if (x.type === "money") control = <MoneyInput id={id} value={f[x.key]} onChange={(v) => set(x.key, v)} autoFocus={i === 0 && !initial} />;
          else if (x.type === "seg") control = <Seg label={x.label} options={x.options} value={f[x.key]} onChange={(v) => set(x.key, v)} />;
          else control = <input id={id} className="input" inputMode={x.type === "number" ? "decimal" : undefined} value={f[x.key]} placeholder={x.placeholder || ""} autoFocus={i === 0 && !initial} onChange={(e) => set(x.key, e.target.value)} />;
          return <Field key={x.key} label={x.label} htmlFor={x.type === "seg" ? undefined : id} hint={x.hint} optional={!x.required && x.type !== "seg"}>{control}</Field>;
        })}
        <ErrorNote text={err} />
      </div>
    </Sheet>
  );
}
function AccountSelect({ accounts, value, onChange, id }) {
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({money(a.balance)})</option>)}
    </select>
  );
}
function NeedAccount({ title, onClose }) {
  const { go } = useApp();
  return (
    <Sheet title={title} onClose={onClose} footer={<Btn variant="primary" onClick={() => { onClose(); go("accounts"); }}>Go to bank accounts</Btn>}>
      <p className="muted-p">This moves money in or out of a bank account, and you haven't added one yet. Add an account first, then come back.</p>
    </Sheet>
  );
}
function ActionSheet({ title, desc, amount, direction = "out", confirmLabel, onConfirm, onClose }) {
  const { data } = useApp();
  const [acc, setAcc] = useState(data.accounts[0]?.id || "");
  if (!data.accounts.length) return <NeedAccount title={title} onClose={onClose} />;
  const account = data.accounts.find((a) => a.id === acc);
  const after = account ? num(account.balance) + (direction === "in" ? num(amount) : -num(amount)) : 0;
  return (
    <Sheet title={title} onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => { onConfirm(acc); onClose(); }}>{confirmLabel}</Btn></>}>
      <div className="form-grid">
        {desc && <p className="muted-p">{desc}</p>}
        <Field label="Amount"><div className="fixed-amt num">{money(amount)}</div></Field>
        <Field label={direction === "in" ? "Receive into" : "Pay from"} htmlFor="as-acc" hint={account ? <>Balance after: <b className={`num ${after < 0 ? "t-neg" : ""}`}>{money(after)}</b></> : null}>
          <AccountSelect id="as-acc" accounts={data.accounts} value={acc} onChange={setAcc} />
        </Field>
      </div>
    </Sheet>
  );
}

/* ───────────── quick add / edit transaction ───────────── */
function TxnSheet({ initial, initialKind = "expense", preset = {}, onClose }) {
  const { data, actions } = useApp();
  const editing = !!initial;
  const last = lsGet(KEYS.last) || {};
  const validSrc = (s, kind) => {
    if (!s) return false; const [t, id] = s.split(":");
    if (t === "card") return kind === "expense" && data.cards.some((c) => c.id === id);
    return data.accounts.some((a) => a.id === id);
  };
  const defaultSrc = (kind) => validSrc(last[kind], kind) ? last[kind] : data.accounts[0] ? "account:" + data.accounts[0].id : kind === "expense" && data.cards[0] ? "card:" + data.cards[0].id : "";
  const k0 = initial ? initial.kind : preset.kind || initialKind;
  const [kind, setKind] = useState(k0);
  const [amt, setAmt] = useState(initial ? String(initial.amount) : preset.amount ? String(round2(preset.amount)) : "");
  const [cat, setCat] = useState(initial ? initial.category || "" : preset.cat || "");
  const [src, setSrc] = useState(initial ? `${initial.sourceType || "account"}:${initial.sourceId}` : preset.src && validSrc(preset.src, k0) ? preset.src : defaultSrc(k0));
  const [to, setTo] = useState(initial && initial.kind === "transfer" ? `${initial.toType}:${initial.toId}` : preset.to || "");
  const [note, setNote] = useState(initial ? initial.note || "" : preset.note || "");
  const [date, setDate] = useState(initial ? initial.date : todayISO());
  const [err, setErr] = useState("");
  const [moreCats, setMoreCats] = useState(false);
  const amtRef = useRef(null);

  const switchKind = (k) => {
    setKind(k); setErr("");
    if (!validSrc(src, k)) setSrc(defaultSrc(k));
    setCat((c) => (c && allCats(data).find((x) => x.id === c && x.kind === k) ? c : ""));
  };
  const cats = allCats(data).filter((c) => c.kind === kind && !c.hidden);
  const PRIMARY = kind === "expense" ? 11 : 99;
  const shownCats = moreCats || cats.findIndex((c) => c.id === cat) >= PRIMARY ? cats : cats.slice(0, PRIMARY);
  const sources = [
    ...data.accounts.map((a) => ({ key: "account:" + a.id, name: a.name, icon: accIcon(a) })),
    ...(kind === "expense" ? data.cards.map((c) => ({ key: "card:" + c.id, name: c.name, icon: "card" })) : []),
  ];
  const targets = [
    ...data.accounts.filter((a) => "account:" + a.id !== src).map((a) => ({ key: "account:" + a.id, name: a.name, icon: accIcon(a) })),
    ...data.cards.map((c) => ({ key: "card:" + c.id, name: c.name, icon: "card" })),
  ];
  const y = new Date(); y.setDate(y.getDate() - 1); const yISO = isoOf(y);

  const submit = () => {
    const v = num(amt);
    if (v <= 0) { setErr("Enter an amount above zero."); amtRef.current?.querySelector("input")?.focus(); return; }
    if (!src) { setErr(kind === "income" ? "Choose the account the money went into." : "Choose how you paid."); return; }
    if (kind !== "transfer" && !cat) { setErr(kind === "income" ? "Pick where the money came from." : "Pick what you spent on."); return; }
    if (kind === "transfer" && !to) { setErr("Choose where the money went."); return; }
    const [sourceType, sourceId] = src.split(":");
    const s = sourceType === "card" ? data.cards.find((c) => c.id === sourceId) : data.accounts.find((a) => a.id === sourceId);
    const t = { id: initial ? initial.id : uid(), kind, amount: Math.round(v * 100) / 100, sourceType, sourceId, sourceName: s ? s.name : "", note: note.trim(), date: date || todayISO(), at: initial ? initial.at || Date.now() : Date.now() };
    const fixes = initial ? initial.fixes : preset.fixes; if (fixes) t.fixes = fixes;
    if (kind === "transfer") {
      const [toType, toId] = to.split(":");
      const tt = toType === "card" ? data.cards.find((c) => c.id === toId) : data.accounts.find((a) => a.id === toId);
      Object.assign(t, { toType, toId, toName: tt ? tt.name : "" });
    } else t.category = cat;
    lsSet(KEYS.last, { ...last, [kind]: src });
    actions.saveTxn(t, initial);
    onClose();
  };

  const noSources = !sources.length;
  const title = editing ? "Edit transaction" : preset.title || (kind === "income" ? "Money in" : kind === "transfer" ? "Transfer" : "Money out");
  return (
    <Sheet title={title} onClose={onClose} className="txn-sheet"
      footer={noSources ? null : <>
        {editing && <Btn variant="ghost-danger" icon="trash" className="foot-left" onClick={() => { actions.deleteTxn(initial.id); onClose(); }}>Delete</Btn>}
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn variant="primary" icon="check" onClick={submit}>{editing ? "Save changes" : "Save"}</Btn>
      </>}>
      <div className="form-grid" onKeyDown={enterSubmits(submit)}>
        {preset.hint && <div className="cycle-preview"><Icon name="info" size={16} /><span>{preset.hint}</span></div>}
        <Seg label="Type" className="seg-full" value={kind} onChange={switchKind}
          options={[{ value: "expense", label: "Money out" }, { value: "income", label: "Money in" }, { value: "transfer", label: "Transfer" }]} />
        {noSources ? (
          <Empty icon="bank" title="Add an account first" text="Add a bank account (or a credit card) so this entry has somewhere to land." />
        ) : (
          <>
            <div ref={amtRef}><MoneyInput id="t-amt" big value={amt} onChange={(v) => { setAmt(v); setErr(""); }} autoFocus={!editing} /></div>
            {kind !== "transfer" && (
              <Field label={kind === "income" ? "Where it came from" : "What it was for"}>
                <div className="cat-grid" role="radiogroup" aria-label="Category">
                  {shownCats.map((c) => (
                    <button key={c.id} type="button" role="radio" aria-checked={cat === c.id} className={`cat-btn${cat === c.id ? " on" : ""}`} onClick={() => { setCat(c.id); setErr(""); }}>
                      <Chip tone={c.tone} icon={c.icon} size={36} /><span>{c.name}</span>
                    </button>
                  ))}
                  {!moreCats && cats.length > shownCats.length && (
                    <button type="button" className="cat-btn" onClick={() => setMoreCats(true)}><Chip tone="slate" icon="grid" size={36} /><span>More</span></button>
                  )}
                </div>
              </Field>
            )}
            <Field label={kind === "income" ? "Into" : kind === "transfer" ? "From" : "Paid with"}>
              <div className="pick-row" role="radiogroup" aria-label="Account">
                {sources.map((s) => (
                  <button key={s.key} type="button" role="radio" aria-checked={src === s.key} className={`pick${src === s.key ? " on" : ""}`} onClick={() => { setSrc(s.key); if (to === s.key) setTo(""); }}>
                    <Icon name={s.icon} size={16} /><span className="pick-name">{s.name}</span>
                  </button>
                ))}
              </div>
            </Field>
            {kind === "transfer" && (
              <Field label="To" hint="Paying a credit card bill? Pick the card here.">
                <div className="pick-row" role="radiogroup" aria-label="Destination">
                  {targets.map((s) => (
                    <button key={s.key} type="button" role="radio" aria-checked={to === s.key} className={`pick${to === s.key ? " on" : ""}`} onClick={() => setTo(s.key)}>
                      <Icon name={s.icon} size={16} /><span className="pick-name">{s.name}</span>
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <Field label="Note" htmlFor="t-note" optional>
              <input id="t-note" className="input" value={note} placeholder={kind === "income" ? "e.g. October salary" : kind === "transfer" ? "e.g. Moved to savings" : "e.g. Lunch with team"} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Field label="Date">
              <div className="date-row">
                <Seg label="Date" value={date === todayISO() ? "today" : date === yISO ? "yday" : "other"} onChange={(v) => { if (v === "today") setDate(todayISO()); if (v === "yday") setDate(yISO); }}
                  options={[{ value: "today", label: "Today" }, { value: "yday", label: "Yesterday" }]} />
                <input type="date" className="input date-input" aria-label="Pick a date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
              </div>
            </Field>
            <ErrorNote text={err} />
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ───────────── field schemas ───────────── */
const dayCheck = (label) => (v) => v !== "" && (!Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 31) ? `${label} needs to be a day from 1 to 31.` : "";
const SCHEMA = {
  account: [
    { key: "name", label: "Account name", required: true, placeholder: "e.g. HDFC Savings" },
    { key: "balance", label: "Current balance", type: "money", required: true },
  ],
  emi: [
    { key: "name", label: "What it's for", required: true, placeholder: "e.g. Bike loan" },
    { key: "monthlyAmount", label: "Monthly instalment", type: "money", required: true },
    { key: "remainingMonths", label: "Months remaining", type: "number", required: true, validate: (v) => !Number.isInteger(Number(v)) || Number(v) < 0 ? "Months remaining needs to be a whole number." : "" },
    { key: "dueDay", label: "Due day each month", type: "number", placeholder: "1–31", hint: "Shows it in Upcoming payments until you mark it paid.", validate: dayCheck("Due day") },
  ],
  lending: [
    { key: "type", label: "Type", type: "seg", default: "lent", options: [{ value: "lent", label: "I lent" }, { value: "borrowed", label: "I borrowed" }, { value: "reimbursement", label: "Reimbursement" }] },
    { key: "person", label: "Person or company", required: true, placeholder: "e.g. Rohan" },
    { key: "amount", label: "Amount", type: "money", required: true },
    { key: "note", label: "Note", placeholder: "e.g. Goa trip share" },
  ],
  epf: [
    { key: "name", label: "Account name", required: true, default: "EPF" },
    { key: "monthlyContribution", label: "Monthly contribution", type: "money", required: true, hint: "Yours plus your employer's, as shown on your payslip." },
    { key: "balance", label: "Current balance", type: "money", required: true },
    { key: "rate", label: "Interest rate (% a year)", type: "number", placeholder: "e.g. 8.25" },
  ],
  fd: [
    { key: "name", label: "Deposit name", required: true, placeholder: "e.g. SBI FD" },
    { key: "principal", label: "Principal", type: "money", required: true },
    { key: "rate", label: "Interest rate (% a year)", type: "number", required: true },
    { key: "tenureMonths", label: "Tenure (months)", type: "number", hint: "Add this to see an estimated maturity value." },
  ],
  other: [
    { key: "name", label: "Name", required: true, placeholder: "e.g. Gold, PPF, stocks" },
    { key: "amount", label: "Current value", type: "money", required: true },
    { key: "note", label: "Note" },
  ],
};

/* ───────────── card sheets ───────────── */
function CardSheet({ card, onClose }) {
  const { actions } = useApp();
  const [f, setF] = useState(() => ({
    name: card ? card.name : "", limit: card ? String(card.limit ?? "") : "",
    statementDay: card && card.statementDay ? String(card.statementDay) : "", dueDay: card && card.dueDay ? String(card.dueDay) : "",
    billed: card ? String(num(card.billed) || "") : "", unbilled: card ? String(num(card.unbilled) || "") : "",
  }));
  const [err, setErr] = useState("");
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setErr(""); };
  const sd = Number(f.statementDay), dd = Number(f.dueDay);
  const validDay = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
  let preview = null;
  if (validDay(sd) && validDay(dd)) {
    const stmt = lastStatementDate(sd); const due = dueDateFor(stmt, dd); const next = nextStatementDate(stmt, sd);
    preview = <div className="cycle-preview"><Icon name="calendar" size={16} /><span>Last bill: <b>{fmtD(stmt)}</b>, due <b>{fmtD(due)}</b>. Next bill on <b>{fmtD(next)}</b>.</span></div>;
  }
  const submit = () => {
    if (!f.name.trim()) { setErr("Enter the card name."); return; }
    if (!(num(f.limit) > 0)) { setErr("Enter the credit limit."); return; }
    if (!validDay(sd)) { setErr("Bill generation day needs to be a day from 1 to 31."); return; }
    if (!validDay(dd)) { setErr("Payment due day needs to be a day from 1 to 31."); return; }
    const cycle = isoOf(lastStatementDate(sd));
    const billed = Math.max(0, num(f.billed)), unbilled = Math.max(0, num(f.unbilled));
    let paidCycle = card ? card.paidCycle || null : null;
    if (card && num(card.billed) > 0.5 && billed <= 0.5) paidCycle = cycle;
    if (billed > 0.5) paidCycle = null;
    actions.upsert("cards", { ...(card ? { id: card.id } : {}), name: f.name.trim(), limit: num(f.limit), statementDay: sd, dueDay: dd, billed, unbilled, cycle, paidCycle }, null, card ? "Card updated" : "Card added");
    onClose();
  };
  return (
    <Sheet title={card ? "Edit credit card" : "Add credit card"} onClose={onClose}
      footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={submit}>{card ? "Save" : "Add card"}</Btn></>}>
      <div className="form-grid" onKeyDown={enterSubmits(submit)}>
        <Field label="Card name" htmlFor="c-name"><input id="c-name" className="input" value={f.name} placeholder="e.g. SBI SimplyCLICK" onChange={(e) => set("name", e.target.value)} autoFocus={!card} /></Field>
        <Field label="Credit limit" htmlFor="c-limit"><MoneyInput id="c-limit" value={f.limit} onChange={(v) => set("limit", v)} /></Field>
        <div className="two-col">
          <Field label="Bill generated on" htmlFor="c-sd" hint="Day of the month"><input id="c-sd" className="input" inputMode="numeric" placeholder="e.g. 26" value={f.statementDay} onChange={(e) => set("statementDay", e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="Payment due on" htmlFor="c-dd" hint="Day of the month"><input id="c-dd" className="input" inputMode="numeric" placeholder="e.g. 13" value={f.dueDay} onChange={(e) => set("dueDay", e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        {preview}
        <Field label="Current bill still to pay" htmlFor="c-billed" hint="From your latest statement. Enter 0 if you've paid it."><MoneyInput id="c-billed" value={f.billed} onChange={(v) => set("billed", v)} /></Field>
        <Field label="Spent since the last bill" htmlFor="c-unbilled" hint="Unbilled amount. It moves into the next bill automatically on the bill date."><MoneyInput id="c-unbilled" value={f.unbilled} onChange={(v) => set("unbilled", v)} /></Field>
        <ErrorNote text={err} />
      </div>
    </Sheet>
  );
}
function PayCardSheet({ card, onClose }) {
  const { data, actions } = useApp();
  const billed = Math.max(0, num(card.billed)), total = Math.max(0, cardOwed(card));
  const [amt, setAmt] = useState(String(billed > 0 ? billed : total));
  const [acc, setAcc] = useState(data.accounts[0]?.id || "");
  const [err, setErr] = useState("");
  if (!data.accounts.length) return <NeedAccount title={`Pay ${card.name}`} onClose={onClose} />;
  const v = num(amt);
  const account = data.accounts.find((a) => a.id === acc);
  const submit = () => {
    if (v <= 0) { setErr("Enter an amount above zero."); return; }
    if (v > total + 0.5) { setErr(`That's more than the ${money(total)} you owe on this card.`); return; }
    actions.payCard(card.id, acc, v); onClose();
  };
  return (
    <Sheet title={`Pay ${card.name}`} onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" icon="check" onClick={submit}>Pay {money(v)}</Btn></>}>
      <div className="form-grid" onKeyDown={enterSubmits(submit)}>
        <div className="pay-chips">
          {billed > 0 && <button type="button" className={`pick${Math.abs(v - billed) < 0.01 ? " on" : ""}`} onClick={() => setAmt(String(billed))}><span className="pick-name">Bill amount</span><b className="num">{money(billed)}</b></button>}
          {num(card.unbilled) > 0 && <button type="button" className={`pick${Math.abs(v - total) < 0.01 ? " on" : ""}`} onClick={() => setAmt(String(total))}><span className="pick-name">{billed > 0 ? "Bill + unbilled" : "Unbilled (pay early)"}</span><b className="num">{money(total)}</b></button>}
        </div>
        <Field label="Amount" htmlFor="pc-amt"><MoneyInput id="pc-amt" value={amt} onChange={(x) => { setAmt(x); setErr(""); }} /></Field>
        <Field label="Pay from" htmlFor="pc-acc" hint={account ? <>Balance after: <b className={`num ${num(account.balance) - v < 0 ? "t-neg" : ""}`}>{money(num(account.balance) - v)}</b></> : null}>
          <AccountSelect id="pc-acc" accounts={data.accounts} value={acc} onChange={setAcc} />
        </Field>
        <p className="field-hint">The payment clears the bill first. Anything extra comes off what you've spent since the bill.</p>
        <ErrorNote text={err} />
      </div>
    </Sheet>
  );
}

/* ───────────── fund sheet (with live NAV search) ───────────── */
function FundSheet({ fund, onClose }) {
  const { actions } = useApp();
  const [f, setF] = useState(() => ({
    name: fund ? fund.name : "", monthlySip: fund ? String(fund.monthlySip ?? "") : "", sipDay: fund && fund.sipDay ? String(fund.sipDay) : "",
    investedSoFar: fund ? String(fund.investedSoFar ?? "") : "", units: fund && fund.units ? String(fund.units) : "", currentValue: fund ? String(fund.currentValue ?? "") : "",
  }));
  const [scheme, setScheme] = useState(fund ? fund.scheme || null : null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState("");
  const [err, setErr] = useState("");
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setErr(""); };
  useEffect(() => {
    if (q.trim().length < 3) { setResults(null); setSearchErr(""); return; }
    let alive = true; setSearching(true);
    const t = setTimeout(async () => {
      try { const r = await searchFunds(q.trim()); if (alive) { setResults(r); setSearchErr(""); } }
      catch (e) { if (alive) { setResults(null); setSearchErr(navigator.onLine ? "Couldn't reach the fund list. Try again in a moment." : "You're offline. Fund search needs the internet."); } }
      finally { if (alive) setSearching(false); }
    }, 450);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  const submit = () => {
    if (!f.name.trim()) { setErr("Enter the fund name."); return; }
    const sipDay = f.sipDay === "" ? "" : Number(f.sipDay);
    if (sipDay !== "" && (sipDay < 1 || sipDay > 31)) { setErr("SIP day needs to be a day from 1 to 31."); return; }
    const patch = { name: f.name.trim(), monthlySip: f.monthlySip === "" ? "" : num(f.monthlySip), sipDay, investedSoFar: f.investedSoFar === "" ? "" : num(f.investedSoFar), units: f.units === "" ? "" : num(f.units), currentValue: f.currentValue === "" ? "" : num(f.currentValue), scheme };
    if (fund) { patch.id = fund.id; if (num(f.units) !== num(fund.units)) patch.unitsEstimated = false; if (!scheme) patch.nav = null; if (scheme && fund.scheme && scheme.code !== fund.scheme.code) patch.nav = null; }
    actions.upsert("investments.mutualFunds", patch, { contributionsCount: 0, lastContributionMonth: "" }, fund ? "Fund updated" : "Fund added");
    if (scheme && (!fund || !fund.nav || (fund.scheme && fund.scheme.code !== scheme.code))) actions.refreshNavs(true);
    onClose();
  };
  return (
    <Sheet title={fund ? "Edit fund" : "Add mutual fund"} onClose={onClose}
      footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={submit}>{fund ? "Save" : "Add fund"}</Btn></>}>
      <div className="form-grid" onKeyDown={enterSubmits(submit)}>
        <Field label="Fund name" htmlFor="mf-name"><input id="mf-name" className="input" value={f.name} placeholder="e.g. HDFC Nifty 50" onChange={(e) => set("name", e.target.value)} autoFocus={!fund} /></Field>
        <div className="link-box">
          <div className="link-head"><Icon name="pulse" size={16} /><b>Live NAV</b></div>
          {scheme ? (
            <div className="link-chosen">
              <span>{scheme.name}</span>
              <Btn size="sm" variant="ghost" onClick={() => setScheme(null)}>Unlink</Btn>
            </div>
          ) : (
            <>
              <input className="input" aria-label="Search for the fund's scheme" value={q} placeholder="Search scheme, e.g. parag parikh flexi direct" onChange={(e) => setQ(e.target.value)} />
              {searching && <span className="field-hint">Searching…</span>}
              {searchErr && <span className="field-hint t-warn">{searchErr}</span>}
              {results && !searching && (results.length ? (
                <div className="scheme-list">
                  {results.map((r) => (
                    <button key={r.schemeCode} type="button" className="scheme-item" onClick={() => { setScheme({ code: String(r.schemeCode), name: r.schemeName }); setQ(""); setResults(null); if (!f.name.trim()) set("name", r.schemeName.split(" - ")[0]); }}>
                      {r.schemeName}
                    </button>
                  ))}
                </div>
              ) : <span className="field-hint">No schemes match. Try fewer words.</span>)}
              <span className="field-hint">Pick the exact plan you hold: Direct or Regular, Growth or IDCW.</span>
            </>
          )}
        </div>
        <div className="two-col">
          <Field label="Monthly SIP" htmlFor="mf-sip" optional><MoneyInput id="mf-sip" value={f.monthlySip} onChange={(v) => set("monthlySip", v)} /></Field>
          <Field label="SIP day" htmlFor="mf-sipday" optional><input id="mf-sipday" className="input" inputMode="numeric" placeholder="1–31" value={f.sipDay} onChange={(e) => set("sipDay", e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        <Field label="Invested so far" htmlFor="mf-inv" optional><MoneyInput id="mf-inv" value={f.investedSoFar} onChange={(v) => set("investedSoFar", v)} /></Field>
        <Field label="Units held" htmlFor="mf-units" optional hint="From your MF app or statement. With live NAV, value = units × NAV.">
          <input id="mf-units" className="input" inputMode="decimal" placeholder="e.g. 72.345" value={f.units} onChange={(e) => set("units", e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        {(!scheme || !num(f.units)) && (
          <Field label="Current value" htmlFor="mf-cv" optional hint="Used when there's no live NAV or units. Blank counts it at the amount invested."><MoneyInput id="mf-cv" value={f.currentValue} onChange={(v) => set("currentValue", v)} /></Field>
        )}
        <ErrorNote text={err} />
      </div>
    </Sheet>
  );
}

/* ───────────── app context ───────────── */
const AppCtx = createContext(null);
const useApp = () => useContext(AppCtx);

const NAV = [
  { id: "overview", label: "Overview", icon: "home", tone: "blue" },
  { id: "tx", label: "Transactions", icon: "receipt", tone: "sky" },
  { id: "spending", label: "Spending", icon: "target", tone: "amber" },
  { id: "accounts", label: "Bank accounts", icon: "bank", tone: "blue" },
  { id: "cards", label: "Credit cards", icon: "card", tone: "rose" },
  { id: "emis", label: "EMIs", icon: "calendar", tone: "amber" },
  { id: "lending", label: "Borrowed & lent", icon: "users", tone: "violet" },
  { id: "investments", label: "Investments", icon: "pie", tone: "teal" },
  { id: "planner", label: "Purchase planner", icon: "bag", tone: "green" },
  { id: "vault", label: "Vault", icon: "lock", tone: "slate" },
];
const SUBTITLES = {
  tx: "Every rupee in, out and between your accounts.",
  spending: "Where your money went, by category.",
  accounts: "Your bank balances and cash in hand.",
  cards: "Bills, due dates and what you've spent since.",
  emis: "Monthly instalments you're paying off.",
  lending: "Money owed to you, and money you owe.",
  investments: "Mutual funds, EPF, deposits and everything else.",
  planner: "Check a purchase against your emergency buffer before you buy.",
  vault: "Private notes and documents, encrypted on this device.",
};
const ADD_KIND = { out: "expense", in: "income", transfer: "transfer" };

function App() {
  const [data, setData] = useState(() => {
    const d = normalize(lsGet(KEYS.data) || lsGet(KEYS.oldData));
    rollCards(d);
    return d;
  });
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem(KEYS.theme) || "light"; } catch (e) { return "light"; } });
  const [tab, setTab] = useState("overview");
  const [txFilter, setTxFilter] = useState({ month: monthKey(), cat: "" });
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [navBusy, setNavBusy] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [release, setRelease] = useState(() => lsGet(KEYS.upd));
  const [locked, setLocked] = useState(() => !!lsGet(KEYS.lock) && !!lsGet(KEYS.vault));
  const [rem, setRem] = useState(() => ({ ...DEFAULT_REM, ...(lsGet(KEYS.rem) || {}) }));
  const [remTick, setRemTick] = useState(0);
  const latest = useRef(data);
  const toastTimer = useRef(null);
  const hiddenAt = useRef(0);
  const sheetRef = useRef(null); sheetRef.current = sheet;
  const tabRef = useRef(tab); tabRef.current = tab;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(KEYS.theme, theme); } catch (e) {}
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", theme === "dark" ? "#0C1020" : "#F1F3F8");
    const n = native(); if (n && n.setTheme) n.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    latest.current = data;
    const t = setTimeout(() => { if (!lsSet(KEYS.data, data)) showToast("Couldn't save: this device's storage is full. Save a backup now."); }, 200);
    return () => clearTimeout(t);
  }, [data]);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") { lsSet(KEYS.data, latest.current); hiddenAt.current = Date.now(); }
      else {
        const d = clone(latest.current); if (rollCards(d)) { latest.current = d; setData(d); }
        setRemTick((x) => x + 1);
        if (lsGet(KEYS.lock) && lsGet(KEYS.vault) && hiddenAt.current && Date.now() - hiddenAt.current > 60000) setLocked(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    const iv = setInterval(() => { const d = clone(latest.current); if (rollCards(d)) { latest.current = d; setData(d); } }, 30 * 60000);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
    const onUpd = () => setUpdateReady(true);
    window.addEventListener("ledger-update", onUpd);
    return () => { document.removeEventListener("visibilitychange", onVis); clearInterval(iv); window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener("ledger-update", onUpd); };
  }, []);

  const showToast = useCallback((text, prev) => {
    clearTimeout(toastTimer.current);
    setToast({ id: uid(), text, prev });
    toastTimer.current = setTimeout(() => setToast(null), prev ? 6500 : 3500);
  }, []);
  const undo = () => { if (toast && toast.prev) { latest.current = toast.prev; setData(toast.prev); } clearTimeout(toastTimer.current); setToast({ id: uid(), text: "Undone" }); toastTimer.current = setTimeout(() => setToast(null), 2000); };

  const act = useCallback((fn, label) => {
    const prev = latest.current; const d = clone(prev); fn(d); d.updatedAt = Date.now();
    const cleared = settleFlags(d);
    latest.current = d; setData(d);
    const extra = cleared.length ? `${cleared.join(" and ")} ${cleared.length > 1 ? "match" : "matches"} again` : "";
    const msg = label && extra ? `${label}. ${extra}` : label || extra;
    if (msg) showToast(msg, prev);
  }, [showToast]);
  const replaceData = useCallback((d) => { latest.current = d; setData(d); }, []);

  const totals = useMemo(() => computeTotals(data), [data]);
  const closeSheet = useCallback(() => setSheet(null), []);
  const openSheet = useCallback((el) => setSheet(el), []);

  const refreshNavs = useCallback(async (quiet) => {
    const funds = latest.current.investments.mutualFunds.filter((m) => m.scheme && m.scheme.code);
    if (!funds.length) { if (!quiet) showToast("Link a fund to a scheme first: edit the fund and search for it."); return; }
    if (!navigator.onLine) { if (!quiet) showToast("You're offline. NAVs refresh when you're back online."); return; }
    setNavBusy(true);
    const results = await Promise.all(funds.map((m) => fetchLatestNav(m.scheme.code).then((r) => [m.id, r]).catch(() => [m.id, null])));
    setNavBusy(false);
    const ok = results.filter(([, r]) => r);
    if (ok.length) {
      const d = clone(latest.current);
      ok.forEach(([id, r]) => {
        const m = d.investments.mutualFunds.find((x) => x.id === id); if (!m) return;
        m.nav = { value: r.value, date: r.date };
        if (!(num(m.units) > 0) && (num(m.currentValue) || num(m.investedSoFar)) > 0) { m.units = Math.round(((num(m.currentValue) || num(m.investedSoFar)) / r.value) * 1000) / 1000; m.unitsEstimated = true; }
      });
      d.navUpdatedAt = Date.now(); latest.current = d; setData(d);
    }
    if (!quiet || ok.length < results.length) showToast(ok.length === results.length ? `NAVs updated for ${plural(ok.length, "fund")}` : ok.length ? `Updated ${ok.length} of ${results.length} funds. The rest didn't respond.` : "Couldn't reach the NAV service. Try again later.");
  }, [showToast]);
  useEffect(() => {
    const due = Date.now() - num(latest.current.navUpdatedAt) > 6 * 3600000;
    if (online && due && latest.current.investments.mutualFunds.some((m) => m.scheme)) refreshNavs(true);
  }, [online, refreshNavs]);

  // new versions (Android and desktop): check GitHub releases at most twice a day
  const runUpdateCheck = useCallback(async (manual) => {
    try { const r = await checkForUpdate(); lsSet(KEYS.upd, r); setRelease(r); if (manual) showToast(r.newer ? `Version ${r.version} is available` : `You're on the latest version (${APP_VERSION})`); }
    catch (e) { if (manual) showToast(navigator.onLine ? "Couldn't check for updates. Try again later." : "You're offline. Connect to check for updates."); }
  }, [showToast]);
  useEffect(() => {
    if (PLATFORM === "web" || !online) return;
    const last = lsGet(KEYS.upd);
    if (!last || Date.now() - num(last.checkedAt) > 12 * 3600000) runUpdateCheck(false);
  }, [online, runUpdateCheck]);

  const actions = useMemo(() => {
    const list = (d, path) => path.split(".").reduce((o, k) => o[k], d);
    const logTxn = (d, t) => { const full = { id: uid(), date: todayISO(), at: Date.now(), ...t }; applyTxn(d, full, 1); d.transactions.unshift(full); };
    const accOf = (d, id) => d.accounts.find((x) => x.id === id);
    return {
      upsert: (path, item, extra, label) => act((d) => {
        const l = list(d, path);
        const i = item.id ? l.findIndex((x) => x.id === item.id) : -1;
        if (i >= 0) l[i] = { ...l[i], ...item }; else l.push({ id: uid(), ...(extra || {}), ...item });
        if (path === "cards") rollCards(d);
      }, label),
      remove: (path, id, label = "Deleted") => act((d) => { const l = list(d, path); const i = l.findIndex((x) => x.id === id); if (i >= 0) l.splice(i, 1); }, label),
      saveTxn: (t, old) => act((d) => {
        if (old) { const o = d.transactions.find((x) => x.id === old.id); if (o) applyTxn(d, o, -1); d.transactions = d.transactions.filter((x) => x.id !== old.id); }
        applyTxn(d, t, 1);
        d.transactions.unshift(t);
        d.transactions.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      }, old ? "Transaction updated" : `${t.kind === "income" ? "Money in" : t.kind === "transfer" ? "Transfer" : "Money out"} saved: ${money(t.amount)}`),
      deleteTxn: (id) => act((d) => { const t = d.transactions.find((x) => x.id === id); if (t) applyTxn(d, t, -1); d.transactions = d.transactions.filter((x) => x.id !== id); }, "Transaction deleted"),
      payCard: (cardId, accId, amount) => act((d) => {
        const c = d.cards.find((x) => x.id === cardId); const a = d.accounts.find((x) => x.id === accId); if (!c) return;
        logTxn(d, { kind: "transfer", amount, sourceType: "account", sourceId: accId, sourceName: a ? a.name : "", toType: "card", toId: cardId, toName: c.name, note: `Card bill: ${c.name}` });
      }, `Paid ${money(amount)} to the card`),
      payEmi: (emiId, accId) => act((d) => {
        const e = d.emis.find((x) => x.id === emiId); if (!e) return; const a = d.accounts.find((x) => x.id === accId);
        logTxn(d, { kind: "expense", category: "emi", amount: num(e.monthlyAmount), sourceType: "account", sourceId: accId, sourceName: a ? a.name : "", note: `EMI: ${e.name}` });
        e.remainingMonths = Math.max(0, num(e.remainingMonths) - 1); e.monthsPaid = num(e.monthsPaid) + 1; e.lastPaidMonth = monthKey();
      }, "EMI marked paid"),
      settle: (entryId, accId) => act((d) => {
        const l = d.lending.find((x) => x.id === entryId); if (!l) return; const a = d.accounts.find((x) => x.id === accId);
        const incoming = l.type !== "borrowed";
        logTxn(d, { kind: incoming ? "income" : "expense", category: l.type === "reimbursement" ? "reimburse" : incoming ? "other_in" : "other", amount: num(l.amount), sourceType: "account", sourceId: accId, sourceName: a ? a.name : "", note: `${l.type === "reimbursement" ? "Reimbursement" : incoming ? "Repaid by" : "Repaid to"}: ${l.person}${l.note ? " (" + l.note + ")" : ""}` });
        l.status = "settled"; l.settledDate = todayISO();
      }, "Marked as settled"),
      sip: (fundId, accId) => act((d) => {
        const f = d.investments.mutualFunds.find((x) => x.id === fundId); if (!f) return; const amt = num(f.monthlySip); if (amt <= 0) return;
        const a = d.accounts.find((x) => x.id === accId);
        logTxn(d, { kind: "expense", category: "invest", amount: amt, sourceType: "account", sourceId: accId, sourceName: a ? a.name : "", note: `SIP: ${f.name}` });
        f.investedSoFar = num(f.investedSoFar) + amt;
        const nav = f.scheme && f.nav ? num(f.nav.value) : 0;
        if (nav > 0 && num(f.units) > 0) f.units = Math.round((num(f.units) + amt / nav) * 1000) / 1000;
        else if (num(f.currentValue) > 0) f.currentValue = num(f.currentValue) + amt;
        f.lastContributionMonth = monthKey(); f.contributionsCount = num(f.contributionsCount) + 1;
      }, "SIP marked paid"),
      epf: (epfId) => act((d) => {
        const e = d.investments.epf.find((x) => x.id === epfId); if (!e) return;
        e.balance = num(e.balance) + num(e.monthlyContribution); e.lastContributionMonth = monthKey(); e.contributionsCount = num(e.contributionsCount) + 1;
      }, "EPF contribution added"),
      flagBalance: (accId, actual) => {
        const id = "f_" + uid();
        act((d) => { const a = accOf(d, accId); if (!a) return; a.flag = { id, actual: num(actual), app: num(a.balance), diff: round2(num(a.balance) - num(actual)), on: todayISO(), at: Date.now() }; }, "Difference flagged");
        return id;
      },
      matchBalance: (accId) => act((d) => { const a = accOf(d, accId); if (!a) return; a.lastMatch = todayISO(); delete a.flag; }, "Marked as matching"),
      correctBalance: (accId, diff, flagId) => act((d) => {
        const a = accOf(d, accId); if (!a || Math.abs(diff) < 0.01) return;
        logTxn(d, { kind: diff > 0 ? "expense" : "income", category: diff > 0 ? "adjust" : "adjust_in", amount: Math.abs(round2(diff)), sourceType: "account", sourceId: accId, sourceName: a.name, note: `Balance correction (matched to ${isCash(a) ? "counted cash" : "bank"})`, ...(flagId ? { fixes: flagId } : {}) });
        if (!flagId) { a.lastMatch = todayISO(); delete a.flag; }
      }, "Balance corrected"),
      dismissFlag: (accId) => act((d) => { const a = accOf(d, accId); if (a) delete a.flag; }, "Flag removed"),
      setData: (fn, label) => act(fn, label),
      refreshNavs,
    };
  }, [act, refreshNavs]);

  const openForm = useCallback((title, fields, initial, onSave, saveLabel, note) =>
    setSheet(<FormSheet title={title} fields={fields} initial={initial} onSave={onSave} onClose={closeSheet} saveLabel={saveLabel} note={note} />), [closeSheet]);
  const openTxn = useCallback((kind, initial, preset) => setSheet(<TxnSheet key={uid()} initialKind={kind} initial={initial} preset={preset || {}} onClose={closeSheet} />), [closeSheet]);
  const openAction = useCallback((props) => setSheet(<ActionSheet {...props} onClose={closeSheet} />), [closeSheet]);
  const openSettings = useCallback(() => setSheet(<SettingsSheet onClose={closeSheet} />), [closeSheet]);
  const go = useCallback((t, filter) => { setTab(t); setSheet(null); if (filter) setTxFilter((f) => ({ ...f, ...filter })); try { window.scrollTo({ top: 0 }); } catch (e) {} }, []);

  // quick-add entry points: ?add= (web shortcuts), the Android widget/shortcuts, the desktop jump list
  const runCmd = useCallback((c) => {
    if (!c) return;
    const [k, v] = String(c).includes(":") ? String(c).split(":") : ["add", String(c)];
    if (k === "add" && ADD_KIND[v]) openTxn(ADD_KIND[v]);
    else if (k === "open" && NAV.some((x) => x.id === v)) go(v);
  }, [openTxn, go]);
  useEffect(() => {
    const p = new URLSearchParams(location.search); const a = p.get("add"), c = p.get("cmd");
    if (a || c) { runCmd(c || "add:" + a); try { history.replaceState(null, "", location.pathname); } catch (e) {} }
    const onAdd = (e) => runCmd(String(e.detail).includes(":") ? e.detail : "add:" + e.detail);
    window.addEventListener("ledger-add", onAdd);
    const n = native(), dk = window.LedgerDesktop;
    const offs = [n && n.onAdd ? n.onAdd((t) => runCmd("add:" + t)) : null, n && n.onCommand ? n.onCommand(runCmd) : null, dk && dk.onCommand ? dk.onCommand(runCmd) : null];
    return () => { window.removeEventListener("ledger-add", onAdd); offs.forEach((f) => f && f()); };
  }, [runCmd]);
  // reminders: re-plan whenever settings or entries change, and when the app comes back
  useEffect(() => {
    lsSet(KEYS.rem, rem);
    const b = remBridge(); if (!b) return;
    const t = setTimeout(() => { try { Promise.resolve(b.setReminders(planReminders(rem, lastEntryAt(latest.current)))).catch(() => {}); } catch (e) {} }, 800);
    return () => clearTimeout(t);
  }, [rem, data.transactions, remTick]);
  const enableReminders = useCallback(async (field = "on") => {
    const b = remBridge(); if (!b) return false;
    let p = "granted";
    try { p = b.requestNotify ? await b.requestNotify() : "granted"; } catch (e) { p = "denied"; }
    lsSet(KEYS.remAsked, true);
    if (p !== "granted") { showToast(PLATFORM === "android" ? "Notifications are off for The Ledger. Turn them on in Settings → Apps → The Ledger → Notifications." : "Notifications are blocked. Allow them for The Ledger in your system settings."); return false; }
    setRem((r) => ({ ...r, [field]: true }));
    return true;
  }, [showToast]);
  // Android back button: close the open sheet, then go back to Overview, then leave the app
  useEffect(() => {
    const n = native(); if (!n || !n.onBack) return;
    return n.onBack(() => {
      if (sheetRef.current) { setSheet(null); return true; }
      if (tabRef.current !== "overview") { setTab("overview"); return true; }
      return false;
    });
  }, []);

  const ctx = { data, totals, actions, openSheet, closeSheet, openForm, openTxn, openAction, openSettings, go, theme, setTheme, online, navBusy, showToast, replaceData, txFilter, setTxFilter, setLocked, release, runUpdateCheck, rem, setRem, enableReminders };

  if (locked) return <AppCtx.Provider value={ctx}><LockScreen onUnlock={() => setLocked(false)} /></AppCtx.Provider>;

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const current = NAV.find((n) => n.id === tab);
  const title = tab === "overview" ? greet : current.label;
  const subtitle = tab === "overview" ? new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) : SUBTITLES[tab];
  const View = { overview: Overview, tx: TransactionsView, spending: SpendingView, accounts: AccountsView, cards: CardsView, emis: EmisView, lending: LendingView, investments: InvestmentsView, planner: PlannerView, vault: VaultView }[tab];
  const BOTTOM = ["overview", "tx", "spending"];

  return (
    <AppCtx.Provider value={ctx}>
      <div className={`app plat-${PLATFORM}`}>
        <aside className="side">
          <div className="brand"><span className="brand-mark"><Icon name="wallet" size={18} stroke={2} /></span><span className="brand-name">The Ledger</span></div>
          <div className="side-cta-row">
            <Btn variant="primary" icon="out" className="side-cta" onClick={() => openTxn("expense")}>Money out</Btn>
            <IconBtn icon="in" label="Money in" onClick={() => openTxn("income")} />
          </div>
          <nav className="side-nav" aria-label="Sections">
            {NAV.map((n) => (
              <button key={n.id} type="button" className={`nav-item${tab === n.id ? " active" : ""}`} aria-current={tab === n.id ? "page" : undefined} onClick={() => go(n.id)}>
                <span className={`nav-ico tone-${n.tone}`}><Icon name={n.icon} size={17} /></span>{n.label}
              </button>
            ))}
          </nav>
          <div className="side-foot">
            <div className="sync-note"><Icon name={online ? "device" : "wifiOff"} size={14} />{online ? "Saved on this device" : "Offline. Saved on this device"}</div>
            <button type="button" className="nav-item" onClick={openSettings}><span className="nav-ico tone-slate"><Icon name="sliders" size={17} /></span>Settings</button>
          </div>
        </aside>

        <main className="main">
          <header className="top">
            <div className="top-text"><h1>{title}</h1><p>{subtitle}</p></div>
            <div className="top-actions">
              {!online && <span className="offline-pill"><Icon name="wifiOff" size={14} />Offline</span>}
              <IconBtn icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")} />
              <IconBtn icon="sliders" label="Settings" onClick={openSettings} className="only-mobile" />
            </div>
          </header>
          {updateReady && (
            <div className="nudge"><Icon name="refresh" size={18} /><span>A new version of the app is ready.</span><Btn size="sm" onClick={() => location.reload()}>Reload</Btn></div>
          )}
          {release && release.newer && PLATFORM !== "web" && (
            <div className="nudge"><Icon name="download" size={18} /><span>Version {release.version} of The Ledger is out. You have {APP_VERSION}.</span><Btn size="sm" icon="external" onClick={() => openExternal(release.url)}>Get it</Btn></div>
          )}
          <View />
          <p className="app-foot">The Ledger {APP_VERSION}. Your data stays on this device.</p>
        </main>

        <nav className="bottom-nav" aria-label="Sections">
          {BOTTOM.slice(0, 2).map((id) => { const n = NAV.find((x) => x.id === id); return (
            <button key={id} type="button" className={tab === id ? "active" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon name={n.icon} size={21} /><span>{id === "tx" ? "Activity" : n.label}</span>
            </button>); })}
          <button type="button" className="bn-add" aria-label="Add transaction" onClick={() => openTxn("expense")}><span><Icon name="plus" size={26} stroke={2.2} /></span></button>
          <button type="button" className={tab === "spending" ? "active" : ""} aria-current={tab === "spending" ? "page" : undefined} onClick={() => go("spending")}>
            <Icon name="target" size={21} /><span>Spending</span>
          </button>
          <button type="button" className={!BOTTOM.includes(tab) ? "active" : ""} onClick={() => openSheet(<MoreSheet onClose={closeSheet} />)}>
            <Icon name="grid" size={21} /><span>More</span>
          </button>
        </nav>

        {sheet}
        {toast && (
          <div className="toast" role="status" key={toast.id}>
            <span>{toast.text}</span>
            {toast.prev && <button type="button" className="toast-undo" onClick={undo}><Icon name="undo" size={15} />Undo</button>}
          </div>
        )}
      </div>
    </AppCtx.Provider>
  );
}

function MoreSheet({ onClose }) {
  const { go, openSettings } = useApp();
  return (
    <Sheet title="All sections" onClose={onClose}>
      <div className="more-grid">
        {NAV.filter((n) => !["overview", "tx", "spending"].includes(n.id)).map((n) => (
          <button key={n.id} type="button" className="more-item" onClick={() => go(n.id)}><Chip tone={n.tone} icon={n.icon} size={42} /><span>{n.label}</span></button>
        ))}
        <button type="button" className="more-item" onClick={openSettings}><Chip tone="slate" icon="sliders" size={42} /><span>Settings</span></button>
      </div>
    </Sheet>
  );
}

/* ───────────── settings ───────────── */
function SettingsSheet({ onClose }) {
  const { data, actions, theme, setTheme, replaceData, showToast, release, runUpdateCheck } = useApp();
  const [income, setIncome] = useState(data.income === "" ? "" : String(data.income));
  const [buffer, setBuffer] = useState(String(data.bufferMonths || 3));
  const [newCat, setNewCat] = useState("");
  const [msg, setMsg] = useState(null);
  const [armedReset, setArmedReset] = useState(false);
  const [paste, setPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [lockOn, setLockOn] = useState(() => !!lsGet(KEYS.lock));
  const [checking, setChecking] = useState(false);
  const hasVault = !!lsGet(KEYS.vault);
  const fileRef = useRef(null);

  const save = () => {
    const b = Math.round(num(buffer));
    if (b < 1 || b > 24) { setMsg({ tone: "neg", text: "Emergency buffer needs to be between 1 and 24 months." }); return; }
    actions.setData((d) => { d.income = income === "" ? "" : num(income); d.bufferMonths = b; });
    onClose();
  };
  const addCat = () => {
    const n = newCat.trim(); if (!n) return;
    if (allCats(data).some((c) => c.kind === "expense" && c.name.toLowerCase() === n.toLowerCase())) { setMsg({ tone: "neg", text: "That category already exists." }); return; }
    actions.setData((d) => { d.customCats.push({ id: "c_" + uid(), name: n }); });
    setNewCat(""); setMsg(null);
  };
  const backup = async () => {
    const vault = lsGet(KEYS.vault);
    let docs = {};
    try { if (vault) docs = await idbAll(); } catch (e) {}
    const payload = { app: "the-ledger", version: APP_VERSION, exportedAt: new Date().toISOString(), data: { ...data, lastBackupAt: Date.now() }, vault: vault || null, vaultDocs: docs };
    const name = `ledger-backup-${todayISO()}.json`;
    const r = await saveFile(name, new Blob([JSON.stringify(payload)], { type: "application/json" }), isMobile());
    if (r === "failed") { setMsg({ tone: "neg", text: "Couldn't save the backup. Try again." }); return; }
    if (r !== "cancelled") { actions.setData((d) => { d.lastBackupAt = Date.now(); }); setMsg({ tone: "pos", text: r === "shared" ? "Backup ready. Keep it somewhere safe, like Google Drive." : `Saved ${name} to your downloads.` }); }
  };
  const restoreFrom = async (text) => {
    try {
      const parsed = JSON.parse(text);
      let raw = parsed, navs = null;
      if (parsed && parsed.app === "the-ledger") raw = parsed.data;
      else if (parsed && parsed.ledger) { raw = parsed.ledger; navs = parsed.navs; }
      const n = normalize(raw, navs);
      if (!Array.isArray(n.accounts) || (!n.accounts.length && !n.transactions.length && !n.cards.length)) throw new Error("empty");
      rollCards(n); n.updatedAt = Date.now();
      if (parsed && parsed.vault) {
        lsSet(KEYS.vault, parsed.vault);
        if (parsed.vaultDocs) { await docClear(); for (const [id, v] of Object.entries(parsed.vaultDocs)) await docPut(id, v); }
      }
      replaceData(n);
      showToast(`Restored: ${plural(n.accounts.length, "account")}, ${plural(n.transactions.length, "transaction")}`);
      onClose();
    } catch (e) { setMsg({ tone: "neg", text: "That isn't a Ledger backup. Choose the .json file the app saved, or paste the full backup text." }); }
  };
  const onFile = async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return; restoreFrom(await readFileText(f)); };
  const exportCsv = async () => {
    const esc = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const rows = [["Date", "Type", "Category", "Amount", "From", "To", "Note"]];
    [...data.transactions].sort((a, b) => (a.date || "").localeCompare(b.date || "")).forEach((t) => rows.push([t.date, t.kind === "expense" ? "Money out" : t.kind === "income" ? "Money in" : "Transfer", catOf(data, t.category, t.kind).name, t.amount, t.sourceName, t.toName || "", t.note]));
    const r = await saveFile(`ledger-transactions-${todayISO()}.csv`, new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" }), isMobile());
    if (r === "failed") setMsg({ tone: "neg", text: "Couldn't export. Try again." });
    else if (r !== "cancelled") setMsg({ tone: "pos", text: "Transactions exported as CSV. It opens in Excel or Google Sheets." });
  };
  const toggleLock = (on) => {
    if (on && !hasVault) { setMsg({ tone: "neg", text: "Set up the Vault first. The app lock uses the Vault passcode." }); return; }
    if (on) lsSet(KEYS.lock, true); else lsDel(KEYS.lock);
    setLockOn(on);
  };
  const reset = () => { lsDel(KEYS.data); const n = normalize(null); n.updatedAt = Date.now(); replaceData(n); onClose(); showToast("All money data erased. Vault kept."); };
  const checkNow = async () => { setChecking(true); await runUpdateCheck(true); setChecking(false); };

  return (
    <Sheet title="Settings" onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={save}>Save settings</Btn></>}>
      <div className="form-grid">
        <Field label="Appearance"><Seg label="Appearance" value={theme} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} /></Field>
        <Field label="Monthly income (take-home)" htmlFor="s-inc" hint="Powers the forecast, EMI load and purchase timing."><MoneyInput id="s-inc" value={income} onChange={setIncome} /></Field>
        <Field label="Emergency buffer (months)" htmlFor="s-buf" hint="How many months of outgoings you want to keep untouched.">
          <input id="s-buf" className="input" inputMode="numeric" value={buffer} onChange={(e) => setBuffer(e.target.value.replace(/[^\d]/g, ""))} />
        </Field>

        <div className="settings-block">
          <h4 className="block-h">Your own categories</h4>
          {(data.customCats || []).length > 0 && (
            <div className="tag-list">
              {data.customCats.map((c) => (
                <span key={c.id} className="tag">{c.name}<button type="button" aria-label={`Remove ${c.name}`} onClick={() => actions.setData((d) => { d.customCats = d.customCats.filter((x) => x.id !== c.id); }, "Category removed")}><Icon name="x" size={13} /></button></span>
              ))}
            </div>
          )}
          <div className="inline-add" onKeyDown={enterSubmits(addCat)}>
            <input className="input" aria-label="New category name" placeholder="e.g. 3D printing" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
            <Btn icon="plus" onClick={addCat}>Add</Btn>
          </div>
        </div>

        <RemindersBlock />

        <div className="settings-block">
          <h4 className="block-h">Privacy</h4>
          <label className="switch-row">
            <span><b>Lock the app with a passcode</b><span className="field-hint">Asks for your Vault passcode when you open the app or come back after a minute.</span></span>
            <input type="checkbox" className="switch" checked={lockOn} onChange={(e) => toggleLock(e.target.checked)} />
          </label>
        </div>

        <div className="settings-block">
          <h4 className="block-h">Backup</h4>
          <p className="field-hint">Everything lives only on this device. Save a backup now and then (to Google Drive, for example) so you don't lose it if the {PLATFORM === "desktop" ? "laptop" : "phone"} is lost or reset, or if the app is uninstalled. A backup also moves your data to another device.</p>
          <div className="btn-row">
            <Btn size="sm" variant="primary" icon="download" onClick={backup}>Save backup</Btn>
            <Btn size="sm" icon="upload" onClick={() => fileRef.current && fileRef.current.click()}>Restore from file</Btn>
            <Btn size="sm" icon="receipt" onClick={exportCsv}>Export CSV</Btn>
          </div>
          <input ref={fileRef} type="file" accept={PLATFORM === "android" ? "*/*" : "application/json,.json"} hidden onChange={onFile} />
          {data.lastBackupAt ? <span className="field-hint">Last backup: {new Date(data.lastBackupAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</span> : <span className="field-hint t-warn">No backup saved yet.</span>}
          <button type="button" className="link" onClick={() => setPaste((p) => !p)}>{paste ? "Hide" : "Paste backup text instead"}</button>
          {paste && <>
            <textarea className="input code" rows={3} aria-label="Backup text" placeholder="Paste backup text here" value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
            <div className="btn-row"><Btn size="sm" icon="refresh" disabled={!pasteText.trim()} onClick={() => restoreFrom(pasteText)}>Restore</Btn></div>
          </>}
          <div className="btn-row danger-row">
            {armedReset ? <Btn size="sm" variant="danger" onClick={reset}>Yes, erase all money data</Btn>
              : <Btn size="sm" variant="ghost-danger" icon="trash" onClick={() => setArmedReset(true)}>Erase all data</Btn>}
          </div>
          {msg && <div className={`form-${msg.tone === "pos" ? "ok" : "err"}`} role="status">{msg.text}</div>}
        </div>

        <div className="settings-block">
          <h4 className="block-h">About</h4>
          <p className="field-hint">The Ledger {APP_VERSION} ({PLATFORM === "android" ? "Android app" : PLATFORM === "desktop" ? "desktop app" : "web app"}).{PLATFORM !== "web" && release && release.version ? ` Latest release: ${release.version}.` : ""}</p>
          {PLATFORM !== "web" && (
            <div className="btn-row">
              <Btn size="sm" icon="refresh" disabled={checking} onClick={checkNow}>{checking ? "Checking…" : "Check for updates"}</Btn>
              {release && release.newer && <Btn size="sm" variant="primary" icon="external" onClick={() => openExternal(release.url)}>Download {release.version}</Btn>}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/* ───────────── overview ───────────── */
function Overview() {
  const { data, totals: t, go, openTxn, openSettings, openSheet, closeSheet, rem, enableReminders } = useApp();
  const [remAsked, setRemAsked] = useState(() => !!lsGet(KEYS.remAsked));
  const flagged = data.accounts.filter((a) => a.flag);
  const lastAt = lastEntryAt(data);
  const daysAgo = lastAt ? Math.floor((Date.now() - lastAt) / 86400000) : null;
  const [hidden, setHidden] = useState(() => !!lsGet(KEYS.hide));
  const toggleHide = () => { setHidden((h) => { lsSet(KEYS.hide, !h); return !h; }); };
  const show = (v) => (hidden ? "₹ ••••" : v);
  const empty = !data.accounts.length && !data.cards.length && !data.transactions.length;
  const backupStale = !empty && (!data.lastBackupAt || Date.now() - data.lastBackupAt > 14 * 86400000);
  const setupCards = data.cards.filter((c) => cardStatus(c).needsSetup);
  return (
    <div className="stack">
      <section className="hero">
        <svg className="hero-art" viewBox="0 0 200 200" aria-hidden="true">{[90, 70, 50, 30].map((r) => <circle key={r} cx="170" cy="30" r={r} fill="none" stroke="currentColor" strokeWidth="1" />)}</svg>
        <div className="hero-top">
          <span>Net worth</span>
          <button type="button" className="hero-eye" onClick={toggleHide} aria-label={hidden ? "Show amounts" : "Hide amounts"} title={hidden ? "Show amounts" : "Hide amounts"}><Icon name={hidden ? "eye" : "eyeOff"} size={17} /></button>
        </div>
        <div className="hero-value num">{show(money(t.netWorth))}</div>
        <div className="hero-split" style={{ gridTemplateColumns: `repeat(${cashAcc(data) ? 4 : 3}, minmax(0, 1fr))` }}>
          <div><span>In banks</span><b className="num">{show(compact(t.totalInBanks))}</b></div>
          {cashAcc(data) && <div><span>Cash</span><b className="num">{show(compact(t.totalCash))}</b></div>}
          <div><span>Invested</span><b className="num">{show(compact(t.totalInvestments))}</b></div>
          <div><span>Card dues</span><b className="num">{show(compact(t.totalCardOwed))}</b></div>
        </div>
      </section>

      <div className="quick">
        {[
          { icon: "out", tone: "rose", label: "Money out", on: () => openTxn("expense") },
          { icon: "in", tone: "green", label: "Money in", on: () => openTxn("income") },
          { icon: "flow", tone: "blue", label: "Transfer", on: () => openTxn("transfer") },
          { icon: "cash", tone: "amber", label: "Cash in hand", on: () => openSheet(<CashSheet onClose={closeSheet} />) },
        ].map((q) => <button key={q.label} type="button" className="quick-btn" onClick={q.on}><Chip tone={q.tone} icon={q.icon} size={46} /><span>{q.label}</span></button>)}
      </div>

      {empty && (
        <Panel>
          <Empty icon="wallet" title="Welcome to The Ledger" text="Start by adding a bank account, or restore a backup if you've used the app before."
            action={<div className="btn-row center"><Btn variant="primary" icon="plus" onClick={() => go("accounts")}>Add a bank account</Btn><Btn icon="upload" onClick={openSettings}>Restore a backup</Btn></div>} />
        </Panel>
      )}
      {setupCards.length > 0 && (
        <div className="nudge warn"><Icon name="card" size={18} /><span>Add the bill generation day for {setupCards.map((c) => c.name).join(", ")} so due dates follow your real billing cycle.</span><Btn size="sm" onClick={() => go("cards")}>Set up</Btn></div>
      )}
      {flagged.length > 0 && (
        <div className="nudge warn"><Icon name="flag" size={18} /><span>{flagged.length === 1 ? `${diffText(flagLeft(data, flagged[0]), flagged[0])}.` : `${flagged.length} balances don't match: ${flagged.map((a) => `${a.name} (${money(Math.abs(flagLeft(data, a)))})`).join(", ")}.`}</span><Btn size="sm" onClick={() => go("accounts")}>Review</Btn></div>
      )}
      {!empty && daysAgo !== null && daysAgo >= 2 && (
        <div className="nudge warn"><Icon name="clock" size={18} /><span>Your last entry was {daysAgo} days ago. Add what you've spent since, while you still remember.</span><Btn size="sm" onClick={() => openTxn("expense")}>Catch up</Btn></div>
      )}
      {!empty && PLATFORM !== "web" && !rem.on && !remAsked && (
        <div className="nudge"><Icon name="bell" size={18} /><span>Get a reminder to log your spends at 1 PM, 6 PM and 10 PM.</span><Btn size="sm" variant="primary" onClick={() => enableReminders()}>Turn on</Btn><Btn size="sm" variant="ghost" onClick={() => { lsSet(KEYS.remAsked, true); setRemAsked(true); }}>Not now</Btn></div>
      )}
      {backupStale && (
        <div className="nudge"><Icon name="download" size={18} /><span>{data.lastBackupAt ? "It's been a while since your last backup." : "Your data is only on this device."} Save a backup so you can't lose it.</span><Btn size="sm" onClick={openSettings}>Back up</Btn></div>
      )}
      {!t.income && !empty && (
        <div className="nudge"><Icon name="info" size={18} /><span>Add your monthly income to unlock the forecast, EMI load and purchase timing.</span><Btn size="sm" onClick={openSettings}>Add income</Btn></div>
      )}

      <div className="grid-2">
        <MonthPanel />
        <DuesPanel />
      </div>

      <div className="stats">
        <Stat icon="out" chipTone="rose" label="Monthly outgo" value={money(t.monthlyOutgo)} sub={t.spendMonths ? "EMIs, SIPs and your average spending" : "EMIs, SIPs and 5% of card dues"} />
        <Stat icon="shield" chipTone="green" label="Runway" value={t.runwayMonths === null ? "—" : `${t.runwayMonths.toFixed(1)} mo`} sub={`Target: ${plural(t.bufferMonths, "month")}`} tone={t.runwayMonths !== null && t.runwayMonths < t.bufferMonths ? "warn" : undefined} />
        <Stat icon="trend" chipTone="teal" label="Monthly surplus" value={t.income ? money(t.monthlySurplus) : "—"} tone={t.income && t.monthlySurplus < 0 ? "neg" : undefined} sub={t.income ? `From ${money(t.income)} income` : "Needs income"} />
        <Stat icon="card" chipTone="blue" label="Card utilisation" value={t.totalCardLimit ? `${t.utilization.toFixed(0)}%` : "—"} tone={t.utilization > 30 ? "warn" : undefined} sub="Under 30% is healthy" />
      </div>

      <div className="grid-2">
        <HealthPanel />
        <BreakdownPanel />
      </div>
      <div className="grid-2">
        <ForecastPanel />
        <RecentPanel />
      </div>
    </div>
  );
}

function MonthPanel() {
  const { data, go } = useApp();
  const mk = monthKey();
  const s = monthStats(data, mk), p = monthStats(data, shiftMonth(mk, -1));
  const day = new Date().getDate();
  const top = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const max = top.length ? top[0][1] : 1;
  const totalBudget = Object.values(data.budgets || {}).reduce((x, y) => x + num(y), 0);
  return (
    <Panel title={`Spent in ${monthLabel(mk, { month: "long" })}`} action={<button type="button" className="link" onClick={() => go("spending")}>Details</button>}>
      <div className="month-big num">{money(s.spent)}</div>
      <div className="month-sub">
        {totalBudget > 0 ? <span>of {money(totalBudget)} budget</span> : <span>{money(s.spent / Math.max(1, day))} a day so far</span>}
        {p.spent > 0 && <span className="dotsep">{monthLabel(shiftMonth(mk, -1), { month: "short" })}: {money(p.spent)}</span>}
      </div>
      {totalBudget > 0 && <Bar value={(s.spent / totalBudget) * 100} tone={s.spent > totalBudget ? "neg" : s.spent > totalBudget * 0.85 ? "warn" : "pos"} />}
      {top.length === 0 ? <p className="panel-note">Nothing spent yet this month.</p> : (
        <ul className="mini-cats">
          {top.map(([id, v]) => { const c = catOf(data, id, "expense"); return (
            <li key={id}><Chip tone={c.tone} icon={c.icon} size={28} /><span className="mc-name">{c.name}</span><span className="mc-bar"><span className={`fill-${c.tone}-bg`} style={{ width: (v / max) * 100 + "%" }} /></span><b className="num">{money(v)}</b></li>); })}
        </ul>
      )}
    </Panel>
  );
}

function upcomingItems(data) {
  const today = startOfToday(); const mk = monthKey(); const items = [];
  data.cards.forEach((c) => {
    const st = cardStatus(c, today);
    if (st.open) items.push({ id: c.id, type: "card", icon: "card", tone: "rose", name: c.name, amount: num(c.billed), date: st.due, label: st.label, badgeTone: st.tone, card: c });
  });
  data.emis.filter((e) => num(e.remainingMonths) > 0 && e.lastPaidMonth !== mk).forEach((e) => {
    const dd = num(e.dueDay); const date = dd ? occ(today.getFullYear(), today.getMonth(), dd) : null;
    const diff = date ? daysBetween(today, date) : null;
    items.push({ id: e.id, type: "emi", icon: "calendar", tone: "amber", name: e.name, amount: num(e.monthlyAmount), date, emi: e,
      label: date ? (diff < 0 ? `Overdue by ${plural(-diff, "day")}` : diff === 0 ? "Due today" : `Due ${fmtD(date)}`) : "Due this month", badgeTone: diff !== null && diff <= 3 ? "neg" : diff !== null && diff <= 7 ? "warn" : "muted" });
  });
  data.investments.mutualFunds.filter((m) => num(m.monthlySip) > 0 && m.lastContributionMonth !== mk).forEach((m) => {
    const dd = num(m.sipDay); const date = dd ? occ(today.getFullYear(), today.getMonth(), dd) : null;
    items.push({ id: m.id, type: "sip", icon: "pie", tone: "teal", name: `SIP: ${m.name}`, amount: num(m.monthlySip), date, fund: m, label: date ? `On ${fmtD(date)}` : "This month", badgeTone: "muted" });
  });
  items.sort((a, b) => (a.date ? a.date.getTime() : 9e15) - (b.date ? b.date.getTime() : 9e15));
  return items;
}
function DuesPanel() {
  const { data, openSheet, closeSheet, openAction, actions } = useApp();
  const items = upcomingItems(data);
  const [all, setAll] = useState(false);
  const act = (i) => {
    if (i.type === "card") openSheet(<PayCardSheet card={i.card} onClose={closeSheet} />);
    if (i.type === "emi") openAction({ title: `Pay ${i.emi.name} EMI`, desc: `${plural(num(i.emi.remainingMonths), "month")} left before this payment.`, amount: num(i.emi.monthlyAmount), confirmLabel: "Mark as paid", onConfirm: (acc) => actions.payEmi(i.emi.id, acc) });
    if (i.type === "sip") openAction({ title: `Pay ${i.fund.name} SIP`, desc: "Adds this month's SIP to the amount invested.", amount: num(i.fund.monthlySip), confirmLabel: "Mark SIP paid", onConfirm: (acc) => actions.sip(i.fund.id, acc) });
  };
  const shown = all ? items : items.slice(0, 5);
  return (
    <Panel title="Upcoming payments" action={items.length > 5 && <button type="button" className="link" onClick={() => setAll((a) => !a)}>{all ? "Show less" : `All ${items.length}`}</button>} flush>
      {items.length === 0 ? (
        <Empty icon="check" title="All paid up" text="Card bills, EMIs and SIPs still due this month show up here." />
      ) : (
        <div className="list">
          {shown.map((i) => (
            <Row key={i.type + i.id} icon={i.icon} tone={i.tone} title={i.name} badges={<Badge tone={i.badgeTone}>{i.label}</Badge>}
              sub={i.type === "card" ? `Bill due ${fmtD(i.date)}` : i.type === "emi" ? `${plural(num(i.emi.remainingMonths), "month")} left` : "Monthly SIP"}
              value={money(i.amount)} actions={<Btn size="sm" variant="soft" icon="check" onClick={() => act(i)}>{i.type === "card" ? "Pay" : "Mark paid"}</Btn>} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function HealthPanel() {
  const { totals: t } = useApp();
  const s = Math.round(t.healthScore);
  const tone = s >= 75 ? "pos" : s >= 50 ? "warn" : "neg";
  const word = s >= 75 ? "Strong" : s >= 50 ? "Fair" : "Needs work";
  const factors = [
    { label: "Card utilisation", value: t.totalCardLimit ? `${t.utilization.toFixed(0)}%` : "No cards", good: t.utilization <= 30 },
    { label: "EMIs vs income", value: t.emiRatio === null ? "Add income" : `${t.emiRatio.toFixed(0)}%`, good: t.emiRatio === null || t.emiRatio <= 30 },
    { label: "Buffer covered", value: t.runwayMonths === null ? "No outgo yet" : `${Math.min(t.runwayMonths, 99).toFixed(1)} of ${t.bufferMonths} mo`, good: t.runwayMonths === null || t.runwayMonths >= t.bufferMonths },
  ];
  return (
    <Panel title="Financial health">
      <div className="health">
        <svg viewBox="0 0 200 118" className="gauge" role="img" aria-label={`Health score ${s} out of 100, ${word}`}>
          <path d="M20 104 A80 80 0 0 1 180 104" className="gauge-track" pathLength="100" />
          <path d="M20 104 A80 80 0 0 1 180 104" className={`gauge-val stroke-${tone}`} pathLength="100" strokeDasharray={`${s} 100`} />
          <text x="100" y="92" textAnchor="middle" className="gauge-num">{s}</text>
          <text x="100" y="112" textAnchor="middle" className={`gauge-word fill-${tone}`}>{word}</text>
        </svg>
        <ul className="factors">{factors.map((f) => <li key={f.label}><span className={`dot ${f.good ? "bg-pos" : "bg-warn"}`} />{f.label}<b className="num">{f.value}</b></li>)}</ul>
      </div>
    </Panel>
  );
}
function ForecastPanel() {
  const { totals: t } = useApp();
  const pts = [0, 1, 2, 3].map((m) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + m); return { label: m === 0 ? "Now" : d.toLocaleDateString("en-IN", { month: "short" }), v: Math.round(t.totalBank + t.monthlySurplus * m) }; });
  const max = Math.max(1, ...pts.map((p) => Math.abs(p.v)));
  const hasNeg = pts.some((p) => p.v < 0);
  const H = 130, top = 22, zero = hasNeg ? top + H / 2 : top + H;
  const scale = hasNeg ? H / 2 / max : H / max;
  return (
    <Panel title="Bank balance forecast">
      <svg viewBox="0 0 320 180" className="chart" role="img" aria-label={`Forecast: ${pts.map((p) => `${p.label} ${money(p.v)}`).join(", ")}`}>
        <line x1="10" x2="310" y1={zero} y2={zero} className="axis" />
        {pts.map((p, i) => { const x = 22 + i * 76, w = 44, h = Math.max(2, Math.abs(p.v) * scale); const y = p.v >= 0 ? zero - h : zero; return (
          <g key={i}><rect x={x} y={y} width={w} height={h} rx="7" className={p.v < 0 ? "bar-neg" : i === 0 ? "bar-now" : "bar-fut"} />
            <text x={x + w / 2} y={p.v >= 0 ? y - 7 : y + h + 14} textAnchor="middle" className="chart-val">{compact(p.v)}</text>
            <text x={x + w / 2} y="176" textAnchor="middle" className="chart-lbl">{p.label}</text></g>); })}
      </svg>
      <p className="panel-note">{t.income ? `Assumes ${money(t.monthlySurplus)} a month left after EMIs, SIPs and ${t.spendMonths ? "your usual spending" : "card payments"}.` : "Add your monthly income in Settings to project growth."}</p>
    </Panel>
  );
}
function BreakdownPanel() {
  const { totals: t } = useApp();
  const parts = [
    { name: "Bank", value: t.totalInBanks, cls: "blue" }, { name: "Cash", value: t.totalCash, cls: "green" }, { name: "Investments", value: t.totalInvestments, cls: "teal" },
    { name: "Owed to you", value: t.totalLent, cls: "violet" }, { name: "Card dues", value: t.totalCardOwed, cls: "rose" }, { name: "You owe", value: t.totalBorrowed, cls: "amber" },
  ].filter((p) => p.value > 0);
  const total = parts.reduce((s, p) => s + p.value, 0); const C = 2 * Math.PI * 38; let off = 0;
  return (
    <Panel title="Where your money sits">
      {total === 0 ? <Empty icon="pie" title="Nothing to chart yet" text="Add accounts or investments to see how your money is spread." /> : (
        <div className="donut-wrap">
          <svg viewBox="0 0 100 100" className="donut" role="img" aria-label={parts.map((p) => `${p.name} ${money(p.value)}`).join(", ")}>
            <circle cx="50" cy="50" r="38" className="donut-track" />
            {parts.map((p) => { const len = (p.value / total) * C; const el = <circle key={p.name} cx="50" cy="50" r="38" className={`donut-seg stroke-${p.cls}`} strokeDasharray={`${Math.max(0, len - 1.2)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 50 50)" />; off += len; return el; })}
          </svg>
          <ul className="legend">{parts.map((p) => <li key={p.name}><span className={`dot bg-${p.cls}`} /><span className="legend-name">{p.name}</span><b className="num">{compact(p.value)}</b><span className="legend-pct num">{Math.round((p.value / total) * 100)}%</span></li>)}</ul>
        </div>
      )}
    </Panel>
  );
}
function RecentPanel() {
  const { data, go, openTxn } = useApp();
  const recent = data.transactions.slice(0, 5);
  return (
    <Panel title="Recent activity" action={recent.length > 0 && <button type="button" className="link" onClick={() => go("tx")}>See all</button>} flush>
      {recent.length === 0 ? <Empty icon="receipt" title="No transactions yet" text="Log money in or out and your balances update automatically." action={<Btn icon="plus" onClick={() => openTxn("expense")}>Add a transaction</Btn>} />
        : <div className="list">{recent.map((tx) => <TxnRow key={tx.id} tx={tx} />)}</div>}
    </Panel>
  );
}
function TxnRow({ tx }) {
  const { data, openTxn } = useApp();
  const c = catOf(data, tx.category, tx.kind);
  const inc = tx.kind === "income", tr = tx.kind === "transfer";
  const title = tx.note || (tr ? `To ${tx.toName || "account"}` : c.name);
  const sub = tr ? `${tx.sourceName || "Account"} → ${tx.toName || ""}` : `${tx.note ? c.name + ", " : ""}${tx.sourceName || "Deleted account"}${tx.sourceType === "card" ? " card" : ""}`;
  return (
    <Row icon={c.icon} tone={c.tone} title={title} sub={`${sub} · ${fmtDate(tx.date)}`} onClick={() => openTxn(tx.kind, tx)}
      value={(inc ? "+" : tr ? "" : "−") + money(tx.amount).replace("−", "")} valueTone={inc ? "pos" : tr ? "muted" : undefined} />
  );
}

/* ───────────── transactions ───────────── */
function TransactionsView() {
  const { data, openTxn, txFilter, setTxFilter } = useApp();
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  const mk = txFilter.month;
  const cat = txFilter.cat;
  const s = monthStats(data, mk);
  const ql = q.trim().toLowerCase();
  const shown = data.transactions.filter((t) => (t.date || "").slice(0, 7) === mk)
    .filter((t) => kind === "all" || (kind === "in" ? t.kind === "income" : kind === "out" ? t.kind === "expense" : t.kind === "transfer"))
    .filter((t) => !cat || t.category === cat)
    .filter((t) => !ql || [t.note, t.sourceName, t.toName, catOf(data, t.category, t.kind).name, String(t.amount)].some((x) => (x || "").toLowerCase().includes(ql)))
    .slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const groups = []; shown.forEach((tx) => { const g = groups[groups.length - 1]; if (g && g.date === tx.date) g.items.push(tx); else groups.push({ date: tx.date, items: [tx] }); });
  const catName = cat ? catOf(data, cat, "expense").name : "";
  return (
    <div className="stack">
      <div className="tabs-bar">
        <MonthSwitch value={mk} onChange={(m) => setTxFilter((f) => ({ ...f, month: m }))} />
        <Btn variant="primary" icon="plus" onClick={() => openTxn("expense")}>Add transaction</Btn>
      </div>
      <div className="stats">
        <Stat icon="out" chipTone="rose" label="Spent" value={money(s.spent)} sub="Excludes transfers and investments" />
        <Stat icon="in" chipTone="green" label="Money in" value={money(s.income)} tone="pos" />
        <Stat icon="trend" chipTone="blue" label="Saved" value={(s.income - s.spent >= 0 ? "" : "−") + money(Math.abs(s.income - s.spent))} tone={s.income - s.spent < 0 ? "neg" : "pos"} />
      </div>
      <div className="filter-bar">
        <div className="search"><Icon name="search" size={16} /><input aria-label="Search transactions" placeholder="Search notes, amounts, accounts" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Seg label="Filter" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "out", label: "Out" }, { value: "in", label: "In" }, { value: "transfer", label: "Transfers" }]} />
        {cat && <span className="tag">{catName}<button type="button" aria-label="Clear category filter" onClick={() => setTxFilter((f) => ({ ...f, cat: "" }))}><Icon name="x" size={13} /></button></span>}
      </div>
      {groups.length === 0 ? (
        <Panel><Empty icon="receipt" title={data.transactions.length ? "Nothing here" : "No transactions yet"} text={data.transactions.length ? "No transactions match for this month." : "Each entry moves the real balance of the account or card you pick."} action={<Btn icon="plus" onClick={() => openTxn("expense")}>Add transaction</Btn>} /></Panel>
      ) : groups.map((g) => {
        const dayOut = g.items.filter((t) => isSpend(data, t)).reduce((x, t) => x + num(t.amount), 0);
        return (
          <Panel key={g.date} title={g.date === todayISO() ? "Today" : fmtDate(g.date, { weekday: "short", day: "numeric", month: "long" })} action={dayOut > 0 && <span className="day-total num">−{money(dayOut)}</span>} flush>
            <div className="list">{g.items.map((tx) => <TxnRow key={tx.id} tx={tx} />)}</div>
          </Panel>
        );
      })}
      {groups.length > 0 && <p className="footnote">Tap an entry to edit or delete it. Deleting reverses its effect on the balance.</p>}
    </div>
  );
}

/* ───────────── spending ───────────── */
function SpendingView() {
  const { data, go, openSheet, closeSheet } = useApp();
  const [mk, setMk] = useState(monthKey());
  const s = monthStats(data, mk), p = monthStats(data, shiftMonth(mk, -1));
  const isCur = mk === monthKey();
  const [y, m] = mk.split("-").map(Number);
  const days = isCur ? new Date().getDate() : daysInMonth(y, m - 1);
  const budgets = data.budgets || {};
  const totalBudget = Object.values(budgets).reduce((a, b) => a + num(b), 0);
  const cats = allCats(data).filter((c) => c.kind === "expense" && !c.nonSpend);
  const rows = cats.map((c) => ({ c, v: s.byCat[c.id] || 0, b: num(budgets[c.id]) })).filter((r) => r.v > 0 || r.b > 0).sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.v, r.b)));
  const diff = p.spent > 0 ? ((s.spent - p.spent) / p.spent) * 100 : null;
  const dim = daysInMonth(y, m - 1);
  const daily = Array.from({ length: dim }, (_, i) => s.byDay[`${mk}-${pad(i + 1)}`] || 0);
  const dmax = Math.max(1, ...daily);
  const W = 320, H = 110, bw = W / dim;
  const peak = daily.indexOf(Math.max(...daily));
  return (
    <div className="stack">
      <div className="tabs-bar">
        <MonthSwitch value={mk} onChange={setMk} />
        <Btn icon="target" onClick={() => openSheet(<BudgetSheet onClose={closeSheet} />)}>{totalBudget > 0 ? "Edit budgets" : "Set budgets"}</Btn>
      </div>
      <div className="stats">
        <Stat icon="out" chipTone="rose" label="Spent" value={money(s.spent)} sub={diff === null ? "No data for last month" : `${diff >= 0 ? "Up" : "Down"} ${Math.abs(diff).toFixed(0)}% on ${monthLabel(shiftMonth(mk, -1), { month: "long" })}`} />
        <Stat icon="calendar" chipTone="amber" label="Daily average" value={money(s.spent / Math.max(1, days))} sub={isCur ? `Over ${plural(days, "day")} so far` : `Over ${days} days`} />
        <Stat icon="in" chipTone="green" label="Money in" value={money(s.income)} />
        <Stat icon="target" chipTone="blue" label="Budget" value={totalBudget ? money(totalBudget - s.spent) : "—"} tone={totalBudget && s.spent > totalBudget ? "neg" : undefined} sub={totalBudget ? (s.spent > totalBudget ? "Over budget" : "Left to spend") : "No budget set"} />
      </div>
      <Panel title="Day by day">
        <svg viewBox={`0 0 ${W} ${H + 18}`} className="chart" role="img" aria-label={`Daily spending in ${monthLabel(mk)}. Highest: ${money(daily[peak])} on day ${peak + 1}.`}>
          <line x1="0" x2={W} y1={H} y2={H} className="axis" />
          {daily.map((v, i) => { const h = v > 0 ? Math.max(2, (v / dmax) * (H - 16)) : 0; return <rect key={i} x={i * bw + bw * 0.18} y={H - h} width={bw * 0.64} height={h} rx="2" className={i === peak && v > 0 ? "bar-now" : "bar-day"} />; })}
          {daily[peak] > 0 && <text x={Math.min(W - 30, Math.max(30, peak * bw + bw / 2))} y={Math.max(10, H - (daily[peak] / dmax) * (H - 16) - 4)} textAnchor="middle" className="chart-val">{compact(daily[peak])}</text>}
          {[1, 10, 20, dim].map((d) => <text key={d} x={(d - 1) * bw + bw / 2} y={H + 14} textAnchor="middle" className="chart-lbl">{d}</text>)}
        </svg>
      </Panel>
      <Panel title="By category" flush>
        {rows.length === 0 ? <Empty icon="target" title="Nothing spent" text={`No spending recorded in ${monthLabel(mk)}.`} /> : (
          <div className="list">
            {rows.map(({ c, v, b }) => (
              <Row key={c.id} icon={c.icon} tone={c.tone} title={c.name} onClick={() => go("tx", { month: mk, cat: c.id })}
                badges={b > 0 && v > b ? <Badge tone="neg">Over by {money(v - b)}</Badge> : null}
                sub={b > 0 ? `${money(v)} of ${money(b)}` : `${s.spent ? Math.round((v / s.spent) * 100) : 0}% of spending`} value={money(v)}>
                <Bar value={b > 0 ? (v / b) * 100 : (v / max) * 100} tone={b > 0 ? (v > b ? "neg" : v > b * 0.85 ? "warn" : "pos") : "blue"} />
              </Row>
            ))}
          </div>
        )}
      </Panel>
      <p className="footnote">Card bill payments, transfers and investments aren't counted as spending. The purchase itself was counted when you spent it.</p>
    </div>
  );
}
function BudgetSheet({ onClose }) {
  const { data, actions } = useApp();
  const cats = allCats(data).filter((c) => c.kind === "expense" && !c.nonSpend);
  const [b, setB] = useState(() => { const o = {}; cats.forEach((c) => { o[c.id] = data.budgets[c.id] ? String(data.budgets[c.id]) : ""; }); return o; });
  const s = monthStats(data, monthKey());
  const total = Object.values(b).reduce((x, y) => x + num(y), 0);
  const save = () => { actions.setData((d) => { d.budgets = {}; Object.entries(b).forEach(([k, v]) => { if (num(v) > 0) d.budgets[k] = num(v); }); }, "Budgets saved"); onClose(); };
  return (
    <Sheet title="Monthly budgets" onClose={onClose} footer={<><span className="foot-left foot-note num">Total {money(total)}</span><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={save}>Save budgets</Btn></>}>
      <p className="muted-p">Set a monthly limit for the categories you want to watch. Leave the rest blank.</p>
      <div className="budget-list">
        {cats.map((c) => (
          <div key={c.id} className="budget-row">
            <Chip tone={c.tone} icon={c.icon} size={34} />
            <label htmlFor={"b-" + c.id}><span>{c.name}</span>{s.byCat[c.id] ? <span className="field-hint">{money(s.byCat[c.id])} so far</span> : null}</label>
            <MoneyInput id={"b-" + c.id} value={b[c.id]} placeholder="No limit" onChange={(v) => setB((p) => ({ ...p, [c.id]: v }))} />
          </div>
        ))}
      </div>
    </Sheet>
  );
}

/* ───────────── section helpers ───────────── */
function SectionBar({ children, action }) { return <div className="section-bar"><div className="stats">{children}</div>{action && <div className="section-action">{action}</div>}</div>; }
function AddBtn({ onClick, children }) { return <Btn variant="primary" icon="plus" onClick={onClick}>{children}</Btn>; }

/* ───────────── accounts ───────────── */
function AccountsView() {
  const { data, totals: t, openForm, actions, openTxn, openSheet, closeSheet } = useApp();
  const add = () => openForm("Add bank account", SCHEMA.account, null, (v) => actions.upsert("accounts", { ...v, kind: "bank" }, null, "Account added"), "Add account");
  const edit = (a) => openForm(isCash(a) ? "Edit cash in hand" : "Edit bank account", SCHEMA.account, a, (v) => actions.upsert("accounts", { ...v, id: a.id }, null, "Account updated"));
  const check = (a) => openSheet(<BalanceSheet accId={a.id} onClose={closeSheet} />);
  const cash = cashAcc(data);
  const flagged = data.accounts.filter((a) => a.flag).length;
  const ordered = [...data.accounts].sort((a, b) => (isCash(a) ? 1 : 0) - (isCash(b) ? 1 : 0));
  return (
    <div className="stack">
      <SectionBar action={<div className="btn-row">{!cash && <Btn icon="cash" onClick={() => openSheet(<CashSheet onClose={closeSheet} />)}>Track cash in hand</Btn>}<AddBtn onClick={add}>Add account</AddBtn></div>}>
        <Stat icon="bank" chipTone="blue" label="In banks" value={money(t.totalInBanks)} sub={plural(data.accounts.filter((a) => !isCash(a)).length, "account")} />
        {cash && <Stat icon="cash" chipTone="green" label="Cash in hand" value={money(t.totalCash)} sub={cash.lastMatch ? `Counted ${fmtDate(cash.lastMatch)}` : "Not counted yet"} />}
        <Stat icon="flag" chipTone={flagged ? "amber" : "slate"} label="Don't match" value={flagged ? plural(flagged, "account") : "None"} tone={flagged ? "warn" : undefined} sub={flagged ? "Check and resolve below" : "Check balances now and then"} />
      </SectionBar>
      <Panel flush>
        {data.accounts.length === 0 ? <Empty icon="bank" title="No bank accounts yet" text="Add a savings or current account with today's balance." action={<AddBtn onClick={add}>Add account</AddBtn>} /> : (
          <div className="list">
            {ordered.map((a) => {
              const left = a.flag ? flagLeft(data, a) : 0;
              const sub = a.flag ? `${diffText(left, a)} (checked ${fmtDate(a.flag.on)})`
                : a.lastMatch ? `${isCash(a) ? "Counted" : "Matched your bank"} on ${fmtDate(a.lastMatch)}` : isCash(a) ? "Cash in your wallet" : "Not checked against your bank yet";
              return (
                <Row key={a.id} icon={accIcon(a)} tone={isCash(a) ? "green" : "blue"} title={a.name} sub={sub}
                  badges={a.flag ? <Badge tone="warn">Off by {money(Math.abs(left))}</Badge> : a.lastMatch && daysBetween(parseISO(a.lastMatch), startOfToday()) <= 7 ? <Badge tone="pos">Matches</Badge> : null}
                  value={money(a.balance)} valueTone={num(a.balance) < 0 ? "neg" : undefined}
                  actions={<>
                    <Btn size="sm" variant="soft" icon={a.flag ? "flag" : "scale"} onClick={() => check(a)}>{a.flag ? "Resolve" : isCash(a) ? "Count cash" : "Check balance"}</Btn>
                    <Btn size="sm" icon="flow" onClick={() => openTxn("transfer", null, { src: "account:" + a.id })}>Transfer</Btn>
                    <Btn size="sm" icon="pencil" onClick={() => edit(a)}>Edit</Btn>
                    <IconBtn icon="trash" label={`Delete ${a.name}`} className="subtle" onClick={() => actions.remove("accounts", a.id, "Account deleted")} />
                  </>} />
              );
            })}
          </div>
        )}
      </Panel>
      <p className="footnote">Bank app showing a different number? Tap Check balance and enter what the bank shows. The app works out the difference, so you can flag it and sort it out later, add the entry you missed, or correct the balance.</p>
    </div>
  );
}

/* Compare an account with the real balance; flag, explain or correct the difference */
function BalanceSheet({ accId, onClose }) {
  const { data, actions, openTxn } = useApp();
  const acc = data.accounts.find((a) => a.id === accId);
  const [checking, setChecking] = useState(() => !(acc && acc.flag));
  const [actual, setActual] = useState("");
  const [choice, setChoice] = useState("flag");
  if (!acc) return null;
  const cash = isCash(acc);
  const left = flagLeft(data, acc);
  const missing = (amount, flagId) => openTxn(amount > 0 ? "expense" : "income", null, {
    amount: Math.abs(amount), src: "account:" + acc.id, fixes: flagId, title: "Add the missing entry",
    hint: `${money(Math.abs(amount))} ${cash ? "of cash" : `in ${acc.name}`} isn't explained yet. Add what you ${amount > 0 ? "spent" : "received"}. If it was more than one thing, add one now and resolve again for the rest.`,
  });
  if (acc.flag && !checking) {
    return (
      <Sheet title={`Resolve ${acc.name}`} onClose={onClose} footer={<Btn variant="ghost" onClick={onClose}>Close</Btn>}>
        <div className="form-grid">
          <div className="bal-box warn"><Icon name="flag" size={18} /><div>
            <b>{diffText(left, acc)}</b>
            <span>Checked on {fmtDate(acc.flag.on, { day: "numeric", month: "long" })}: the app showed {money(acc.flag.app)}, {cash ? "you counted" : "the bank showed"} {money(acc.flag.actual)}.{Math.abs(left - acc.flag.diff) >= 0.5 ? ` ${money(Math.abs(acc.flag.diff - left))} explained so far.` : ""}</span>
          </div></div>
          <div className="opt-list">
            <button type="button" className="opt-row" onClick={() => missing(left, acc.flag.id)}><Chip tone="blue" icon="plus" size={36} /><span><b>Add the missing entry</b><span>A spend or income you forgot to log.</span></span><Icon name="chevron" size={18} /></button>
            <button type="button" className="opt-row" onClick={() => { actions.correctBalance(acc.id, left, acc.flag.id); onClose(); }}><Chip tone="slate" icon="sliders" size={36} /><span><b>Correct the balance by {money(Math.abs(left))}</b><span>Not counted as spending or income. Use it when you can't trace the difference.</span></span><Icon name="chevron" size={18} /></button>
            <button type="button" className="opt-row" onClick={() => setChecking(true)}><Chip tone="green" icon="scale" size={36} /><span><b>{cash ? "Count again" : "Check again"}</b><span>Enter the {cash ? "cash you have" : "bank balance"} now.</span></span><Icon name="chevron" size={18} /></button>
            <button type="button" className="opt-row" onClick={() => { actions.dismissFlag(acc.id); onClose(); }}><Chip tone="rose" icon="x" size={36} /><span><b>Remove the flag</b><span>Keep the balance as it is.</span></span><Icon name="chevron" size={18} /></button>
          </div>
        </div>
      </Sheet>
    );
  }
  const has = actual.trim() !== "" && !isNaN(Number(actual));
  const diff = has ? round2(num(acc.balance) - num(actual)) : 0;
  const match = has && Math.abs(diff) < 0.5;
  const submit = () => {
    if (!has) return;
    if (match) { actions.matchBalance(acc.id); onClose(); return; }
    if (choice === "correct") { actions.correctBalance(acc.id, diff, null); onClose(); return; }
    const id = actions.flagBalance(acc.id, actual);
    if (choice === "missing") missing(diff, id); else onClose();
  };
  const label = !has ? (cash ? "Save count" : "Check") : match ? "Mark as matching" : choice === "flag" ? "Flag the difference" : choice === "missing" ? "Next: add the entry" : `Correct by ${money(Math.abs(diff))}`;
  return (
    <Sheet title={cash ? "Count your cash" : `Check ${acc.name}`} onClose={onClose}
      footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" icon="check" disabled={!has} onClick={submit}>{label}</Btn></>}>
      <div className="form-grid" onKeyDown={enterSubmits(submit)}>
        <div className="bal-row"><span>The app shows</span><b className="num">{money(acc.balance)}</b></div>
        <Field label={cash ? "Cash you counted" : `Balance in your ${acc.name} app right now`} htmlFor="bal-actual">
          <MoneyInput id="bal-actual" big value={actual} onChange={setActual} autoFocus />
        </Field>
        {has && (match ? (
          <div className="bal-box pos"><Icon name="check" size={18} /><div><b>It matches.</b><span>{cash ? "Your cash" : acc.name} and the app agree.</span></div></div>
        ) : (
          <>
            <div className="bal-box warn"><Icon name="alert" size={18} /><div><b>{diffText(diff, acc)}.</b><span>{diff > 0 ? "Usually a spend you haven't logged yet." : "Usually money received that you haven't logged, like a refund or interest."}</span></div></div>
            <div className="opt-list" role="radiogroup" aria-label="What to do with the difference">
              {[
                { v: "flag", icon: "flag", tone: "amber", t: "Flag it for later", d: "Marks the account as off, so you can work it out when you have time." },
                { v: "missing", icon: "plus", tone: "blue", t: "Add the missing entry", d: "Log the spend or income you forgot." },
                { v: "correct", icon: "sliders", tone: "slate", t: "Correct the balance", d: "Sets the app to match. Not counted as spending or income." },
              ].map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={choice === o.v} className={`opt-row${choice === o.v ? " on" : ""}`} onClick={() => setChoice(o.v)}>
                  <Chip tone={o.tone} icon={o.icon} size={36} /><span><b>{o.t}</b><span>{o.d}</span></span><span className="radio-dot" />
                </button>
              ))}
            </div>
          </>
        ))}
      </div>
    </Sheet>
  );
}

/* Cash in hand: the wallet as an account, with the common moves one tap away */
function CashSheet({ onClose }) {
  const { data, actions, openTxn, openSheet, closeSheet } = useApp();
  const cash = cashAcc(data);
  const [start, setStart] = useState("");
  if (!cash) {
    const create = () => actions.upsert("accounts", { name: "Cash in hand", kind: "cash", balance: num(start), lastMatch: todayISO() }, null, "Cash in hand added");
    return (
      <Sheet title="Cash in hand" onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" icon="check" onClick={create}>Start tracking cash</Btn></>}>
        <div className="form-grid" onKeyDown={enterSubmits(create)}>
          <p className="muted-p">Track the cash in your wallet like an account. Cash spends come off it, ATM withdrawals add to it, and you can count it now and then to see if anything went unlogged.</p>
          <Field label="Cash you have right now" htmlFor="cash-start"><MoneyInput id="cash-start" big value={start} onChange={setStart} autoFocus /></Field>
        </div>
      </Sheet>
    );
  }
  const bank = data.accounts.find((a) => !isCash(a));
  const src = "account:" + cash.id, bankKey = bank ? "account:" + bank.id : "";
  const recent = data.transactions.filter((t) => effectOn(t, cash.id) !== 0).slice(0, 5);
  const moves = [
    { icon: "bank", tone: "blue", label: "Withdraw from bank", on: () => openTxn("transfer", null, { kind: "transfer", src: bankKey, to: src, title: "Withdraw cash", note: "ATM withdrawal" }), off: !bank },
    { icon: "out", tone: "rose", label: "Spent cash", on: () => openTxn("expense", null, { kind: "expense", src, title: "Spent cash" }) },
    { icon: "in", tone: "green", label: "Got cash", on: () => openTxn("income", null, { kind: "income", src, title: "Got cash" }) },
    { icon: "flow", tone: "violet", label: "Deposit to bank", on: () => openTxn("transfer", null, { kind: "transfer", src, to: bankKey, title: "Deposit cash" }), off: !bank },
  ];
  const left = flagLeft(data, cash);
  return (
    <Sheet title="Cash in hand" onClose={onClose}>
      <div className="form-grid">
        <div className="cash-hero">
          <span>In your wallet</span>
          <b className="num">{money(cash.balance)}</b>
          <span className={cash.flag ? "t-warn" : ""}>{cash.flag ? `${diffText(left, cash)}` : cash.lastMatch ? `Last counted ${fmtDate(cash.lastMatch, { day: "numeric", month: "long" })}` : "Not counted yet"}</span>
        </div>
        <div className="cash-moves">
          {moves.map((m) => <button key={m.label} type="button" className="quick-btn" disabled={m.off} onClick={m.on}><Chip tone={m.tone} icon={m.icon} size={42} /><span>{m.label}</span></button>)}
        </div>
        <Btn icon={cash.flag ? "flag" : "scale"} onClick={() => openSheet(<BalanceSheet accId={cash.id} onClose={closeSheet} />)}>{cash.flag ? "Resolve the difference" : "Count your cash"}</Btn>
        {recent.length > 0 && <div><h4 className="sub-h">Recent cash</h4><div className="list list-tight">{recent.map((tx) => <TxnRow key={tx.id} tx={tx} />)}</div></div>}
      </div>
    </Sheet>
  );
}

/* Settings: reminders to log transactions (Android and desktop) */
function RemindersBlock() {
  const { rem, setRem, enableReminders, showToast, data } = useApp();
  const b = remBridge();
  const dk = window.LedgerDesktop;
  const [startup, setStartup] = useState(null);
  useEffect(() => { if (dk && dk.getStartup) Promise.resolve(dk.getStartup()).then((v) => setStartup(!!v)).catch(() => {}); }, []);
  if (!b) return (
    <div className="settings-block"><h4 className="block-h">Reminders</h4><p className="field-hint">Reminders to log your transactions work in the Android and desktop apps.</p></div>
  );
  const upd = (patch) => setRem((r) => ({ ...r, ...patch }));
  const toggle = async (field, on) => { if (on) await enableReminders(field); else upd({ [field]: false }); };
  const next = planReminders(rem, lastEntryAt(data))[0];
  const test = async () => {
    const ok = await enableReminders(rem.on ? "on" : rem.weekly ? "weekly" : "on");
    if (!ok) return;
    try { await b.testNotify("Update The Ledger", "This is how reminders look. Tap one to add an entry."); showToast("Test reminder sent"); } catch (e) { showToast("Couldn't send a test reminder."); }
  };
  return (
    <div className="settings-block">
      <h4 className="block-h">Reminders</h4>
      <label className="switch-row">
        <span><b>Remind me to log transactions</b><span className="field-hint">Every day at the times below. Tap a reminder to add an entry.</span></span>
        <input type="checkbox" className="switch" checked={rem.on} onChange={(e) => toggle("on", e.target.checked)} />
      </label>
      {rem.on && (
        <>
          <div className="time-list">
            {rem.times.map((tm, i) => (
              <div key={i} className="time-row">
                <input type="time" className="input" aria-label={`Reminder ${i + 1}`} value={tm} onChange={(e) => upd({ times: rem.times.map((x, j) => (j === i ? e.target.value : x)) })} />
                {rem.times.length > 1 && <IconBtn icon="x" label="Remove this time" className="subtle" onClick={() => upd({ times: rem.times.filter((_, j) => j !== i) })} />}
              </div>
            ))}
            {rem.times.length < 5 && <Btn size="sm" icon="plus" onClick={() => upd({ times: [...rem.times, "20:00"] })}>Add a time</Btn>}
          </div>
          <label className="switch-row">
            <span><b>Skip if I've just logged something</b><span className="field-hint">No reminder if you added an entry in the 2 hours before it.</span></span>
            <input type="checkbox" className="switch" checked={rem.skipRecent} onChange={(e) => upd({ skipRecent: e.target.checked })} />
          </label>
        </>
      )}
      <label className="switch-row">
        <span><b>Weekly balance check</b><span className="field-hint">Sundays at 8 PM: compare your bank apps and cash with the app.</span></span>
        <input type="checkbox" className="switch" checked={rem.weekly} onChange={(e) => toggle("weekly", e.target.checked)} />
      </label>
      {PLATFORM === "desktop" && startup !== null && (
        <label className="switch-row">
          <span><b>Start with my computer</b><span className="field-hint">Opens quietly in the tray, so reminders arrive even when the window is closed.</span></span>
          <input type="checkbox" className="switch" checked={startup} onChange={(e) => { const v = e.target.checked; setStartup(v); Promise.resolve(dk.setStartup(v)).catch(() => {}); }} />
        </label>
      )}
      {(rem.on || rem.weekly) && next && <span className="field-hint">Next reminder: {new Date(next.at).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" })}.</span>}
      <div className="btn-row"><Btn size="sm" icon="bell" onClick={test}>Send a test reminder</Btn></div>
    </div>
  );
}

/* ───────────── cards ───────────── */
function CardsView() {
  const { data, totals: t, openSheet, closeSheet, actions } = useApp();
  const add = () => openSheet(<CardSheet onClose={closeSheet} />);
  return (
    <div className="stack">
      <SectionBar action={<AddBtn onClick={add}>Add card</AddBtn>}>
        <Stat icon="card" chipTone="rose" label="Bills to pay" value={money(t.totalBilled)} sub="On your latest statements" />
        <Stat icon="receipt" chipTone="amber" label="Total owed" value={money(t.totalCardOwed)} sub="Bills plus spends since" />
        <Stat icon="pie" chipTone="blue" label="Utilisation" value={t.totalCardLimit ? `${t.utilization.toFixed(0)}%` : "—"} tone={t.utilization > 30 ? "warn" : undefined} sub={`of ${compact(t.totalCardLimit)} limit`} />
      </SectionBar>
      <Panel flush>
        {data.cards.length === 0 ? <Empty icon="card" title="No credit cards yet" text="Add a card with its bill date, due date, and what you owe." action={<AddBtn onClick={add}>Add card</AddBtn>} /> : (
          <div className="list">
            {data.cards.map((c) => {
              const st = cardStatus(c); const owed = cardOwed(c);
              const u = num(c.limit) > 0 ? (owed / num(c.limit)) * 100 : 0;
              let sub;
              if (st.needsSetup) sub = "Add the bill generation day and due day so this card tracks its billing cycle.";
              else if (st.open) sub = <>Bill of <b className="num">{money(c.billed)}</b> due {fmtD(st.due, { day: "numeric", month: "long" })}</>;
              else sub = <>{st.paid ? "Paid. " : ""}Next bill on {fmtD(st.next, { day: "numeric", month: "long" })}</>;
              return (
                <Row key={c.id} icon="card" tone="rose" title={c.name} badges={<Badge tone={st.tone}>{st.label}</Badge>} sub={sub}
                  value={money(owed)} valueSub="owed"
                  actions={<>
                    {owed > 0 && <Btn size="sm" variant="soft" icon="check" onClick={() => openSheet(<PayCardSheet card={c} onClose={closeSheet} />)}>Pay</Btn>}
                    <Btn size="sm" icon="pencil" onClick={() => openSheet(<CardSheet card={c} onClose={closeSheet} />)}>{st.needsSetup ? "Set up" : "Edit"}</Btn>
                    <IconBtn icon="trash" label={`Delete ${c.name}`} className="subtle" onClick={() => actions.remove("cards", c.id, "Card deleted")} />
                  </>}>
                  {!st.needsSetup && (
                    <div className="cycle-line">
                      <span><i className="dot bg-rose" />Bill <b className="num">{money(Math.max(0, num(c.billed)))}</b></span>
                      <span><i className="dot bg-amber" />Since {fmtD(st.stmt)} <b className="num">{money(num(c.unbilled))}</b></span>
                      <span className="muted">{u.toFixed(0)}% of {compact(c.limit)}</span>
                    </div>
                  )}
                  <Bar value={u} tone={u > 60 ? "neg" : u > 30 ? "warn" : "pos"} />
                </Row>
              );
            })}
          </div>
        )}
      </Panel>
      <p className="footnote">On each bill date, what you've spent since the last bill becomes the new bill, with its due date. Paying clears the bill first, and anything extra comes off unbilled spends.</p>
    </div>
  );
}

/* ───────────── EMIs ───────────── */
function EmisView() {
  const { data, totals: t, openForm, openAction, actions } = useApp();
  const mk = monthKey();
  const add = () => openForm("Add EMI", SCHEMA.emi, null, (v) => actions.upsert("emis", v, { monthsPaid: 0 }, "EMI added"), "Add EMI");
  const edit = (e) => openForm("Edit EMI", SCHEMA.emi, e, (v) => actions.upsert("emis", { ...v, id: e.id }, null, "EMI updated"));
  const pay = (e) => openAction({ title: `Pay ${e.name} EMI`, desc: `This counts down one month (${plural(num(e.remainingMonths), "month")} left now).`, amount: num(e.monthlyAmount), confirmLabel: "Mark as paid", onConfirm: (acc) => actions.payEmi(e.id, acc) });
  return (
    <div className="stack">
      <SectionBar action={<AddBtn onClick={add}>Add EMI</AddBtn>}>
        <Stat icon="calendar" chipTone="amber" label="Every month" value={money(t.totalEMIMonthly)} sub={t.emiRatio !== null ? `${t.emiRatio.toFixed(0)}% of income` : "Add income for the ratio"} tone={t.emiRatio > 40 ? "neg" : t.emiRatio > 30 ? "warn" : undefined} />
        <Stat icon="receipt" chipTone="rose" label="Left to pay" value={money(t.totalEMIOutstanding)} sub="Across all EMIs" />
      </SectionBar>
      <Panel flush>
        {data.emis.length === 0 ? <Empty icon="calendar" title="No EMIs" text="Add loans or no-cost EMIs you're paying off each month." action={<AddBtn onClick={add}>Add EMI</AddBtn>} /> : (
          <div className="list">
            {data.emis.map((e) => {
              const paid = num(e.monthsPaid), left = num(e.remainingMonths), done = left === 0, paidNow = e.lastPaidMonth === mk;
              return (
                <Row key={e.id} icon="calendar" tone="amber" title={e.name} muted={done}
                  badges={done ? <Badge tone="pos">Paid off</Badge> : paidNow ? <Badge tone="pos">Paid for {monthLabel(mk, { month: "short" })}</Badge> : e.dueDay ? <Badge tone="muted">Due on the {ordinal(num(e.dueDay))}</Badge> : null}
                  sub={done ? `${plural(paid, "instalment")} paid` : `${plural(left, "month")} left${paid ? `, ${paid} paid` : ""}`}
                  value={money(e.monthlyAmount)} valueSub="a month"
                  actions={<>
                    {!done && <Btn size="sm" variant="soft" icon="check" onClick={() => pay(e)}>Mark paid</Btn>}
                    <Btn size="sm" icon="pencil" onClick={() => edit(e)}>Edit</Btn>
                    <IconBtn icon="trash" label={`Delete ${e.name}`} className="subtle" onClick={() => actions.remove("emis", e.id, "EMI deleted")} />
                  </>}>
                  {paid + left > 0 && <Bar value={(paid / (paid + left)) * 100} tone="warn" />}
                </Row>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}

/* ───────────── lending ───────────── */
const LEND_META = {
  lent: { icon: "out", tone: "violet", label: "You lent", action: "Mark received", dir: "in" },
  borrowed: { icon: "in", tone: "amber", label: "You borrowed", action: "Mark repaid", dir: "out" },
  reimbursement: { icon: "briefcase", tone: "sky", label: "Reimbursement due", action: "Mark received", dir: "in" },
};
function LendingView() {
  const { data, totals: t, openForm, openAction, actions } = useApp();
  const add = () => openForm("Add entry", SCHEMA.lending, null, (v) => actions.upsert("lending", v, { status: "pending", date: todayISO() }, "Entry added"), "Add entry");
  const edit = (l) => openForm("Edit entry", SCHEMA.lending, l, (v) => actions.upsert("lending", { ...v, id: l.id }, null, "Entry updated"));
  const settle = (l) => { const m = LEND_META[l.type] || LEND_META.lent; openAction({ title: `${m.action}: ${l.person}`, desc: "The entry moves to history once it's settled.", amount: num(l.amount), direction: m.dir, confirmLabel: m.action, onConfirm: (acc) => actions.settle(l.id, acc) }); };
  const active = data.lending.filter((l) => (l.status || "pending") === "pending");
  const history = data.lending.filter((l) => l.status === "settled");
  return (
    <div className="stack">
      <SectionBar action={<AddBtn onClick={add}>Add entry</AddBtn>}>
        <Stat icon="in" chipTone="violet" label="Owed to you" value={money(t.totalLent)} sub={t.totalReimb ? `${compact(t.totalReimb)} in reimbursements` : "Friends and family"} />
        <Stat icon="out" chipTone="amber" label="You owe" value={money(t.totalBorrowed)} tone={t.totalBorrowed > 0 ? "warn" : undefined} />
      </SectionBar>
      <Panel title="Open" flush>
        {active.length === 0 ? <Empty icon="users" title="All square" text="Track money you've lent, borrowed, or are waiting on from work." action={<AddBtn onClick={add}>Add entry</AddBtn>} /> : (
          <div className="list">
            {active.map((l) => { const m = LEND_META[l.type] || LEND_META.lent; return (
              <Row key={l.id} icon={m.icon} tone={m.tone} title={l.person} sub={l.note ? `${m.label}: ${l.note}` : m.label} value={money(l.amount)} valueTone={l.type === "borrowed" ? "warn" : undefined}
                actions={<><Btn size="sm" variant="soft" icon="check" onClick={() => settle(l)}>{m.action}</Btn><Btn size="sm" icon="pencil" onClick={() => edit(l)}>Edit</Btn><IconBtn icon="trash" label="Delete entry" className="subtle" onClick={() => actions.remove("lending", l.id, "Entry deleted")} /></>} />); })}
          </div>
        )}
      </Panel>
      {history.length > 0 && (
        <Panel title="History" flush>
          <div className="list">
            {history.map((l) => { const m = LEND_META[l.type] || LEND_META.lent; return (
              <Row key={l.id} muted icon="check" tone="slate" title={l.person} sub={`${m.label}${l.note ? " (" + l.note + ")" : ""}, settled ${fmtDate(l.settledDate)}`} value={money(l.amount)}
                actions={<IconBtn icon="trash" label="Delete entry" className="subtle" onClick={() => actions.remove("lending", l.id, "Entry deleted")} />} />); })}
          </div>
        </Panel>
      )}
    </div>
  );
}

/* ───────────── investments ───────────── */
function InvestmentsView() {
  const { data, totals: t, openForm, openAction, openSheet, closeSheet, actions, navBusy, online } = useApp();
  const [kind, setKind] = useState("mf");
  const inv = data.investments; const mk = monthKey();
  const gain = t.totalMFValue - t.totalMFInvested;
  const cfg = {
    epf: { path: "investments.epf", schema: SCHEMA.epf, noun: "EPF account", extra: { contributionsCount: 0, lastContributionMonth: "" } },
    fd: { path: "investments.fds", schema: SCHEMA.fd, noun: "deposit" },
    other: { path: "investments.others", schema: SCHEMA.other, noun: "investment" },
    mf: { noun: "fund" },
  }[kind];
  const add = () => kind === "mf" ? openSheet(<FundSheet onClose={closeSheet} />) : openForm(`Add ${cfg.noun}`, cfg.schema, null, (v) => actions.upsert(cfg.path, v, cfg.extra, "Added"), `Add ${cfg.noun}`);
  const edit = (item) => kind === "mf" ? openSheet(<FundSheet fund={item} onClose={closeSheet} />) : openForm(`Edit ${cfg.noun}`, cfg.schema, item, (v) => actions.upsert(cfg.path, { ...v, id: item.id }, null, "Saved"));
  const del = (id) => actions.remove(kind === "mf" ? "investments.mutualFunds" : cfg.path, id, "Deleted");
  const rowActions = (item, extra) => <>{extra}<Btn size="sm" icon="pencil" onClick={() => edit(item)}>Edit</Btn><IconBtn icon="trash" label="Delete" className="subtle" onClick={() => del(item.id)} /></>;
  let list, items;
  if (kind === "mf") {
    items = inv.mutualFunds;
    list = items.map((m) => {
      const s = mfStats(m); const g = s.invested > 0 && s.value > 0 ? ((s.value - s.invested) / s.invested) * 100 : null;
      const doneThisMonth = m.lastContributionMonth === mk;
      const sip = num(m.monthlySip) ? `${money(m.monthlySip)} SIP${m.sipDay ? ` on the ${ordinal(num(m.sipDay))}` : ""}, ` : "";
      const sub = s.live ? `${sip}${s.units.toLocaleString("en-IN", { maximumFractionDigits: 3 })} units × ${navFmt(s.nav)} (${fmtDate(s.navDate)})` : `${sip}${money(m.investedSoFar)} invested`;
      return (
        <Row key={m.id} icon="pie" tone="teal" title={m.name}
          badges={<>{s.live && <Badge tone="pos">Live NAV</Badge>}{s.live && m.unitsEstimated && <Badge tone="warn">Units estimated</Badge>}{!m.scheme && <Badge tone="muted">Manual value</Badge>}{doneThisMonth && <Badge tone="muted">SIP done</Badge>}</>}
          sub={sub} value={money(s.value)} valueSub={g !== null ? <span className={g >= 0 ? "t-pos" : "t-neg"}>{g >= 0 ? "+" : ""}{g.toFixed(1)}%</span> : undefined}
          actions={rowActions(m, num(m.monthlySip) > 0 && !doneThisMonth && (
            <Btn size="sm" variant="soft" icon="check" onClick={() => openAction({ title: `Pay ${m.name} SIP`, desc: s.live ? "Adds this month's SIP to the amount invested and buys units at the latest NAV." : "Adds this month's SIP to the amount invested.", amount: num(m.monthlySip), confirmLabel: "Mark SIP paid", onConfirm: (acc) => actions.sip(m.id, acc) })}>Mark SIP paid</Btn>))}>
          {m.scheme && <div className="scheme-name">{m.scheme.name}</div>}
        </Row>
      );
    });
  } else if (kind === "epf") {
    items = inv.epf;
    list = items.map((e) => { const done = e.lastContributionMonth === mk; return (
      <Row key={e.id} icon="briefcase" tone="teal" title={e.name} badges={done && <Badge tone="pos">Added this month</Badge>} sub={`${money(e.monthlyContribution)} a month${e.rate ? `, ${e.rate}% a year` : ""}`} value={money(e.balance)}
        actions={rowActions(e, !done && <Btn size="sm" variant="soft" icon="check" onClick={() => actions.epf(e.id)}>Add this month</Btn>)} />); });
  } else if (kind === "fd") {
    items = inv.fds;
    list = items.map((f) => { const mat = fdMaturity(f); return <Row key={f.id} icon="lock" tone="teal" title={f.name} sub={`${f.rate}% a year${f.tenureMonths ? ` for ${plural(num(f.tenureMonths), "month")}` : ""}${mat ? `, about ${money(mat)} at maturity` : ""}`} value={money(f.principal)} actions={rowActions(f)} />; });
  } else {
    items = inv.others;
    list = items.map((o) => <Row key={o.id} icon="gem" tone="teal" title={o.name} sub={o.note || undefined} value={money(o.amount)} actions={rowActions(o)} />);
  }
  const counts = { mf: inv.mutualFunds.length, epf: inv.epf.length, fd: inv.fds.length, other: inv.others.length };
  const linked = inv.mutualFunds.filter((m) => m.scheme);
  const estimated = linked.filter((m) => m.unitsEstimated).length;
  const emptyText = { mf: "Add each fund and link it to its scheme for live NAVs.", epf: "EPF comes out of salary before it reaches your bank, so adding a month only grows the balance.", fd: "Add fixed deposits with their rate, and tenure for a maturity estimate.", other: "Stocks, gold, PPF, NPS: anything else with a value you track." }[kind];
  return (
    <div className="stack">
      <SectionBar>
        <Stat icon="pie" chipTone="teal" label="Total invested value" value={money(t.totalInvestments)} sub="Funds at live NAV where linked" />
        <Stat icon="trend" chipTone="green" label="Mutual funds" value={money(t.totalMFValue)} sub={t.totalMFInvested ? <span>{gain >= 0 ? "Up " : "Down "}<span className={gain >= 0 ? "t-pos" : "t-neg"}>{money(Math.abs(gain))}</span> on {compact(t.totalMFInvested)}</span> : "No funds yet"} />
        <Stat icon="briefcase" chipTone="sky" label="EPF balance" value={money(t.totalEpf)} sub={t.totalEpfMonthly ? `+${money(t.totalEpfMonthly)} a month` : "No EPF yet"} />
        <Stat icon="calendar" chipTone="amber" label="SIPs each month" value={money(t.totalMonthlySip)} />
      </SectionBar>
      <div className="tabs-bar">
        <Seg label="Investment type" value={kind} onChange={setKind} options={[
          { value: "mf", label: `Funds${counts.mf ? ` (${counts.mf})` : ""}` }, { value: "epf", label: `EPF${counts.epf ? ` (${counts.epf})` : ""}` },
          { value: "fd", label: `FDs${counts.fd ? ` (${counts.fd})` : ""}` }, { value: "other", label: `Other${counts.other ? ` (${counts.other})` : ""}` }]} />
        <AddBtn onClick={add}>Add {cfg.noun}</AddBtn>
      </div>
      {kind === "mf" && counts.mf > 0 && (
        <div className="nav-status">
          <Chip tone={linked.length ? "green" : "slate"} icon="pulse" size={36} />
          <div className="nav-status-text">
            <b>{linked.length ? `Live NAV on ${linked.length} of ${plural(counts.mf, "fund")}` : "No funds linked to live NAVs"}</b>
            <span>{data.navUpdatedAt ? `Checked ${new Date(data.navUpdatedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. Refreshes by itself when you're online.` : "Edit a fund and search for its scheme to link it."}</span>
            {estimated > 0 && <span className="est-note"><Icon name="info" size={14} />Units for {plural(estimated, "fund")} are estimated. Edit each fund and enter the exact units from your MF app.</span>}
          </div>
          {linked.length > 0 && <Btn size="sm" icon="refresh" disabled={navBusy || !online} onClick={() => actions.refreshNavs(false)}>{navBusy ? "Updating…" : online ? "Refresh" : "Offline"}</Btn>}
        </div>
      )}
      <Panel flush>
        {items.length === 0 ? <Empty icon={kind === "epf" ? "briefcase" : kind === "fd" ? "lock" : kind === "other" ? "gem" : "pie"} title={`No ${kind === "mf" ? "mutual funds" : kind === "epf" ? "EPF accounts" : kind === "fd" ? "fixed deposits" : "other investments"} yet`} text={emptyText} action={<AddBtn onClick={add}>Add {cfg.noun}</AddBtn>} />
          : <div className="list">{list}</div>}
      </Panel>
    </div>
  );
}

/* ───────────── purchase planner ───────────── */
const EMI_TENURES = [3, 6, 12];
function analysePurchase(c, urgency, t) {
  const buffer = t.monthlyOutgo * t.bufferMonths; const free = t.totalBank - buffer;
  let label, tone; const reasons = [];
  if (t.totalBank <= 0) { label = "Not enough data"; tone = "warn"; reasons.push("Add your bank balances first so this can weigh the numbers."); }
  else if (free <= 0) { label = "Hold off"; tone = "neg"; reasons.push(`Your emergency buffer of ${money(buffer)} isn't fully funded yet, so this would dip into it.`); }
  else if (c > free) { label = urgency === "need" ? "Proceed carefully" : "Not recommended now"; tone = "neg"; reasons.push(`It costs more than the ${money(free)} free above your ${t.bufferMonths}-month buffer.`); if (urgency === "want") reasons.push("It's a want rather than a need, so waiting a few pay cycles costs you little."); }
  else if (c <= free * 0.3) { label = "Good to go"; tone = "pos"; reasons.push(`It's ${((c / free) * 100).toFixed(0)}% of what's free above your buffer.`); }
  else if (c <= free * 0.65) { label = "Proceed with caution"; tone = "warn"; reasons.push(`It uses ${((c / free) * 100).toFixed(0)}% of your free balance above the buffer: comfortable, but noticeable.`); }
  else { label = "Think it over"; tone = "warn"; reasons.push(`It uses most (${((c / free) * 100).toFixed(0)}%) of your free balance above the buffer.`); }
  if (t.emiRatio !== null && t.emiRatio > 40) reasons.push(`EMIs already take ${t.emiRatio.toFixed(0)}% of your monthly income.`);
  if (urgency === "impulse") { reasons.push("It's an impulse buy. Waiting 48 hours before deciding is a good filter."); if (tone === "pos") { tone = "warn"; label = "Sleep on it"; } }
  let timing;
  if (free > 0 && c <= free) timing = { ready: true, text: "You can buy this now without touching your buffer." };
  else {
    const short = c - Math.max(free, 0);
    if (t.monthlySurplus > 0) { const months = Math.max(1, Math.ceil(short / t.monthlySurplus)); const d = new Date(); d.setMonth(d.getMonth() + months); timing = { ready: false, months, text: `Saving your ${money(t.monthlySurplus)} monthly surplus, you'd get there in about ${plural(months, "month")}, around ${d.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}.` }; }
    else if (t.income > 0) timing = { ready: false, text: "Your income doesn't currently outpace your outgoings, so there's no surplus to save toward this. Trimming EMIs or card spend would help first." };
    else timing = { ready: false, text: "Add your monthly income in Settings to see a savings timeline." };
  }
  const cashRatio = free > 0 ? c / free : Infinity;
  const emi = EMI_TENURES.map((m) => { const monthly = c / m; let comfort = null; if (t.income > 0) { const r = (t.totalEMIMonthly + monthly) / t.income; comfort = r <= 0.3 ? "Comfortable" : r <= 0.45 ? "Tight" : "Heavy"; } return { months: m, monthly, comfort }; });
  let rec;
  if (cashRatio <= 0.3) rec = { method: "cash", reason: `Cash covers it with ${(cashRatio * 100).toFixed(0)}% of your free balance, so there's no need to owe anything.` };
  else { const best = emi.find((o) => o.comfort === "Comfortable") || emi.find((o) => o.comfort === "Tight");
    if (best) rec = { method: "emi-" + best.months, reason: `Spreading it over ${best.months} months keeps your total EMI load ${best.comfort === "Comfortable" ? "comfortable" : "manageable, if a little tight"}.` };
    else if (!t.income) rec = { method: "emi-6", reason: "Add your income in Settings for a proper comfort check. Six months is a reasonable middle ground." };
    else rec = { method: "wait", reason: "Neither cash nor any EMI length stays comfortable against your income right now. Waiting and saving is the safer call." }; }
  return { label, tone, reasons, timing, emi, rec, free, buffer };
}
function PlannerView() {
  const { data, totals: t, actions } = useApp();
  const [item, setItem] = useState(""); const [cost, setCost] = useState(""); const [urgency, setUrgency] = useState("want");
  const [res, setRes] = useState(null); const [method, setMethod] = useState(null); const [acc, setAcc] = useState(""); const [err, setErr] = useState("");
  const analyse = () => { const c = num(cost); if (!item.trim()) { setErr("Enter what you want to buy."); return; } if (c <= 0) { setErr("Enter the cost."); return; }
    const r = analysePurchase(c, urgency, t); setRes({ ...r, item: item.trim(), cost: c }); setMethod(r.rec.method); setAcc(data.accounts[0]?.id || ""); setErr(""); };
  const reset = () => { setItem(""); setCost(""); setUrgency("want"); setRes(null); setMethod(null); };
  const decide = () => {
    if (!res) return; const today = todayISO();
    if (method === "cash") {
      if (!acc) { setErr("Choose an account to pay from."); return; }
      const a = data.accounts.find((x) => x.id === acc);
      actions.setData((d) => { const tx = { id: uid(), kind: "expense", category: "shopping", amount: res.cost, sourceType: "account", sourceId: acc, sourceName: a ? a.name : "", note: `Purchase: ${res.item}`, date: today }; applyTxn(d, tx, 1); d.transactions.unshift(tx);
        d.purchaseLog.unshift({ id: uid(), item: res.item, cost: res.cost, verdict: res.label, decision: "bought-cash", method: "Paid in full", date: today }); }, "Purchase recorded");
    } else if (method && method.startsWith("emi-")) {
      const m = Number(method.split("-")[1]);
      actions.setData((d) => { d.emis.push({ id: uid(), name: res.item, monthlyAmount: Math.round(res.cost / m), remainingMonths: m, monthsPaid: 0 }); d.purchaseLog.unshift({ id: uid(), item: res.item, cost: res.cost, verdict: res.label, decision: "bought-emi", method: `EMI over ${m} months`, date: today }); }, "EMI added");
    } else return;
    reset();
  };
  const wait = () => { if (!res) return; actions.setData((d) => { d.purchaseLog.unshift({ id: uid(), item: res.item, cost: res.cost, verdict: res.label, decision: "waiting", method: res.timing.months ? `Revisit in about ${plural(res.timing.months, "month")}` : "Parked for later", date: todayISO() }); }, "Saved for later"); reset(); };
  const DEC = { "bought-cash": { icon: "wallet", tone: "amber", label: "Bought" }, "bought-emi": { icon: "calendar", tone: "amber", label: "Bought on EMI" }, waiting: { icon: "clock", tone: "green", label: "Waiting" } };
  const vt = res ? (res.tone === "pos" ? "green" : res.tone === "neg" ? "rose" : "amber") : "slate";
  return (
    <div className="stack">
      <Panel title="What do you want to buy?">
        <div className="planner-form" onKeyDown={enterSubmits(analyse)}>
          <Field label="Item" htmlFor="p-item"><input id="p-item" className="input" value={item} placeholder="e.g. New laptop" onChange={(e) => { setItem(e.target.value); setErr(""); }} /></Field>
          <Field label="Cost" htmlFor="p-cost"><MoneyInput id="p-cost" value={cost} onChange={(v) => { setCost(v); setErr(""); }} /></Field>
          <Field label="How much do you need it?"><Seg label="Need level" value={urgency} onChange={setUrgency} options={[{ value: "need", label: "Need" }, { value: "want", label: "Want" }, { value: "impulse", label: "Impulse" }]} /></Field>
          <div className="planner-go"><Btn variant="primary" icon="check" onClick={analyse}>Check this purchase</Btn></div>
        </div>
        {!res && <ErrorNote text={err} />}
      </Panel>
      {res && (
        <Panel className="verdict-panel">
          <div className={`verdict tone-${vt}`}><Chip tone={vt} icon={res.tone === "pos" ? "shield" : "alert"} size={44} /><div><div className="verdict-label">{res.label}</div><div className="verdict-sub num">{res.item}, {money(res.cost)}</div></div></div>
          <ul className="reasons">{res.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          <div className={`timing${res.timing.ready ? " ready" : ""}`}><Icon name="clock" size={17} /><span>{res.timing.text}</span></div>
          <h4 className="sub-h">How to pay</h4>
          <div className="pay-opts" role="radiogroup" aria-label="Payment method">
            {[{ key: "cash", title: "Pay in full", amt: money(res.cost), note: res.free > 0 ? `${Math.round((res.cost / res.free) * 100)}% of free cash` : "Dips into buffer" },
              ...res.emi.map((o) => ({ key: "emi-" + o.months, title: `${o.months} months`, amt: `${money(o.monthly)}/mo`, note: o.comfort }))].map((o) => (
              <button key={o.key} type="button" role="radio" aria-checked={method === o.key} className={`pay-opt${method === o.key ? " on" : ""}`} onClick={() => setMethod(o.key)}>
                {res.rec.method === o.key && <span className="rec">Suggested</span>}
                <span className="pay-title">{o.title}</span><span className="pay-amt num">{o.amt}</span>
                {o.note && <span className={`pay-note ${o.note === "Heavy" ? "t-neg" : o.note === "Tight" ? "t-warn" : ""}`}>{o.note}</span>}
              </button>))}
          </div>
          <p className="panel-note">{res.rec.reason} EMI amounts here assume no interest, so a real quote will be higher.</p>
          {method === "cash" && data.accounts.length > 0 && <div className="field narrow"><label className="field-label" htmlFor="p-acc">Pay from</label><AccountSelect id="p-acc" accounts={data.accounts} value={acc} onChange={setAcc} /></div>}
          <ErrorNote text={err} />
          <div className="btn-row">
            {method && method !== "wait" && <Btn variant="primary" icon="check" onClick={decide} disabled={method === "cash" && !data.accounts.length}>{method === "cash" ? "Buy and deduct" : "Buy and add EMI"}</Btn>}
            <Btn icon="clock" onClick={wait}>Wait for now</Btn><Btn variant="ghost" onClick={reset}>Start over</Btn>
          </div>
        </Panel>
      )}
      <Panel title="Decisions" flush>
        {data.purchaseLog.length === 0 ? <Empty icon="bag" title="No decisions yet" text="Every purchase you buy or park shows up here." /> : (
          <div className="list">{data.purchaseLog.map((p) => { const m = DEC[p.decision] || DEC.waiting; return (
            <Row key={p.id} icon={m.icon} tone={m.tone} title={p.item} badges={<Badge tone={p.decision === "waiting" ? "pos" : "muted"}>{m.label}</Badge>} sub={`${p.method || p.verdict || ""}, ${fmtDate(p.date)}`} value={money(p.cost)}
              actions={<IconBtn icon="trash" label="Delete" className="subtle" onClick={() => actions.remove("purchaseLog", p.id, "Deleted")} />} />); })}</div>
        )}
      </Panel>
    </div>
  );
}

/* ───────────── vault ───────────── */
const VaultCtx = createContext(null);
function VaultView() {
  const [session, setSession] = useState(null);
  const [blob, setBlob] = useState(() => lsGet(KEYS.vault));
  const lastActive = useRef(Date.now());
  useEffect(() => {
    if (!session) return;
    const touch = () => { lastActive.current = Date.now(); };
    const iv = setInterval(() => { if (Date.now() - lastActive.current > 3 * 60000) setSession(null); }, 15000);
    const vis = () => { if (document.visibilityState === "hidden") setSession(null); };
    ["pointerdown", "keydown"].forEach((e) => window.addEventListener(e, touch));
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(iv); ["pointerdown", "keydown"].forEach((e) => window.removeEventListener(e, touch)); document.removeEventListener("visibilitychange", vis); };
  }, [session]);
  if (!cryptoOK()) return <Panel><Empty icon="lock" title="Vault needs a secure connection" text="Open the app from its https address (or install it) to use encryption." /></Panel>;
  const persist = async (contents) => {
    const sealed = await sealVault(session.key, session.salt, contents);
    lsSet(KEYS.vault, sealed); setBlob(sealed); setSession({ ...session, contents });
  };
  if (!blob) return <VaultSetup onDone={(s, b) => { setBlob(b); setSession(s); }} />;
  if (!session) return <VaultUnlock blob={blob} onOpen={setSession} onReset={() => { lsDel(KEYS.vault); lsDel(KEYS.lock); docClear().catch(() => {}); setBlob(null); }} />;
  return <VaultCtx.Provider value={{ session, persist, lock: () => setSession(null), setSession, setBlob }}><VaultOpen /></VaultCtx.Provider>;
}
function VaultSetup({ onDone }) {
  const [p1, setP1] = useState(""); const [p2, setP2] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const create = async () => {
    if (p1.length < 6) { setErr("Use at least 6 characters."); return; }
    if (p1 !== p2) { setErr("The two passcodes don't match."); return; }
    setBusy(true);
    const salt = crypto.getRandomValues(new Uint8Array(16)); const key = await deriveKey(p1, salt);
    const contents = { notes: [], docs: [] }; const sealed = await sealVault(key, salt, contents);
    lsSet(KEYS.vault, sealed); setBusy(false); onDone({ key, salt, contents }, sealed);
  };
  return (
    <Panel>
      <div className="vault-intro">
        <Chip tone="slate" icon="lock" size={56} />
        <h3>Set up your Vault</h3>
        <p>Store private notes (account numbers, IDs, important numbers) and photos or PDFs of personal documents. Everything is encrypted on this device with your passcode. It never leaves the device unless you save a backup, and backups stay encrypted.</p>
        <div className="vault-form" onKeyDown={enterSubmits(create)}>
          <Field label="Create a passcode" htmlFor="v-p1" hint="At least 6 characters. A longer one is safer."><input id="v-p1" className="input" type="password" autoComplete="new-password" value={p1} onChange={(e) => { setP1(e.target.value); setErr(""); }} /></Field>
          <Field label="Type it again" htmlFor="v-p2"><input id="v-p2" className="input" type="password" autoComplete="new-password" value={p2} onChange={(e) => { setP2(e.target.value); setErr(""); }} /></Field>
          <div className="warn-box"><Icon name="alert" size={16} /><span>There's no way to recover a forgotten passcode. Without it, the Vault can only be erased and started again.</span></div>
          <ErrorNote text={err} />
          <Btn variant="primary" icon="lock" onClick={create} disabled={busy}>{busy ? "Creating…" : "Create Vault"}</Btn>
        </div>
      </div>
    </Panel>
  );
}
function PassUnlock({ blob, onOpen, title, text, onReset }) {
  const [p, setP] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [armed, setArmed] = useState(false);
  const go = async () => {
    if (!p) return; setBusy(true); setErr("");
    try { const s = await openVault(blob, p); onOpen(s); }
    catch (e) { setErr("That passcode isn't right."); setP(""); }
    finally { setBusy(false); }
  };
  return (
    <div className="vault-intro" onKeyDown={enterSubmits(go)}>
      <Chip tone="slate" icon="lock" size={56} />
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      <div className="vault-form">
        <input className="input pass-input" type="password" autoComplete="current-password" aria-label="Passcode" placeholder="Passcode" value={p} autoFocus onChange={(e) => { setP(e.target.value); setErr(""); }} />
        <ErrorNote text={err} />
        <Btn variant="primary" icon="unlock" onClick={go} disabled={busy || !p}>{busy ? "Unlocking…" : "Unlock"}</Btn>
        {onReset && (armed
          ? <Btn variant="danger" size="sm" onClick={onReset}>Erase the Vault and start again</Btn>
          : <button type="button" className="link small" onClick={() => setArmed(true)}>Forgot the passcode?</button>)}
      </div>
    </div>
  );
}
function VaultUnlock({ blob, onOpen, onReset }) {
  return <Panel><PassUnlock blob={blob} onOpen={onOpen} title="Vault is locked" text="Enter your passcode. It locks again after 3 minutes without use, or when you leave the app." onReset={onReset} /></Panel>;
}
function LockScreen({ onUnlock }) {
  const blob = lsGet(KEYS.vault);
  useEffect(() => { if (!blob) onUnlock(); }, [blob, onUnlock]);
  if (!blob) return null;
  return (
    <div className="lock-screen">
      <div className="brand lock-brand"><span className="brand-mark"><Icon name="wallet" size={18} stroke={2} /></span><span className="brand-name">The Ledger</span></div>
      <div className="panel lock-card"><PassUnlock blob={blob} onOpen={() => onUnlock()} title="Unlock The Ledger" text="Enter your Vault passcode." /></div>
    </div>
  );
}
function VaultOpen() {
  const { session, persist, lock, setSession, setBlob } = useContext(VaultCtx);
  const { openSheet, closeSheet, showToast } = useApp();
  const [tab, setTab] = useState("notes");
  const [shown, setShown] = useState({});
  const fileRef = useRef(null);
  const notes = session.contents.notes, docs = session.contents.docs;
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); showToast("Copied. Clear your clipboard after use."); } catch (e) { showToast("Couldn't copy. Tap Show and select the text."); } };
  const saveNote = async (n) => { const list = notes.some((x) => x.id === n.id) ? notes.map((x) => (x.id === n.id ? n : x)) : [n, ...notes]; await persist({ ...session.contents, notes: list }); };
  const delNote = async (id) => { await persist({ ...session.contents, notes: notes.filter((x) => x.id !== id) }); showToast("Note deleted"); };
  const addDoc = async (e) => {
    const files = Array.from(e.target.files || []); e.target.value = ""; if (!files.length) return;
    const big = files.find((f) => f.size > 25 * 1048576); if (big) { showToast(`${big.name} is over 25 MB. Choose a smaller file.`); return; }
    const added = [];
    for (const f of files) {
      const bytes = await readFileBytes(f); const { iv, ct } = await encBytes(session.key, bytes); const id = "d_" + uid();
      await docPut(id, { iv, ct });
      added.push({ id, title: f.name.replace(/\.[^.]+$/, ""), name: f.name, type: f.type || "application/octet-stream", size: f.size, added: todayISO() });
    }
    await persist({ ...session.contents, docs: [...added, ...docs] });
    showToast(`${plural(added.length, "document")} encrypted and saved`);
  };
  const decryptDoc = async (d) => {
    const rec = await docGet(d.id); if (!rec) throw new Error("missing");
    const iv = rec.b64 ? unb64(rec.iv) : rec.iv, ct = rec.b64 ? unb64(rec.ct) : rec.ct;
    return new Blob([await decBytes(session.key, iv, ct)], { type: d.type });
  };
  const openDoc = async (d) => {
    try { openSheet(<DocViewer doc={d} blob={await decryptDoc(d)} onClose={closeSheet} />); }
    catch (e) { showToast(e && e.message === "missing" ? "This document's file is missing on this device." : "Couldn't open this document."); }
  };
  const delDoc = async (d) => { await docDel(d.id).catch(() => {}); await persist({ ...session.contents, docs: docs.filter((x) => x.id !== d.id) }); showToast("Document deleted"); };
  const renameDoc = (d) => openSheet(<NoteLikeSheet title="Rename document" fields={{ title: d.title }} single onSave={async (v) => { await persist({ ...session.contents, docs: docs.map((x) => (x.id === d.id ? { ...x, title: v.title } : x)) }); }} onClose={closeSheet} />);
  const changePass = () => openSheet(<ChangePassSheet onClose={closeSheet} onChange={async (np) => {
    const salt = crypto.getRandomValues(new Uint8Array(16)); const key = await deriveKey(np, salt);
    for (const d of docs) { const rec = await docGet(d.id); if (!rec) continue; const iv = rec.b64 ? unb64(rec.iv) : rec.iv, ct = rec.b64 ? unb64(rec.ct) : rec.ct; const bytes = await decBytes(session.key, iv, ct); const enc = await encBytes(key, bytes); await docPut(d.id, enc); }
    const sealed = await sealVault(key, salt, session.contents); lsSet(KEYS.vault, sealed); setBlob(sealed); setSession({ key, salt, contents: session.contents });
    showToast("Passcode changed");
  }} />);
  return (
    <div className="stack">
      <div className="tabs-bar">
        <Seg label="Vault section" value={tab} onChange={setTab} options={[{ value: "notes", label: `Notes${notes.length ? ` (${notes.length})` : ""}` }, { value: "docs", label: `Documents${docs.length ? ` (${docs.length})` : ""}` }]} />
        <div className="btn-row">
          {tab === "notes" ? <Btn variant="primary" icon="plus" onClick={() => openSheet(<NoteLikeSheet title="New note" onSave={(v) => saveNote({ id: uid(), ...v, updated: todayISO() })} onClose={closeSheet} />)}>New note</Btn>
            : <Btn variant="primary" icon="upload" onClick={() => fileRef.current && fileRef.current.click()}>Add document</Btn>}
          <IconBtn icon="lock" label="Lock the Vault" onClick={lock} />
        </div>
      </div>
      <input ref={fileRef} type="file" multiple accept="image/*,application/pdf" hidden onChange={addDoc} />
      <div className="vault-banner"><Icon name="shield" size={16} /><span>Unlocked. Locks again after 3 minutes without use.</span><button type="button" className="link small" onClick={changePass}>Change passcode</button></div>
      {tab === "notes" ? (
        <Panel flush>
          {notes.length === 0 ? <Empty icon="note" title="No notes yet" text="Keep things like account numbers, policy numbers or Wi-Fi passwords here." /> : (
            <div className="list">
              {notes.map((n) => (
                <Row key={n.id} icon="key" tone="slate" title={n.title || "Untitled"} sub={`Updated ${fmtDate(n.updated)}`}
                  actions={<>
                    <Btn size="sm" icon={shown[n.id] ? "eyeOff" : "eye"} onClick={() => setShown((s) => ({ ...s, [n.id]: !s[n.id] }))}>{shown[n.id] ? "Hide" : "Show"}</Btn>
                    <Btn size="sm" icon="copy" onClick={() => copy(n.body || "")}>Copy</Btn>
                    <Btn size="sm" icon="pencil" onClick={() => openSheet(<NoteLikeSheet title="Edit note" fields={n} onSave={(v) => saveNote({ ...n, ...v, updated: todayISO() })} onClose={closeSheet} />)}>Edit</Btn>
                    <ConfirmBtn onConfirm={() => delNote(n.id)} label="Delete note" />
                  </>}>
                  <div className={`secret${shown[n.id] ? " open" : ""}`}>{shown[n.id] ? (n.body || "(empty)") : "•••• •••• ••••"}</div>
                </Row>
              ))}
            </div>
          )}
        </Panel>
      ) : (
        <Panel flush>
          {docs.length === 0 ? <Empty icon="file" title="No documents yet" text="Add photos or PDFs: Aadhaar, PAN, licence, insurance, certificates. Each file is encrypted before it's saved." action={<Btn icon="upload" onClick={() => fileRef.current && fileRef.current.click()}>Add document</Btn>} /> : (
            <div className="list">
              {docs.map((d) => (
                <Row key={d.id} icon={d.type.startsWith("image/") ? "image" : "file"} tone="slate" title={d.title} sub={`${d.type === "application/pdf" ? "PDF" : d.type.startsWith("image/") ? "Image" : "File"}, ${fmtBytes(d.size)}, added ${fmtDate(d.added)}`} onClick={() => openDoc(d)}
                  actions={<><Btn size="sm" icon="eye" onClick={() => openDoc(d)}>Open</Btn><Btn size="sm" icon="pencil" onClick={() => renameDoc(d)}>Rename</Btn><ConfirmBtn onConfirm={() => delDoc(d)} label="Delete document" /></>} />
              ))}
            </div>
          )}
        </Panel>
      )}
      <p className="footnote">Vault items are only on this device. They're included, still encrypted, when you save a backup in Settings.</p>
    </div>
  );
}
function NoteLikeSheet({ title, fields, onSave, onClose, single }) {
  const [t, setT] = useState(fields ? fields.title || "" : ""); const [b, setB] = useState(fields ? fields.body || "" : ""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const save = async () => { if (!t.trim()) { setErr("Give it a title."); return; } setBusy(true); await onSave(single ? { title: t.trim() } : { title: t.trim(), body: b }); setBusy(false); onClose(); };
  return (
    <Sheet title={title} onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" icon="lock" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Btn></>}>
      <div className="form-grid">
        <Field label="Title" htmlFor="n-title"><input id="n-title" className="input" value={t} autoFocus placeholder="e.g. SBI net banking" onChange={(e) => { setT(e.target.value); setErr(""); }} /></Field>
        {!single && <Field label="Details" htmlFor="n-body" hint="Encrypted when you save."><textarea id="n-body" className="input" rows={6} value={b} onChange={(e) => setB(e.target.value)} placeholder="Customer ID, account number, anything you need to keep safe" /></Field>}
        <ErrorNote text={err} />
      </div>
    </Sheet>
  );
}
function ChangePassSheet({ onClose, onChange }) {
  const [p1, setP1] = useState(""); const [p2, setP2] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const save = async () => { if (p1.length < 6) { setErr("Use at least 6 characters."); return; } if (p1 !== p2) { setErr("The two passcodes don't match."); return; } setBusy(true); try { await onChange(p1); onClose(); } catch (e) { setErr("Couldn't change the passcode. Nothing was changed."); } setBusy(false); };
  return (
    <Sheet title="Change passcode" onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={save} disabled={busy}>{busy ? "Re-encrypting…" : "Change passcode"}</Btn></>}>
      <div className="form-grid" onKeyDown={enterSubmits(save)}>
        <Field label="New passcode" htmlFor="cp-1"><input id="cp-1" className="input" type="password" autoComplete="new-password" value={p1} onChange={(e) => { setP1(e.target.value); setErr(""); }} autoFocus /></Field>
        <Field label="Type it again" htmlFor="cp-2"><input id="cp-2" className="input" type="password" autoComplete="new-password" value={p2} onChange={(e) => { setP2(e.target.value); setErr(""); }} /></Field>
        <p className="field-hint">Backups saved before this still open with the old passcode.</p>
        <ErrorNote text={err} />
      </div>
    </Sheet>
  );
}
function DocViewer({ doc, blob, onClose }) {
  const [url] = useState(() => URL.createObjectURL(blob));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const isImg = doc.type.startsWith("image/");
  const n = native();
  const openOut = () => { if (n && n.openFile) n.openFile(doc.name, blob).catch(() => {}); else window.open(url, "_blank", "noopener"); };
  return (
    <Sheet title={doc.title} onClose={onClose} className="doc-sheet" footer={<><Btn variant="ghost" onClick={onClose}>Close</Btn><Btn icon="download" onClick={() => saveFile(doc.name, blob, isMobile())}>{n ? "Share a copy" : "Save a copy"}</Btn>{!isImg && <Btn variant="primary" icon="external" onClick={openOut}>{n ? "Open with…" : "Open"}</Btn>}</>}>
      {isImg ? <img className="doc-img" src={url} alt={doc.title} /> : (
        <div className="doc-file"><Chip tone="slate" icon="file" size={56} /><p>{doc.name}, {fmtBytes(doc.size)}</p><p className="field-hint">{n ? "Open it in your PDF viewer." : "Tap Open to view it."} A copy outside the Vault is not encrypted, so delete it when you're done.</p></div>
      )}
    </Sheet>
  );
}

createRoot(document.getElementById("root")).render(<App />);
