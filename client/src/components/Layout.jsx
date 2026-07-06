import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { getCurrentUser } from '../api/client';

// Which roles can see which pages. Backend enforces the same policy
// (requireRole middleware) - this only aligns the UI with it.
const NAV_ITEMS = [
  {
    to: '/', label: 'District Overview', end: true,
    roles: ['Investigator', 'Analyst', 'Policymaker']
  },
  {
    to: '/hotspots', label: 'Hotspot Map',
    roles: ['Investigator', 'Analyst', 'Policymaker']
  },
  {
    to: '/network', label: 'Network Analysis',
    roles: ['Investigator', 'Analyst']
  },   // PII view - not for Policymaker
  {
    to: '/trends', label: 'Trend Analytics',
    roles: ['Investigator', 'Analyst', 'Policymaker']
  },
  {
    to: '/risk', label: 'Risk Forecast',
    roles: ['Investigator', 'Analyst', 'Policymaker']
  },
];

const LOGIN_URL =
  'https://project-rainfall-60076491659.development.catalystserverless.in/__catalyst/auth/login';

export default function Layout() {
  const [authState, setAuthState] = useState('checking'); // checking | authed | unauthed
  const [user, setUser] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getCurrentUser()
      .then((res) => {
        if (cancelled) return;
        setUser(res.data);
        setAuthState('authed');
      })
      .catch(() => {
        if (cancelled) return;
        setAuthState('unauthed');
      });
    return () => { cancelled = true; };
  }, []);

  const handleLogout = () => {
    const redirectURL = window.location.origin + '/app/';
    if (window.catalyst && window.catalyst.auth) {
      window.catalyst.auth.signOut(redirectURL);
    } else {
      // SDK not loaded - fall back to reloading; session remains, but this
      // should not happen when the SDK scripts are present in index.html.
      console.error('Catalyst SDK not available for signOut');
      window.location.href = redirectURL;
    }
  };

  if (authState === 'checking') {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', fontFamily: 'Inter, sans-serif', color: '#12233A'
      }}>
        Checking authentication…
      </div>
    );
  }

  if (authState === 'unauthed') {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', height: '100vh',
        background: '#12233A',
        fontFamily: 'Inter, sans-serif', color: '#fff',
        gap: '1.25rem', textAlign: 'center', padding: '1.5rem'
      }}>
        <img
          src="/app/emblem.png"
          alt="Karnataka State Police emblem"
          style={{ width: 132, height: 'auto', marginBottom: '0.25rem' }}
        />
        <div style={{
          fontFamily: 'Barlow Condensed, sans-serif',
          fontSize: '2rem', fontWeight: 700, letterSpacing: '0.03em',
          textTransform: 'uppercase', lineHeight: 1.1
        }}>
          Karnataka State Police
        </div>
        <div style={{
          fontFamily: 'JetBrains Mono, monospace', fontSize: '0.8rem',
          letterSpacing: '0.12em', textTransform: 'uppercase',
          color: '#8FA3BC', marginTop: '-0.5rem'
        }}>
          Crime Intelligence Platform
        </div>
        <div style={{
          fontFamily: 'Inter, sans-serif', fontSize: '0.82rem',
          color: '#6E82A0', marginTop: '-0.75rem', letterSpacing: '0.02em'
        }}>
          State Crime Records Bureau
        </div>
        <div style={{ fontSize: '1rem', color: '#C5D2E0', maxWidth: 360 }}>
          Secure access. Sign in with your authorised credentials to continue.
        </div>
        <a
          href={LOGIN_URL}
          style={{
            background: '#fff', color: '#12233A', padding: '0.8rem 2.4rem',
            borderRadius: '6px', textDecoration: 'none', fontWeight: 700,
            fontSize: '0.95rem', letterSpacing: '0.02em', marginTop: '0.5rem'
          }}
        >
          Sign In
        </a>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter(
    (item) => user && item.roles.includes(user.role)
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <img src="/app/emblem.png" alt="" className="sidebar-emblem" />
            <div>
              <div className="eyebrow">Karnataka State Police</div>
              <h1>Crime Intelligence</h1>
            </div>
          </div>
        </div>
        <nav className="sidebar-nav">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          {user && (
            <div style={{ marginBottom: '0.6rem', fontSize: '0.8rem', opacity: 0.9 }}>
              {user.email}<br />
              <strong>{user.role}</strong>
            </div>
          )}
          <button
            onClick={handleLogout}
            style={{
              width: '100%', padding: '0.5rem', marginBottom: '0.6rem',
              background: 'transparent', color: 'inherit',
              border: '1px solid rgba(255,255,255,0.35)', borderRadius: '4px',
              cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.85rem'
            }}
          >
            Log out
          </button>
          SCRB Strategic Intelligence Hub
        </div>
      </aside>
      <main className="main-content">
        <Outlet context={{ user }} />
      </main>
    </div>
  );
}