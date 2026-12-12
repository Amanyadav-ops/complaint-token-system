import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plane,
  Radio,
  Clock,
  User as UserIcon,
  Phone,
  Wifi,
  WifiOff,
  Inbox,
  ArrowLeft,
} from "lucide-react";
import { db } from "../db/mockDb";
import { supabase } from "../lib/supabaseClient";
import { SlaTimer } from "../components/SlaTimer";
import { Token, User, TechnicianStatus } from "../types";

// Statuses that count as "active work" for a technician
const ACTIVE_STATUSES = ["ASSIGNED", "IN_PROGRESS", "ON_HOLD"];

// A ticket is treated as "just landed" for highlight purposes if assigned in the last 2 minutes
const NEW_TICKET_WINDOW_MS = 2 * 60 * 1000;

// Cap how many tickets we show per technician card so everything fits on one
// screen without scrolling. Anything beyond this collapses into a "+N more" chip.
const MAX_VISIBLE_TICKETS_PER_TECH = 4;

const PRIORITY_ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

function priorityBadgeClass(priority: string) {
  switch (priority) {
    case "CRITICAL":
      return "bg-rose-500 text-white shadow shadow-rose-500/20";
    case "HIGH":
      return "bg-amber-500 text-slate-900 font-bold shadow shadow-amber-500/10";
    case "MEDIUM":
      return "bg-blue-500 text-white";
    default:
      return "bg-slate-600 text-white";
  }
}

function techStatusDotClass(status: string) {
  switch (status) {
    case "available":
      return "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]";
    case "busy":
      return "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.7)]";
    case "on_leave":
      return "bg-slate-500";
    default:
      return "bg-rose-500";
  }
}

function timeAgo(iso?: string) {
  if (!iso) return "";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

export function LiveBoard() {
  const [users, setUsers] = useState<User[]>([]);
  const [tokens, setTokens] = useState<Token[]>([]);
  const [techStatuses, setTechStatuses] = useState<TechnicianStatus[]>([]);
  const [lastSync, setLastSync] = useState<Date>(new Date());
  const [isConnected, setIsConnected] = useState(true);
  const [clock, setClock] = useState(new Date());

  const loadData = async () => {
    try {
      const [u, t, s] = await Promise.all([
        db.getUsers(),
        db.getTokens(),
        db.getTechStatuses(),
      ]);
      setUsers(u);
      setTokens(t);
      setTechStatuses(s);
      setLastSync(new Date());
      setIsConnected(true);
    } catch (err) {
      console.error("LiveBoard sync error:", err);
      setIsConnected(false);
    }
  };

  useEffect(() => {
    loadData();

    // Live updates broadcast by App-level supabase subscriptions (tokens, tech_statuses, etc.)
    window.addEventListener("cts_db_updated", loadData);

    // Direct realtime subscription too, in case this board is opened standalone
    // (e.g. its own browser tab/window on a shared monitor) without App.tsx mounted.
    const tokensChannel = supabase
      .channel("liveboard-tokens")
      .on("postgres_changes", { event: "*", schema: "public", table: "tokens" }, loadData)
      .subscribe();
    const statusChannel = supabase
      .channel("liveboard-tech-statuses")
      .on("postgres_changes", { event: "*", schema: "public", table: "tech_statuses" }, loadData)
      .subscribe();

    // Safety-net poll every 20s in case a realtime event is missed
    const pollInterval = setInterval(loadData, 20000);
    const clockInterval = setInterval(() => setClock(new Date()), 1000);

    return () => {
      window.removeEventListener("cts_db_updated", loadData);
      supabase.removeChannel(tokensChannel);
      supabase.removeChannel(statusChannel);
      clearInterval(pollInterval);
      clearInterval(clockInterval);
    };
  }, []);

  // Technicians sorted by department then name, so related technicians naturally
  // cluster together when the grid wraps (no explicit department columns needed).
  const technicians = useMemo(
    () =>
      users
        .filter((u) => u.role === "technician" && u.status === "active")
        .sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name)),
    [users]
  );

  const unassignedQueue = useMemo(
    () =>
      tokens
        .filter((t) => !t.assignedTo && ["SUBMITTED", "NEW"].includes(t.status))
        .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]),
    [tokens]
  );

  // Newest-assigned-first: whatever just got auto-assigned jumps to the top of
  // that technician's card. Framer Motion's `layout` prop animates the reorder.
  const getTechQueue = (techId: string) =>
    tokens
      .filter((t) => t.assignedTo === techId && ACTIVE_STATUSES.includes(t.status))
      .sort((a, b) => new Date(b.assignedAt || 0).getTime() - new Date(a.assignedAt || 0).getTime());

  const totalActive = tokens.filter((t) => ACTIVE_STATUSES.includes(t.status)).length;
  const visibleUnassigned = unassignedQueue.slice(0, 6);
  const hiddenUnassignedCount = unassignedQueue.length - visibleUnassigned.length;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-airport-bg text-slate-100 font-sans">
      {/* Header */}
      <header className="shrink-0 px-5 py-2.5 flex items-center justify-between border-b border-slate-800/60 bg-airport-bg/95">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (window.opener) {
                window.close();
              } else {
                window.location.href = "/";
              }
            }}
            className="btn-icon border border-slate-800 hover:border-slate-700"
            aria-label="Back to app"
            title="Back to app"
          >
            <ArrowLeft size={15} />
          </button>

          <div className="bg-gradient-to-br from-blue-600 to-blue-700 p-2 rounded-lg text-white shadow-lg shadow-blue-600/25">
            <Plane className="rotate-45" size={18} />
          </div>
          <div>
            <h1 className="font-extrabold tracking-wider text-white flex items-center gap-2 text-base leading-tight">
              AAI <span className="text-blue-500 text-lg leading-none">·</span> IGI AIRPORT
            </h1>
            <span className="text-[9px] uppercase tracking-[0.2em] text-slate-500 font-bold">
              Live Technician Dispatch Board
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/20 px-2.5 py-1 rounded-full">
            <Radio size={11} className="text-rose-400 animate-pulse" />
            <span className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">Live</span>
          </div>

          <div className="flex items-center gap-1.5 text-slate-400">
            {isConnected ? <Wifi size={13} className="text-emerald-500" /> : <WifiOff size={13} className="text-rose-500" />}
            <span className="text-[10px] font-medium">Synced {timeAgo(lastSync.toISOString())}</span>
          </div>

          <div className="text-right">
            <div className="text-base font-bold tabular-nums text-white leading-none">
              {clock.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </div>
            <div className="text-[9px] text-slate-500 font-medium">
              {clock.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" })}
            </div>
          </div>
        </div>
      </header>

      {/* Summary strip + unassigned queue (single compact row, no wrap) */}
      <div className="shrink-0 px-5 py-1.5 flex items-center gap-2 border-b border-slate-800/60 bg-slate-950/40 overflow-hidden">
        <div className="badge-blue shrink-0">Active: {totalActive}</div>
        <div className="badge-emerald shrink-0">
          Available: {techStatuses.filter((s) => s.currentStatus === "available").length}
        </div>
        <div className="badge-amber shrink-0">
          Busy: {techStatuses.filter((s) => s.currentStatus === "busy").length}
        </div>

        {visibleUnassigned.length > 0 && (
          <>
            <div className="h-4 w-px bg-slate-800 shrink-0 mx-1" />
            <Inbox size={12} className="text-rose-400 shrink-0" />
            <div className="flex items-center gap-1.5 overflow-hidden">
              {visibleUnassigned.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/20 rounded-md px-2 py-0.5 text-[10px] shrink-0"
                >
                  <span className="font-mono font-bold text-rose-300">{t.trackingId}</span>
                  <span className={`badge ${priorityBadgeClass(t.priority)}`}>{t.priority}</span>
                </div>
              ))}
              {hiddenUnassignedCount > 0 && (
                <span className="text-[10px] font-bold text-rose-400 shrink-0">
                  +{hiddenUnassignedCount} more
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Technician grid — fills remaining viewport height exactly, no page scroll */}
      <main className="flex-1 min-h-0 p-3 grid gap-3 grid-cols-[repeat(auto-fit,minmax(230px,1fr))] auto-rows-fr overflow-hidden">
        {technicians.map((tech) => {
          const status = techStatuses.find((s) => s.userId === tech.id);
          const fullQueue = getTechQueue(tech.id);
          const queue = fullQueue.slice(0, MAX_VISIBLE_TICKETS_PER_TECH);
          const hiddenCount = fullQueue.length - queue.length;

          return (
            <div
              key={tech.id}
              className="card p-2.5 flex flex-col gap-2 border-slate-800/80 overflow-hidden min-h-0"
            >
              {/* Technician header */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative shrink-0">
                  <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white text-xs font-bold">
                    {tech.name.charAt(0)}
                  </div>
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-airport-card ${techStatusDotClass(
                      status?.currentStatus || "unknown"
                    )}`}
                  />
                </div>
                <div className="flex-grow min-w-0">
                  <div className="text-xs font-bold text-slate-100 truncate leading-tight">{tech.name}</div>
                  <div className="text-[9px] uppercase font-bold text-slate-500 tracking-wide truncate">
                    {tech.department}
                  </div>
                </div>
                {fullQueue.length > 0 && (
                  <div className="h-5 min-w-[20px] px-1 rounded-full bg-blue-500/15 text-blue-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                    {fullQueue.length}
                  </div>
                )}
              </div>

              {/* Ticket queue — fills remaining card height, clipped not scrolled */}
              <div className="flex flex-col gap-1.5 flex-1 min-h-0 overflow-hidden">
                <AnimatePresence initial={false}>
                  {queue.length === 0 && (
                    <div className="text-[10px] text-slate-600 italic py-1.5 text-center">
                      No active tickets
                    </div>
                  )}
                  {queue.map((t) => {
                    const isNew =
                      t.assignedAt &&
                      Date.now() - new Date(t.assignedAt).getTime() < NEW_TICKET_WINDOW_MS;
                    return (
                      <motion.div
                        key={t.id}
                        layout
                        initial={{ opacity: 0, y: -10, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={{ type: "spring", stiffness: 400, damping: 30 }}
                        className={`rounded-lg border px-2 py-1.5 text-[10px] shrink-0 ${
                          isNew
                            ? "border-blue-500/40 bg-blue-500/5 shadow-glow-blue"
                            : "border-slate-800 bg-slate-900/40"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono font-bold text-slate-300 truncate">{t.trackingId}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {isNew && (
                              <span className="badge bg-blue-500/15 text-blue-400 border border-blue-500/20 animate-pulse-subtle">
                                New
                              </span>
                            )}
                            <span className={`badge ${priorityBadgeClass(t.priority)}`}>{t.priority}</span>
                          </div>
                        </div>

                        <div className="text-slate-300 font-semibold truncate mb-1">{t.category}</div>

                        <div className="flex items-center gap-1 text-slate-400 truncate mb-1">
                          <UserIcon size={9} className="shrink-0" />
                          <span className="truncate">{t.complainantName}</span>
                          <span className="text-slate-700 shrink-0">·</span>
                          <Phone size={9} className="shrink-0" />
                          <span className="truncate">{t.complainantContact}</span>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                          <span className="flex items-center gap-1 text-slate-500 text-[9px]">
                            <Clock size={8} /> {timeAgo(t.assignedAt)}
                          </span>
                          <SlaTimer dueAt={t.slaDueAt} isResolvedOrClosed={false} />
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {hiddenCount > 0 && (
                  <div className="text-[9px] font-bold text-slate-500 text-center shrink-0 pt-0.5">
                    +{hiddenCount} more in queue
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </main>
    </div>
  );
}
