"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark,
  Calculator,
  CircleHelp,
  Compass,
  LogOut,
  MessageCircle,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { authClient } from "@frontend/lib/auth-client";
import { BrandLogo } from "@frontend/components/brand-logo";

const navigation = [
  { label: "Home", href: "/", icon: Compass },
  { label: "Markets", href: "/markets", icon: TrendingUp },
  { label: "Watchlist", href: "/watchlist", icon: Bookmark },
  { label: "My Portfolio", href: "/portfolio", icon: WalletCards },
  { label: "Optimizer", href: "/optimizer", icon: SlidersHorizontal },
  { label: "Tax", href: "/tax", icon: Calculator },
  { label: "AI Assistant", href: "/assistant", icon: MessageCircle },
];

export function AppSidebar({ note }: { note?: string }) {
  const pathname = usePathname();
  const { data: session } = authClient.useSession();

  return (
    <>
      <div className="mobile-header">
        <Link className="brand" href="/" style={{ padding: 0 }}>
          <BrandLogo />
        </Link>
        <div className="mobile-header-actions">
          {session ? (
            <Link className="icon-button" href="/settings" aria-label="Settings" title="Settings">
              <Settings size={16} />
            </Link>
          ) : (
            <Link className="button-secondary" href="/login">
              Sign in
            </Link>
          )}
        </div>
      </div>

      <aside className="sidebar">
      <Link className="brand" href="/">
        <BrandLogo />
      </Link>
      <div className="nav-label">Workspace</div>
      <nav className="nav-list" aria-label="Primary navigation">
        {navigation.map(({ label, href, icon: Icon }) => {
          const isActive =
            href === "/"
              ? pathname === "/"
              : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={label}
              href={href}
              className={`nav-item ${isActive ? "active" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon size={17} strokeWidth={1.8} />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <div className="note-icon">
            <ShieldCheck size={15} />
          </div>
          <p>
            <strong>Evidence before estimates.</strong>
            <br />
            {note ?? "MoneyFeed shows data only when a verified or configured source is available."}
          </p>
        </div>
        <div className="profile-row">
          <div className="avatar">
            {session?.user.name?.slice(0, 2).toUpperCase() ?? "MF"}
          </div>
          <div className="profile-copy">
            <strong>{session?.user.name ?? "Guest session"}</strong>
            <span>
              {session?.user.email ?? (
                <Link href="/login" style={{ color: "var(--green)" }}>
                  Sign in to personalize
                </Link>
              )}
            </span>
          </div>
          {session ? (
            <>
              <Link className="icon-button" href="/settings" aria-label="Settings" title="Settings">
                <Settings size={15} />
              </Link>
              <button
                className="icon-button"
                aria-label="Sign out"
                title="Sign out"
                onClick={() => void authClient.signOut().then(() => window.location.reload())}
              >
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <Link className="icon-button" href="/login" aria-label="Sign in" title="Sign in">
              <CircleHelp size={16} />
            </Link>
          )}
        </div>
      </div>
    </aside>
    </>
  );
}
