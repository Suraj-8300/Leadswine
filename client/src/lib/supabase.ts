import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const UPI_VPA = import.meta.env.VITE_UPI_VPA || '9022105175-2@axl';
export const UPI_PAYEE_NAME = import.meta.env.VITE_UPI_PAYEE_NAME || 'LeadsWine';
export const BASE_PRICE_INR = Number(import.meta.env.VITE_BASE_PRICE_INR || 1000);

export const supabase = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'placeholder-key'
);

export async function callFn<T = any>(name: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Please sign in with Google first.');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: options.method || 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}
