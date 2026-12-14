import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, fetchServers, type ServerItem } from './api';

const STORAGE_KEY = 'assisten_plenger_active_server_id';

interface ActiveServerContextValue {
  servers: ServerItem[];
  activeServer: ServerItem | null;
  activeServerId: number | null;
  setActiveServerId: (id: number) => void;
  isLoading: boolean;
  isError: boolean;
  isUnauthorized: boolean;
  error: Error | null;
  refetch: () => void;
}

const ActiveServerContext = createContext<ActiveServerContextValue | null>(null);

export function ActiveServerProvider({ children }: { children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return null;
      const parsed = Number(saved);
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['servers'],
    queryFn: fetchServers,
    retry: (count, err) => {
      if (err instanceof ApiError && err.status === 401) return false;
      return count < 1;
    },
  });

  const servers = data?.servers ?? [];
  const isUnauthorized = error instanceof ApiError && error.status === 401;

  const activeServer = useMemo(() => {
    if (servers.length === 0) return null;
    if (selectedId) {
      const found = servers.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return servers[0];
  }, [servers, selectedId]);

  useEffect(() => {
    if (activeServer && activeServer.id !== selectedId) {
      setSelectedId(activeServer.id);
      try {
        localStorage.setItem(STORAGE_KEY, String(activeServer.id));
      } catch {
        // ignore storage errors
      }
    }
  }, [activeServer, selectedId]);

  const setActiveServerId = (id: number) => {
    setSelectedId(id);
    try {
      localStorage.setItem(STORAGE_KEY, String(id));
    } catch {
      // ignore storage errors
    }
  };

  return (
    <ActiveServerContext.Provider
      value={{
        servers,
        activeServer,
        activeServerId: activeServer?.id ?? null,
        setActiveServerId,
        isLoading,
        isError,
        isUnauthorized,
        error: error instanceof Error ? error : null,
        refetch: () => void refetch(),
      }}
    >
      {children}
    </ActiveServerContext.Provider>
  );
}

export function useActiveServer() {
  const ctx = useContext(ActiveServerContext);
  if (!ctx) {
    throw new Error('useActiveServer must be used inside ActiveServerProvider');
  }
  return ctx;
}
