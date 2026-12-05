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

function rowCardStyle(status) {
  if (status === "saved") return { ...card, background: "#f0fdf4", border: "1.5px solid #86efac" };
  if (status === "error") return { ...card, background: "#fef2f2", border: "1.5px solid #fca5a5" };
  return card;
}

function remainingSeconds(row) {
  if (!row.notifyDeadline) return 0;
  return Math.max(0, Math.ceil((row.notifyDeadline - Date.now()) / 1000));
}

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
      setCases(
        (data.cases || []).map((c) => ({
          id: c.id,
          caseNumber: c.caseNumber,
          caseTitle: c.caseTitle,
          hearingDate: c.hearingDate,
          client: c.client || null,
          nextDate: "",
          name: "",
          phone: "",
          status: "idle",
          errorMsg: null,
          undoError: null,
          notifyIn: null,
          notifyDeadline: null,
        }))
      );
    } catch {
      setLoadError("Network error — could not load cases.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCases(date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  useEffect(() => {
    const anyPending = cases.some((c) => c.notifyDeadline);
    if (!anyPending) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [cases]);

  function setCaseState(id, patch) {
    setCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  async function saveRow(row) {
    setCaseState(row.id, { status: "saving" });
    try {
      const res = await sheetFetch("/sheet/save", token, {
        method: "POST",
        body: JSON.stringify({
          caseId: row.id,
          nextDate: row.nextDate,
          name: row.client ? row.client.name : row.name,
          phone: row.client ? row.client.phone : row.phone,
        }),
      });
      if (res.status === 401) {
        setExpired(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCaseState(row.id, { status: "error", errorMsg: data.message || "Save failed." });
        return;
      }
      setCaseState(row.id, {
        status: "saved",
        errorMsg: null,
        notifyIn: data.notifyIn ?? null,
        notifyDeadline: data.notifyIn ? Date.now() + data.notifyIn * 1000 : null,
      });
    } catch {
      setCaseState(row.id, { status: "error", errorMsg: "Network error." });
    }
  }

  function maybeAutosave(row) {
    if (row.status === "saving" || row.status === "saved") return;
    if (!row.nextDate) return;
    if (!row.client && (row.phone || "").length !== 10) return;
    saveRow(row);
  }

  function handleDateChange(row, value) {
    const updated = { ...row, nextDate: value, status: "idle", errorMsg: null };
    setCaseState(row.id, updated);
    maybeAutosave(updated);
  }

  function handlePhoneChange(row, raw) {
    const digits = raw.replace(/\D/g, "").slice(0, 10);
    const updated = { ...row, phone: digits, status: "idle", errorMsg: null };
    setCaseState(row.id, updated);
    maybeAutosave(updated);
  }

  function handleNameChange(row, value) {
    setCaseState(row.id, { name: value });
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
        setCaseState(row.id, { undoError: "Already sent — cannot undo." });
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCaseState(row.id, { undoError: data.message || "Undo failed." });
        return;
      }
      setCaseState(row.id, {
        status: "idle",
        errorMsg: null,
        undoError: null,
        notifyIn: null,
        notifyDeadline: null,
      });
    } catch {
      setCaseState(row.id, { undoError: "Network error." });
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

  const doneCount = cases.filter((c) => c.status === "saved").length;
  const needDateCount = cases.filter((c) => c.status !== "saved" && !c.nextDate).length;
  const needPhoneCount = cases.filter(
    (c) => c.status !== "saved" && c.nextDate && !c.client && (c.phone || "").length < 10
  ).length;

  const StatusBlock = ({ row }) => {
    if (row.status === "error") {
      return <div style={{ fontSize: 12, color: "#b91c1c", marginTop: 6 }}>⚠️ {row.errorMsg}</div>;
    }
    if (row.status === "saved") {
      const remaining = remainingSeconds(row);
      return (
        <div style={{ fontSize: 12, color: "#15803d", marginTop: 6 }}>
          ✅ Saved
          {remaining > 0 && (
            <>
              {" "}· Client will be notified in {remaining}s —{" "}
              <button
                onClick={() => handleUndo(row)}
                style={{ border: "none", background: "none", color: "#2563eb", fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 12, fontFamily: "inherit" }}
              >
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

  const RowFields = ({ row, stacked }) => {
    const locked = row.status === "saved" || row.status === "saving";
    return (
      <div style={{ display: "grid", gridTemplateColumns: stacked ? "1fr 1fr" : "repeat(6, 1fr)", gap: 10 }}>
        <div>
          <label style={label}>Case Number</label>
          <input style={readOnlyFieldStyle} value={row.caseNumber || ""} readOnly disabled />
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
          <label style={label}>Next Hearing</label>
          <input
            type="date"
            style={fieldStyle}
            value={row.nextDate}
            disabled={locked}
            onChange={(e) => handleDateChange(row, e.target.value)}
          />
        </div>
        <div>
          <label style={label}>Client Name</label>
          <input
            style={row.client ? readOnlyFieldStyle : fieldStyle}
            value={row.client ? row.client.name : row.name}
            disabled={!!row.client || locked}
            onChange={(e) => handleNameChange(row, e.target.value)}
            placeholder={row.client ? "" : "Client name"}
          />
        </div>
        <div>
          <label style={label}>Client Phone</label>
          <input
            style={row.client ? readOnlyFieldStyle : fieldStyle}
            value={row.client ? row.client.phone : row.phone}
            disabled={!!row.client || locked}
            onChange={(e) => handlePhoneChange(row, e.target.value)}
            placeholder={row.client ? "" : "10-digit phone"}
            inputMode="numeric"
          />
        </div>
      </div>
    );
  };

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px" }}>
      <h2 style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", marginBottom: 4 }}>📋 Hearing Sheet</h2>
      {lawyer && <p style={{ color: "#64748b", fontSize: 14, marginBottom: 20 }}>{lawyer}</p>}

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
            <div key={row.id} style={rowCardStyle(row.status)}>
              <RowFields row={row} stacked />
              <StatusBlock row={row} />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 10, padding: "0 14px" }}>
            {["Case Number", "Title", "Today's Hearing", "Next Hearing", "Client Name", "Client Phone"].map((h) => (
              <div key={h} style={label}>{h}</div>
            ))}
          </div>
          {cases.map((row) => (
            <div key={row.id} style={rowCardStyle(row.status)}>
              <RowFields row={row} stacked={false} />
              <StatusBlock row={row} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
