import { useQuery } from '@tanstack/react-query';
import { fetchPublicCatalog } from '@/lib/api';

export function useCatalog() {
  return useQuery({
    queryKey: ['public-catalog'],
    queryFn: fetchPublicCatalog,
    staleTime: 60_000,
  });
}
