import React from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { AmbientBackground } from './AmbientBackground';
import { useAuth } from '../../contexts/AuthContext';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';
import { BookOpen, LayoutDashboard, LogOut, MessageCircleQuestion, PlusCircle } from 'lucide-react';

export const AdminLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isBuilder = location.pathname.startsWith('/admin/builder');

  // Questions students have sent to a teacher and that nobody has answered yet
  const { data: awaitingQuestions = 0 } = useQuery({
    queryKey: ['admin-doubts-count'],
    queryFn: async () => ((await api.get('/doubts/admin/count')).data.data?.awaiting as number) || 0,
    refetchInterval: 60000,
  });

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const linkStyle = ({ isActive }: { isActive: boolean }): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 14px',
    borderRadius: '10px',
    textDecoration: 'none',
    fontWeight: 600,
    fontSize: '0.9rem',
    color: isActive ? 'var(--on-accent)' : 'var(--text-secondary)',
    background: isActive ? 'var(--accent)' : 'transparent',
  });

  return (
    <>
      <AmbientBackground />
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          zIndex: 1,
          background: 'var(--bg-primary)',
        }}
      >
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 50,
            backdropFilter: 'blur(16px)',
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-color)',
            padding: '12px 28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '24px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '28px' }}>
            <Link to="/admin" style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }}>
              <img
                src="/logo.png"
                alt="MARS"
                style={{
                  height: '32px',
                  borderRadius: '6px',
                  background: '#ffffff',
                  padding: '2px 8px',
                  objectFit: 'contain',
                  boxShadow: 'var(--logo-glow)',
                }}
              />
              <span style={{ marginLeft: '12px', fontWeight: 800, color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                Admin Console
              </span>
            </Link>

            <nav style={{ display: 'flex', gap: '6px' }}>
              <NavLink to="/admin" end style={linkStyle}>
                <LayoutDashboard size={16} /> Dashboard
              </NavLink>
              <NavLink to="/admin/builder" style={linkStyle}>
                <PlusCircle size={16} /> New Course
              </NavLink>
              <NavLink to="/admin/questions" style={linkStyle}>
                <MessageCircleQuestion size={16} /> Student questions
                {awaitingQuestions > 0 && (
                  <span
                    aria-label={`${awaitingQuestions} awaiting a reply`}
                    style={{
                      minWidth: 20,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: 'var(--error)',
                      color: '#fff',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textAlign: 'center',
                    }}
                  >
                    {awaitingQuestions}
                  </span>
                )}
              </NavLink>
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              <BookOpen size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {user?.name || 'Admin'}
            </span>
            <button
              onClick={handleLogout}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--error-light)',
                color: 'var(--error)',
                fontWeight: 700,
                fontSize: '0.82rem',
                border: '1px solid var(--error)',
                cursor: 'pointer',
              }}
            >
              <LogOut size={14} /> Log Out
            </button>
          </div>
        </header>

        <main
          style={{
            flex: 1,
            padding: isBuilder ? 0 : '24px 32px 48px',
            maxWidth: isBuilder ? '100%' : '1540px',
            width: '100%',
            margin: isBuilder ? 0 : '0 auto',
            height: isBuilder ? 'calc(100vh - 57px)' : undefined,
            overflow: isBuilder ? 'hidden' : undefined,
          }}
        >
          {children}
        </main>
      </div>
    </>
  );
};
