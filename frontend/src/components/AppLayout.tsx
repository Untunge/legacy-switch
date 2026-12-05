import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

interface AppLayoutProps {
  children: React.ReactNode;
}

const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-yellow-300 focus:text-black focus:px-4 focus:py-2 focus:rounded"
      >
        Skip to main content
      </a>
      <header className="border-b border-purple-800 bg-black">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <Link
            to="/dashboard"
            className="text-2xl font-bold text-purple-300"
            aria-label="Legacy Switch dashboard"
          >
            <span aria-hidden="true">🕯️ </span>Legacy Switch
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-6">
            <NavLink
              to="/dashboard"
              className={({ isActive }) =>
                isActive
                  ? 'text-purple-300 underline'
                  : 'text-gray-200 hover:text-purple-300'
              }
            >
              Dashboard
            </NavLink>
            <NavLink
              to="/help"
              className={({ isActive }) =>
                isActive
                  ? 'text-purple-300 underline'
                  : 'text-gray-200 hover:text-purple-300'
              }
            >
              Help
            </NavLink>
            <span className="text-sm text-gray-300">{user?.email}</span>
            <button
              onClick={handleLogout}
              className="px-4 py-2 bg-red-900 hover:bg-red-800 rounded text-sm font-medium transition"
            >
              Logout
            </button>
          </nav>
        </div>
      </header>
      <main id="main-content" className="max-w-7xl mx-auto px-4 py-8">
        {children}
      </main>
    </div>
  );
};

export default AppLayout;
