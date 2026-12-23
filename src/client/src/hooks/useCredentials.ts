import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
const credentials = z.object({ masterKey: z.string().min(1) });
export function useCredentials() {
  return useForm({ defaultValues: { masterKey: '' }, resolver: zodResolver(credentials) });
}
