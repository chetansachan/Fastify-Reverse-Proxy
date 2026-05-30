import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { useAdminToken } from '../admin/session';
import { TooltipProvider } from '../components/ui/tooltip';
import { Toaster } from '../components/ui/toast';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 1_000,
    },
  },
});

function AdminTokenSync() {
  const token = useAdminToken();
  const client = useQueryClient();

  useEffect(() => {
    void client.invalidateQueries({ queryKey: ['admin'] });
  }, [token, client]);

  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AdminTokenSync />
      <TooltipProvider delayDuration={200} skipDelayDuration={300}>
        {children}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
