import { createClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

// Extract strictly https://<project-ref>.supabase.co
const cleanedUrl = rawUrl.replace(/\/(rest|auth|storage|realtime)\/v1.*$/i, '').replace(/\/+$/, '');

if (!cleanedUrl || !supabaseAnonKey || cleanedUrl.includes('supabase.com/dashboard')) {
  throw new Error(
    `Invalid VITE_SUPABASE_URL ("${rawUrl}"). It must look like https://xyzcompany.supabase.co`
  );
}

export const supabase = createClient(cleanedUrl, supabaseAnonKey);