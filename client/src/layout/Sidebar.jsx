import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Users, Briefcase, CalendarDays,
  Bell, Scale, Archive, LogOut, ChevronRight, Search, Filter, Mic,
  Menu, X, UserCircle,
} from "lucide-react";
import { isAdmin, isLawyer } from "../utils/roleHelper";
import useIsMobile from "../hooks/useIsMobile";

const Sidebar = () => {
  const location = useLocation();
  const navigate  = useNavigate();
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = () => { if (isMobile) setMobileOpen(false); };

  const menuItems = [
    { name: "Dashboard",      path: "/",              icon: LayoutDashboard },
    ...(isLawyer() || isAdmin() ? [
      { name: "Clients",      path: "/clients",       icon: Users      },
      { name: "Cases",        path: "/cases",         icon: Briefcase  },
      { name: "Calendar",     path: "/calendar",      icon: CalendarDays },
      { name: "History",      path: "/history",       icon: Archive    },
      { name: "Causelist Import", path: "/causelist-import", icon: Search },
      { name: "Case Browser",     path: "/case-browser",     icon: Filter },
      { name: "Voice Phone Fill", path: "/voice-phone",      icon: Mic },
    ] : []),
    { name: "Notifications",  path: "/notifications", icon: Bell       },
    { name: "Profile",        path: "/profile",       icon: UserCircle },
    ...(isAdmin() ? [
      { name: "Admin Panel",  path: "/admin",         icon: Scale      },
    ] : []),
  ];

  const userInfo = JSON.parse(localStorage.getItem("userInfo") || "{}");

  return (
    <>
      {/* Mobile top bar with hamburger — only rendered on small screens */}
      {isMobile && (
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, height: 56,
          background: "#0f2744", display: "flex", alignItems: "center", gap: 12,
          padding: "0 12px", zIndex: 90,
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        }}>
          <button onClick={() => setMobileOpen(true)} aria-label="Open menu" style={{
            width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center",
            background: "transparent", border: "none", color: "#fff", cursor: "pointer", flexShrink: 0,
          }}>
            <Menu size={22} />
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <div style={{
              width: 30, height: 30, borderRadius: 8,
              background: "linear-gradient(135deg,#2563eb,#1d4ed8)",
              display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
            }}>
              <Scale size={16} color="#fff" />
            </div>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              VakilSummons
            </p>
          </div>
        </div>
      )}

      {/* Backdrop behind the open drawer */}
      {isMobile && mobileOpen && (
        <div onClick={() => setMobileOpen(false)} style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 150,
        }} />
      )}

      <aside style={{
        width: 260, minHeight: "100vh", position: "fixed", left: 0, top: 0,
        background: "#0f2744",
        display: "flex", flexDirection: "column",
        borderRight: "1px solid rgba(255,255,255,0.06)",
        zIndex: 100,
        ...(isMobile ? {
          zIndex: 200,
          transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
          transition: "transform 0.25s ease",
          boxShadow: mobileOpen ? "4px 0 24px rgba(0,0,0,0.35)" : "none",
        } : {}),
      }}>

      {/* Logo */}
      <div style={{
        padding: "28px 24px 20px", borderBottom: "1px solid rgba(255,255,255,0.07)",
        display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{
            width: 38, height: 38, borderRadius: 10,
            background: "linear-gradient(135deg,#2563eb,#1d4ed8)",
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            <Scale size={20} color="#fff" />
          </div>
          <div>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#fff", letterSpacing: "-0.3px" }}>VakilSummons</p>
            <p style={{ margin: 0, fontSize: 11, color: "rgba(255,255,255,0.4)", marginTop: 1 }}>Advocate Management</p>
          </div>
        </div>
        {isMobile && (
          <button onClick={() => setMobileOpen(false)} aria-label="Close menu" style={{
            width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center",
            background: "transparent", border: "none", color: "rgba(255,255,255,0.6)", cursor: "pointer", flexShrink: 0,
          }}>
            <X size={20} />
          </button>
        )}
      </div>

      {/* Nav label */}
      <p style={{ margin: "20px 24px 8px", fontSize: 10, fontWeight: 600, letterSpacing: "0.1em",
                  textTransform: "uppercase", color: "rgba(255,255,255,0.3)" }}>
        Navigation
      </p>

      {/* Menu */}
      <nav style={{ flex: 1, padding: "0 12px", display: "flex", flexDirection: "column", gap: 2 }}>
        {menuItems.map((item) => {
          // item.path is a "route inside /dashboard" like "/" or "/clients".
          // Sidebar renders INSIDE the nested /dashboard/* routes, so a
          // leading-slash Link target is absolute to the SITE ROOT, not
          // relative to /dashboard — must build the full real path here.
          const fullPath = item.path === "/" ? "/dashboard" : `/dashboard${item.path}`;
          const active = location.pathname === fullPath;
          const Icon = item.icon;
          return (
            <Link key={item.path} to={fullPath} onClick={closeMobile} style={{ textDecoration: "none" }}>
              <div style={{
                display: "flex", alignItems: "center", gap: 12,
                padding: "10px 14px", borderRadius: 10,
                minHeight: isMobile ? 44 : "auto",
                background: active ? "rgba(37,99,235,0.9)" : "transparent",
                color: active ? "#fff" : "rgba(255,255,255,0.55)",
                transition: "all 0.15s ease",
                cursor: "pointer",
                position: "relative",
              }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = "rgba(255,255,255,0.07)"; e.currentTarget.style.color = "#fff"; }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = "transparent"; if (!active) e.currentTarget.style.color = "rgba(255,255,255,0.55)"; }}
              >
                <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
                <span style={{ fontSize: 13.5, fontWeight: active ? 600 : 400, letterSpacing: "-0.1px" }}>
                  {item.name}
                </span>
                {active && <ChevronRight size={14} style={{ marginLeft: "auto", opacity: 0.7 }} />}
              </div>
            </Link>
          );
        })}
      </nav>

      {/* User + Logout */}
      <div style={{ padding: "12px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
        {/* User card */}
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "10px 12px", borderRadius: 10,
          background: "rgba(255,255,255,0.05)", marginBottom: 8,
        }}>
          <div style={{
            width: 32, height: 32, borderRadius: "50%", flexShrink: 0,
            background: "linear-gradient(135deg,#b45309,#92400e)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 12, fontWeight: 700, color: "#fff",
          }}>
            {(userInfo?.name || "U").charAt(0).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {userInfo?.name || "User"}
            </p>
            <p style={{ margin: 0, fontSize: 11, color: "rgba(255,255,255,0.4)", textTransform: "capitalize" }}>
              {userInfo?.role || "lawyer"}
            </p>
          </div>
        </div>
        {/* Logout */}
        <button onClick={() => { localStorage.removeItem("userInfo"); navigate("/login"); }}
          style={{
            width: "100%", display: "flex", alignItems: "center", gap: 10,
            padding: "10px 14px", borderRadius: 10, cursor: "pointer",
            minHeight: isMobile ? 44 : "auto",
            background: "transparent", border: "1px solid rgba(239,68,68,0.25)",
            color: "rgba(248,113,113,0.85)", fontSize: 13, fontWeight: 500,
            transition: "all 0.15s",
          }}
          onMouseEnter={e => { e.currentTarget.style.background = "rgba(239,68,68,0.15)"; e.currentTarget.style.color = "#f87171"; }}
          onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "rgba(248,113,113,0.85)"; }}
        >
          <LogOut size={15} />
          Sign Out
        </button>
      </div>
      </aside>
    </>
  );
};

export default Sidebar;
