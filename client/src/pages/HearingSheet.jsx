import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import useIsMobile from "../hooks/useIsMobile";

// Public page — reached via a one-off token link (e.g. from a bot), never
// through the logged-in app. It must never touch the shared axios instance
// in services/api.js: that instance's 401 interceptor redirects to /login,
// which would hijack this page away from an anonymous visitor. All calls
// here use plain fetch with the token sent as "x-sheet-token" instead.
const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

function todayStr() {
  const d = new Date();
  const tz = d.getTimezoneOffset() * 60000;
  return new Date(d - tz).toISOString().slice(0, 10);
}

async function sheetFetch(path, token, options = {}) {
  return fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-sheet-token": token,
      ...(options.headers || {}),
    },
  });
}

const card = { background: "#fff", border: "1.5px solid #e2e8f0", borderRadius: 10, padding: 14 };
const label = { fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#64748b", marginBottom: 5, display: "block" };
const fieldStyle = {
  padding: "8px 10px", borderRadius: 8, border: "1.5px solid #e2e8f0",
  fontSize: 13, background: "#fff", color: "#0f172a", outline: "none",
  fontFamily: "inherit", width: "100%", boxSizing: "border-box",
};
const readOnlyFieldStyle = { ...fieldStyle, background: "#f8fafc", color: "#64748b" };
const undoButtonStyle = { border: "none", background: "none", color: "#2563eb", fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 12, fontFamily: "inherit" };

function tabButtonStyle(active) {
  return {
    padding: "8px 16px", borderRadius: 8, border: "1.5px solid " + (active ? "#2563eb" : "#e2e8f0"),
    background: active ? "#2563eb" : "#fff", color: active ? "#fff" : "#475569",
    fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit",
  };
}

function subTabButtonStyle(active) {
  return {
    padding: "6px 12px", borderRadius: 7, border: "1.5px solid " + (active ? "#0ea5e9" : "#e2e8f0"),
    background: active ? "#0ea5e9" : "#fff", color: active ? "#fff" : "#475569",
    fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "inherit",
  };
}

const OVERDUE_BANDS = [
  { value: "recent", label: "Last 30 days" },
  { value: "mid", label: "31-90 days" },
  { value: "old", label: "Older than 90 days" },
];
const OVERDUE_PAGE_SIZE = 50;

// Shared by the Today list (GET /sheet/cases?date=) and the Overdue list
// (GET /sheet/cases?overdue=1&band=) so both produce rows RowFields/StatusBlock
// understand the same way. `overdue` flags rows that came from the Overdue
// tab so save/notify logic (and only that logic) can branch on it.
function mapCaseToRow(c, overdue = false) {
  const stage = c.stage || "";
  const matched = namedStepOptions.includes(stage);
  return {
    id: c.id,
    caseNumber: c.caseNumber,
    caseTitle: c.caseTitle,
    hearingDate: c.hearingDate,
    client: c.client || null,
    nextDate: "",
    name: "",
    phone: "",
    outcome: "next",
    status: "idle",
    errorMsg: null,
    undoError: null,
    notifyIn: null,
    notifyDeadline: null,
    closed: false,
    closeReason: null,
    closeUndoDeadline: null,
    closeUndoError: null,
    step: matched ? stage : "Other",
    stepOther: matched ? "" : stage,
    stepStatus: "idle",
    stepError: null,
    overdue,
    lastSavedNotify: null,
    notifySendStatus: "idle",
    notifySendError: null,
  };
}

const outcomeOptions = [
  { value: "next", label: "Next hearing" },
  { value: "Allowed", label: "Disposed - Allowed" },
  { value: "Dismissed", label: "Disposed - Dismissed" },
  { value: "Settled", label: "Disposed - Settled" },
  { value: "Withdrawn", label: "Disposed - Withdrawn" },
  { value: "Other", label: "Closed - Other" },
];

const stepOptions = ["Notice", "Reply / Written statement", "Evidence", "Arguments", "Orders reserved", "Judgment", "Execution", "Other"];
const namedStepOptions = stepOptions.filter((s) => s !== "Other");

function currentStepValue(row) {
  return row.step === "Other" ? (row.stepOther || "").trim() : row.step;
}

function isDateReady(row) {
  return !!row.nextDate && row.status !== "saving" && row.status !== "saved" && (row.client || (row.phone || "").length === 10);
}

function rowCardStyle(row) {
  if (row.closed) return { ...card, background: "#f1f5f9", border: "1.5px solid #cbd5e1" };
  if (row.status === "saved") return { ...card, background: "#f0fdf4", border: "1.5px solid #86efac" };
  if (row.status === "error") return { ...card, background: "#fef2f2", border: "1.5px solid #fca5a5" };
  return card;
}

function remainingSecondsFor(deadline) {
  if (!deadline) return 0;
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

// Defined at module scope (not inside HearingSheet) so these keep the same
// component identity across renders. When a component is instead defined
// inside a parent's body, it's recreated as a new function every render —
// React then treats its elements as a new type and remounts the DOM nodes
// underneath, which drops focus (and closes the mobile keyboard) after every
// keystroke in RowFields' inputs.
// Copies the case number for pasting into e-Jagriti search. Defined at
// module scope for the same reason as StatusBlock/RowFields above.
const CopyButton = ({ text }) => {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand("copy");
      } catch {
        // Best-effort fallback; ignore if the browser also blocks this.
      }
      document.body.removeChild(el);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button type="button" onClick={handleCopy} style={{ ...undoButtonStyle, marginLeft: 6, whiteSpace: "nowrap" }}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
};

const StatusBlock = ({ row, onReopen, onUndo, onSendToClient }) => {
  if (row.closed) {
    const remaining = remainingSecondsFor(row.closeUndoDeadline);
    return (
      <div style={{ fontSize: 12, color: "#475569", marginTop: 6 }}>
        ⚪ Closed - {row.closeReason}
        {remaining > 0 && (
          <>
            {" "}—{" "}
            <button onClick={() => onReopen(row)} style={undoButtonStyle}>
              Undo
            </button>
          </>
        )}
        {row.closeUndoError && <div style={{ color: "#b91c1c", marginTop: 4 }}>{row.closeUndoError}</div>}
      </div>
    );
  }
  if (row.status === "error") {
    return <div style={{ fontSize: 12, color: "#b91c1c", marginTop: 6 }}>⚠️ {row.errorMsg}</div>;
  }
  if (row.status === "saved") {
    if (row.overdue && row.lastSavedNotify === false) {
      const hasPhone = row.client ? !!row.client.phone : (row.phone || "").length === 10;
      return (
        <div style={{ fontSize: 12, color: "#15803d", marginTop: 6 }}>
          ✅ Saved - client not notified
          {hasPhone && row.notifySendStatus !== "sent" && (
            <>
              {" "}—{" "}
              <button
                onClick={() => onSendToClient(row)}
                disabled={row.notifySendStatus === "sending"}
                style={undoButtonStyle}
              >
                {row.notifySendStatus === "sending" ? "Sending…" : "Send to client"}
              </button>
            </>
          )}
          {row.notifySendStatus === "sent" && <> — Sent to client</>}
          {row.notifySendStatus === "error" && (
            <div style={{ color: "#b91c1c", marginTop: 4 }}>{row.notifySendError}</div>
          )}
        </div>
      );
    }
    const remaining = remainingSecondsFor(row.notifyDeadline);
    return (
      <div style={{ fontSize: 12, color: "#15803d", marginTop: 6 }}>
        ✅ Saved
        {remaining > 0 && (
          <>
            {" "}· Client will be notified in {remaining}s —{" "}
            <button onClick={() => onUndo(row)} style={undoButtonStyle}>
              Undo
            </button>
          </>
        )}
        {row.undoError && <div style={{ color: "#b91c1c", marginTop: 4 }}>{row.undoError}</div>}
      </div>
    );
  }
  if (row.status === "saving") {
    return <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>Saving…</div>;
  }
  if (row.nextDate && !row.client && (row.phone || "").length < 10) {
    return <div style={{ fontSize: 12, color: "#b45309", marginTop: 6 }}>⚠️ Needs phone</div>;
  }
  return null;
};

const RowFields = ({ row, stacked, overdueMode, onOutcomeChange, onDateChange, onStepChange, onStepOtherChange, onStepOtherBlur, onNameChange, onPhoneChange }) => {
  const locked = row.closed || row.status === "saved" || row.status === "saving";
  return (
    <div style={{ display: "grid", gridTemplateColumns: stacked ? "1fr 1fr" : "repeat(8, 1fr)", gap: 10 }}>
      <div>
        <label style={label}>Case Number</label>
        <div style={{ display: "flex", alignItems: "center" }}>
          <input style={{ ...readOnlyFieldStyle, flex: 1 }} value={row.caseNumber || ""} readOnly disabled />
          {overdueMode && <CopyButton text={row.caseNumber || ""} />}
        </div>
      </div>
      <div style={stacked ? { gridColumn: "1 / -1" } : undefined}>
        <label style={label}>Title</label>
        <input style={readOnlyFieldStyle} value={row.caseTitle || ""} readOnly disabled />
      </div>
      <div>
        <label style={label}>Today's Hearing</label>
        <input
          style={readOnlyFieldStyle}
          value={row.hearingDate ? new Date(row.hearingDate).toLocaleDateString("en-IN") : "—"}
          readOnly
          disabled
        />
      </div>
      <div>
        <label style={label}>Outcome</label>
        <select
          style={fieldStyle}
          value={row.outcome}
          disabled={row.closed || row.status === "saving"}
          onChange={(e) => onOutcomeChange(row, e.target.value)}
        >
          {outcomeOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label style={label}>Next Hearing</label>
        <input
          type="date"
          style={fieldStyle}
          value={row.nextDate}
          disabled={locked}
          onChange={(e) => onDateChange(row, e.target.value)}
        />
      </div>
      <div style={stacked ? { gridColumn: "1 / -1" } : undefined}>
        <label style={label}>Next Step</label>
        <select
          style={fieldStyle}
          value={row.step}
          disabled={row.closed}
          onChange={(e) => onStepChange(row, e.target.value)}
        >
          {stepOptions.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        {row.step === "Other" && (
          <input
            type="text"
            style={{ ...fieldStyle, marginTop: 6 }}
            value={row.stepOther}
            disabled={row.closed}
            maxLength={60}
            placeholder="Describe the step (max 60 chars)"
            onChange={(e) => onStepOtherChange(row, e.target.value)}
            onBlur={() => onStepOtherBlur(row)}
          />
        )}
        {row.stepStatus === "saved" && <div style={{ fontSize: 11, color: "#15803d", marginTop: 4 }}>✓ Saved</div>}
        {row.stepStatus === "error" && <div style={{ fontSize: 11, color: "#b91c1c", marginTop: 4 }}>⚠️ {row.stepError}</div>}
      </div>
      <div>
        <label style={label}>Client Name</label>
        <input
          style={row.client ? readOnlyFieldStyle : fieldStyle}
          value={row.client ? row.client.name : row.name}
          disabled={!!row.client || locked}
          onChange={(e) => onNameChange(row, e.target.value)}
          placeholder={row.client ? "" : "Client name"}
        />
      </div>
      <div>
        <label style={label}>Client Phone</label>
        <input
          style={row.client ? readOnlyFieldStyle : fieldStyle}
          value={row.client ? row.client.phone : row.phone}
          disabled={!!row.client || locked}
          onChange={(e) => onPhoneChange(row, e.target.value)}
          placeholder={row.client ? "" : "10-digit phone"}
          inputMode="numeric"
        />
      </div>
    </div>
  );
};

export default function HearingSheet() {
  const { token } = useParams();
  const isMobile = useIsMobile();

  const [date, setDate] = useState(todayStr());
  const [lawyer, setLawyer] = useState("");
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [expired, setExpired] = useState(false);
  const [, setTick] = useState(0);

  const [view, setView] = useState("today");
  const [band, setBand] = useState("recent");
  const [overdueCases, setOverdueCases] = useState([]);
  const [overdueLoading, setOverdueLoading] = useState(false);
  const [overdueLoadError, setOverdueLoadError] = useState(null);
  const [overdueSkip, setOverdueSkip] = useState(0);
  const [bandTotals, setBandTotals] = useState({ recent: null, mid: null, old: null });
  // Intentionally never persisted (no state storage, no localStorage): the
  // switch must default to off every time the page loads.
  const [notifyEnabled, setNotifyEnabled] = useState(false);

  async function loadCases(d) {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await sheetFetch(`/sheet/cases?date=${d}`, token);
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(data.message || "Failed to load cases.");
        return;
      }
      setLawyer(data.lawyer || "");
      setCases((data.cases || []).map((c) => mapCaseToRow(c, false)));
    } catch {
      setLoadError("Network error — could not load cases.");
    } finally {
      setLoading(false);
    }
  }

  async function loadOverdueCases(bandValue, skip, append) {
    setOverdueLoading(true);
    setOverdueLoadError(null);
    try {
      const res = await sheetFetch(
        `/sheet/cases?overdue=1&band=${bandValue}&limit=${OVERDUE_PAGE_SIZE}&skip=${skip}`,
        token
      );
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOverdueLoadError(data.message || "Failed to load overdue cases.");
        return;
      }
      if (data.lawyer) setLawyer(data.lawyer);
      const mapped = (data.cases || []).map((c) => mapCaseToRow(c, true));
      setOverdueCases((prev) => (append ? [...prev, ...mapped] : mapped));
      setBandTotals((prev) => ({
        ...prev,
        [bandValue]: typeof data.total === "number" ? data.total : mapped.length,
      }));
      setOverdueSkip(skip + mapped.length);
    } catch {
      setOverdueLoadError("Network error — could not load overdue cases.");
    } finally {
      setOverdueLoading(false);
    }
  }

  useEffect(() => {
    loadCases(date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  useEffect(() => {
    if (view !== "overdue") return;
    loadOverdueCases(band, 0, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, band]);

  useEffect(() => {
    const anyPending =
      cases.some((c) => c.notifyDeadline || c.closeUndoDeadline) ||
      overdueCases.some((c) => c.notifyDeadline || c.closeUndoDeadline);
    if (!anyPending) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [cases, overdueCases]);

  function setCaseState(id, patch) {
    setCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function setOverdueCaseState(id, patch) {
    setOverdueCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  // Dispatches to whichever list (today vs overdue) the row came from, so
  // the same handlers below work unchanged for both views.
  function updateRowState(row, patch) {
    if (row.overdue) setOverdueCaseState(row.id, patch);
    else setCaseState(row.id, patch);
  }

  async function saveRow(row, { includeDate, includeStep }) {
    // Capture notify at request time, not response time, so a mid-flight
    // switch toggle doesn't change what this particular save reports.
    const notify = row.overdue ? notifyEnabled : undefined;
    const body = { caseId: row.id };
    if (includeDate) {
      body.nextDate = row.nextDate;
      body.name = row.client ? row.client.name : row.name;
      body.phone = row.client ? row.client.phone : row.phone;
    }
    if (includeStep) {
      body.step = currentStepValue(row);
    }
    if (row.overdue) {
      body.notify = notify;
    }
    if (includeDate) updateRowState(row, { status: "saving" });
    if (includeStep) updateRowState(row, { stepStatus: "saving", stepError: null });
    try {
      const res = await sheetFetch("/sheet/save", token, { method: "POST", body: JSON.stringify(body) });
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.message || "Save failed.";
        if (includeDate) updateRowState(row, { status: "error", errorMsg: msg });
        if (includeStep) updateRowState(row, { stepStatus: "error", stepError: msg });
        return;
      }
      if (includeDate) {
        if (row.overdue && !notify) {
          updateRowState(row, {
            status: "saved",
            errorMsg: null,
            lastSavedNotify: false,
            notifyIn: null,
            notifyDeadline: null,
            notifySendStatus: "idle",
            notifySendError: null,
          });
        } else {
          updateRowState(row, {
            status: "saved",
            errorMsg: null,
            lastSavedNotify: row.overdue ? true : null,
            notifyIn: data.notifyIn ?? null,
            notifyDeadline: data.notifyIn ? Date.now() + data.notifyIn * 1000 : null,
          });
        }
      }
      if (includeStep) {
        updateRowState(row, { stepStatus: "saved", stepError: null });
      }
    } catch {
      const msg = "Network error.";
      if (includeDate) updateRowState(row, { status: "error", errorMsg: msg });
      if (includeStep) updateRowState(row, { stepStatus: "error", stepError: msg });
    }
  }

  async function handleSendToClient(row) {
    updateRowState(row, { notifySendStatus: "sending", notifySendError: null });
    try {
      const res = await sheetFetch("/sheet/notify", token, {
        method: "POST",
        body: JSON.stringify({ caseId: row.id }),
      });
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        updateRowState(row, { notifySendStatus: "error", notifySendError: data.message || "Failed to send." });
        return;
      }
      updateRowState(row, { notifySendStatus: "sent", notifySendError: null });
    } catch {
      updateRowState(row, { notifySendStatus: "error", notifySendError: "Network error." });
    }
  }

  function maybeAutosave(row) {
    if (row.closed || !isDateReady(row)) return;
    const stepValue = currentStepValue(row);
    saveRow(row, { includeDate: true, includeStep: !!stepValue });
  }

  function maybeAutosaveStep(row) {
    if (row.closed || row.stepStatus === "saving") return;
    const stepValue = currentStepValue(row);
    if (!stepValue) return;
    saveRow(row, { includeDate: isDateReady(row), includeStep: true });
  }

  async function closeCase(row, closeReason) {
    updateRowState(row, { status: "saving", errorMsg: null });
    try {
      const body = { caseId: row.id, closeReason };
      if (row.overdue) body.notify = notifyEnabled;
      const res = await sheetFetch("/sheet/save", token, { method: "POST", body: JSON.stringify(body) });
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        updateRowState(row, { status: "error", errorMsg: data.message || "Failed to close case.", outcome: "next" });
        return;
      }
      updateRowState(row, {
        status: "closed",
        closed: true,
        closeReason,
        errorMsg: null,
        closeUndoDeadline: data.undoSeconds ? Date.now() + data.undoSeconds * 1000 : null,
        closeUndoError: null,
      });
    } catch {
      updateRowState(row, { status: "error", errorMsg: "Network error.", outcome: "next" });
    }
  }

  function handleOutcomeChange(row, value) {
    if (value === "next") {
      updateRowState(row, { outcome: "next" });
      return;
    }
    const confirmed = window.confirm(`Mark this case as disposed (${value})?`);
    if (!confirmed) {
      updateRowState(row, { outcome: "next" });
      return;
    }
    updateRowState(row, { outcome: value });
    closeCase(row, value);
  }

  async function handleReopen(row) {
    try {
      const res = await sheetFetch("/sheet/reopen", token, {
        method: "POST",
        body: JSON.stringify({ caseId: row.id }),
      });
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        updateRowState(row, { closeUndoError: data.message || "Cannot undo — already final." });
        return;
      }
      if (!res.ok) {
        updateRowState(row, { closeUndoError: data.message || "Reopen failed." });
        return;
      }
      updateRowState(row, {
        status: "idle",
        closed: false,
        closeReason: null,
        outcome: "next",
        closeUndoDeadline: null,
        closeUndoError: null,
        errorMsg: null,
      });
    } catch {
      updateRowState(row, { closeUndoError: "Network error." });
    }
  }

  function handleDateChange(row, value) {
    const updated = { ...row, nextDate: value, status: "idle", errorMsg: null };
    updateRowState(row, updated);
    maybeAutosave(updated);
  }

  function handlePhoneChange(row, raw) {
    const digits = raw.replace(/\D/g, "").slice(0, 10);
    const updated = { ...row, phone: digits, status: "idle", errorMsg: null };
    updateRowState(row, updated);
    maybeAutosave(updated);
  }

  function handleNameChange(row, value) {
    updateRowState(row, { name: value });
  }

  function handleStepChange(row, value) {
    const updated = { ...row, step: value };
    updateRowState(row, updated);
    if (value !== "Other") {
      maybeAutosaveStep(updated);
    }
  }

  function handleStepOtherChange(row, value) {
    updateRowState(row, { stepOther: value.slice(0, 60) });
  }

  function handleStepOtherBlur(row) {
    maybeAutosaveStep(row);
  }

  async function handleUndo(row) {
    try {
      const res = await sheetFetch("/sheet/undo", token, {
        method: "POST",
        body: JSON.stringify({ caseId: row.id }),
      });
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      if (res.status === 409) {
        updateRowState(row, { undoError: "Already sent — cannot undo." });
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        updateRowState(row, { undoError: data.message || "Undo failed." });
        return;
      }
      updateRowState(row, {
        status: "idle",
        errorMsg: null,
        undoError: null,
        notifyIn: null,
        notifyDeadline: null,
      });
    } catch {
      updateRowState(row, { undoError: "Network error." });
    }
  }

  if (expired) {
    return (
      <div style={{ maxWidth: 480, margin: "80px auto", padding: "0 16px", textAlign: "center" }}>
        <p style={{ color: "#64748b", fontSize: 15 }}>
          This link has expired. Send hi to the bot for a new link.
        </p>
      </div>
    );
  }

  const doneCount = cases.filter((c) => c.status === "saved" || c.closed).length;
  const needDateCount = cases.filter((c) => !c.closed && c.status !== "saved" && !c.nextDate).length;
  const needPhoneCount = cases.filter(
    (c) => !c.closed && c.status !== "saved" && c.nextDate && !c.client && (c.phone || "").length < 10
  ).length;

  const overdueTotal = bandTotals[band];
  const overdueHasMore = overdueLoading ? false : typeof overdueTotal !== "number" || overdueCases.length < overdueTotal;

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px" }}>
      <h2 style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", marginBottom: 4 }}>📋 Hearing Sheet</h2>
      {lawyer && <p style={{ color: "#64748b", fontSize: 14, marginBottom: 20 }}>{lawyer}</p>}

      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <button onClick={() => setView("today")} style={tabButtonStyle(view === "today")}>Today</button>
        <button onClick={() => setView("overdue")} style={tabButtonStyle(view === "overdue")}>Overdue</button>
      </div>

      {view === "today" ? (
        <>
          <div style={{ ...card, marginBottom: 20, display: "flex", flexDirection: isMobile ? "column" : "row", gap: 14, alignItems: isMobile ? "stretch" : "center", justifyContent: "space-between" }}>
            <div>
              <label style={label}>Date</label>
              <input type="date" style={fieldStyle} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div style={{ fontSize: 13, color: "#475569" }}>
              <strong style={{ color: "#15803d" }}>{doneCount} done</strong>
              {", "}
              <strong style={{ color: "#b45309" }}>{needDateCount} need a date</strong>
              {", "}
              <strong style={{ color: "#b45309" }}>{needPhoneCount} need a phone</strong>
            </div>
          </div>

          {loading ? (
            <p style={{ color: "#94a3b8" }}>Loading…</p>
          ) : loadError ? (
            <p style={{ color: "#b91c1c" }}>⚠️ {loadError}</p>
          ) : cases.length === 0 ? (
            <p style={{ color: "#94a3b8" }}>No cases listed for this date.</p>
          ) : isMobile ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {cases.map((row) => (
                <div key={row.id} style={rowCardStyle(row)}>
                  <RowFields
                    row={row}
                    stacked
                    onOutcomeChange={handleOutcomeChange}
                    onDateChange={handleDateChange}
                    onStepChange={handleStepChange}
                    onStepOtherChange={handleStepOtherChange}
                    onStepOtherBlur={handleStepOtherBlur}
                    onNameChange={handleNameChange}
                    onPhoneChange={handlePhoneChange}
                  />
                  <StatusBlock row={row} onReopen={handleReopen} onUndo={handleUndo} />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 10, padding: "0 14px" }}>
                {["Case Number", "Title", "Today's Hearing", "Outcome", "Next Hearing", "Next Step", "Client Name", "Client Phone"].map((h) => (
                  <div key={h} style={label}>{h}</div>
                ))}
              </div>
              {cases.map((row) => (
                <div key={row.id} style={rowCardStyle(row)}>
                  <RowFields
                    row={row}
                    stacked={false}
                    onOutcomeChange={handleOutcomeChange}
                    onDateChange={handleDateChange}
                    onStepChange={handleStepChange}
                    onStepOtherChange={handleStepOtherChange}
                    onStepOtherBlur={handleStepOtherBlur}
                    onNameChange={handleNameChange}
                    onPhoneChange={handlePhoneChange}
                  />
                  <StatusBlock row={row} onReopen={handleReopen} onUndo={handleUndo} />
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div style={{ ...card, marginBottom: 16 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={notifyEnabled}
                onChange={(e) => setNotifyEnabled(e.target.checked)}
                style={{ width: 18, height: 18 }}
              />
              <span style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>Send new date to client</span>
            </label>
            <p style={{ fontSize: 12, color: "#64748b", marginTop: 6, marginLeft: 28 }}>
              {notifyEnabled
                ? "On: the client will be notified of the new date."
                : "Off: dates are saved only. Clients are not messaged."}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
            {OVERDUE_BANDS.map((b) => (
              <button key={b.value} onClick={() => setBand(b.value)} style={subTabButtonStyle(band === b.value)}>
                {b.label}{typeof bandTotals[b.value] === "number" ? ` (${bandTotals[b.value]})` : ""}
              </button>
            ))}
          </div>

          {overdueLoading && overdueCases.length === 0 ? (
            <p style={{ color: "#94a3b8" }}>Loading…</p>
          ) : overdueLoadError ? (
            <p style={{ color: "#b91c1c" }}>⚠️ {overdueLoadError}</p>
          ) : overdueCases.length === 0 ? (
            <p style={{ color: "#94a3b8" }}>No overdue cases in this range.</p>
          ) : isMobile ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {overdueCases.map((row) => (
                <div key={row.id} style={rowCardStyle(row)}>
                  <RowFields
                    row={row}
                    stacked
                    overdueMode
                    onOutcomeChange={handleOutcomeChange}
                    onDateChange={handleDateChange}
                    onStepChange={handleStepChange}
                    onStepOtherChange={handleStepOtherChange}
                    onStepOtherBlur={handleStepOtherBlur}
                    onNameChange={handleNameChange}
                    onPhoneChange={handlePhoneChange}
                  />
                  <StatusBlock row={row} onReopen={handleReopen} onUndo={handleUndo} onSendToClient={handleSendToClient} />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 10, padding: "0 14px" }}>
                {["Case Number", "Title", "Today's Hearing", "Outcome", "Next Hearing", "Next Step", "Client Name", "Client Phone"].map((h) => (
                  <div key={h} style={label}>{h}</div>
                ))}
              </div>
              {overdueCases.map((row) => (
                <div key={row.id} style={rowCardStyle(row)}>
                  <RowFields
                    row={row}
                    stacked={false}
                    overdueMode
                    onOutcomeChange={handleOutcomeChange}
                    onDateChange={handleDateChange}
                    onStepChange={handleStepChange}
                    onStepOtherChange={handleStepOtherChange}
                    onStepOtherBlur={handleStepOtherBlur}
                    onNameChange={handleNameChange}
                    onPhoneChange={handlePhoneChange}
                  />
                  <StatusBlock row={row} onReopen={handleReopen} onUndo={handleUndo} onSendToClient={handleSendToClient} />
                </div>
              ))}
            </div>
          )}

          {!overdueLoadError && overdueCases.length > 0 && overdueHasMore && (
            <div style={{ textAlign: "center", marginTop: 14 }}>
              <button
                onClick={() => loadOverdueCases(band, overdueSkip, true)}
                disabled={overdueLoading}
                style={tabButtonStyle(false)}
              >
                {overdueLoading ? "Loading…" : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
