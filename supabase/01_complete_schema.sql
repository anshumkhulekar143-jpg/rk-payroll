-- supabase/01_complete_schema.sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE subscription_status AS ENUM ('trial', 'active', 'past_due', 'suspended');
CREATE TYPE tenant_role AS ENUM ('super_admin', 'company_admin', 'hr_operator');

-- 1. Companies (Multi-Tenant + Multi-Branch + Subscription Gate)
CREATE TABLE public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL,
  address_line TEXT,
  sambhaji_nagar_address TEXT,
  pf_establishment_code TEXT,
  esic_employer_code TEXT,
  pant_nagar_address TEXT,
  pant_nagar_pf_code TEXT,
  pant_nagar_esic_code TEXT,
  pan_or_tan TEXT,
  pf_wage_ceiling INTEGER NOT NULL DEFAULT 25000,
  esic_wage_limit INTEGER NOT NULL DEFAULT 21000,

  sub_status subscription_status NOT NULL DEFAULT 'trial',
  plan_name TEXT NOT NULL DEFAULT 'Multi-Branch Payroll SaaS (MH + UK)',
  valid_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  last_payment_ref TEXT,
  last_verified_at TIMESTAMPTZ,
  suspended_reason TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. User-to-Company Role Mapping
CREATE TABLE public.company_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id UUID REFERENCES public.companies(id) ON DELETE CASCADE,
  role tenant_role NOT NULL DEFAULT 'company_admin',
  full_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, company_id)
);

-- 3. Monthly Payroll Runs
CREATE TABLE public.payroll_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  wage_month INTEGER NOT NULL CHECK (wage_month BETWEEN 1 AND 12),
  wage_year INTEGER NOT NULL CHECK (wage_year >= 2020),
  pf_ceiling_applied INTEGER NOT NULL DEFAULT 25000,
  total_employees INTEGER NOT NULL DEFAULT 0,
  total_gross NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_emp_pf NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_empr_pf_eps NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_emp_esic NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_empr_esic NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_pt NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_lwf NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_net_payable NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, wage_month, wage_year)
);

-- 4. Monthly Payroll Line Items (Branch-Aware)
CREATE TABLE public.payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_run_id UUID NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  emp_code TEXT NOT NULL,
  member_name TEXT NOT NULL,
  uan TEXT,
  esic_ip_number TEXT,
  branch_location TEXT NOT NULL DEFAULT 'SAMBHAJI_NAGAR',
  state_code TEXT NOT NULL DEFAULT 'MH',
  days_in_month INTEGER NOT NULL,
  paid_days NUMERIC(5, 2) NOT NULL,
  ncp_days INTEGER NOT NULL DEFAULT 0,

  earned_basic NUMERIC(12, 2) NOT NULL DEFAULT 0,
  earned_da NUMERIC(12, 2) NOT NULL DEFAULT 0,
  earned_hra NUMERIC(12, 2) NOT NULL DEFAULT 0,
  earned_special_allowance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  overtime_wages NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gross_earnings NUMERIC(12, 2) NOT NULL DEFAULT 0,

  epf_wages NUMERIC(12, 2) NOT NULL DEFAULT 0,
  eps_wages NUMERIC(12, 2) NOT NULL DEFAULT 0,
  edli_wages NUMERIC(12, 2) NOT NULL DEFAULT 0,
  emp_pf NUMERIC(12, 2) NOT NULL DEFAULT 0,
  emp_esic NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pt NUMERIC(12, 2) NOT NULL DEFAULT 0,
  emp_lwf NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tds NUMERIC(12, 2) NOT NULL DEFAULT 0,
  other_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_payable NUMERIC(12, 2) NOT NULL DEFAULT 0,

  empr_eps NUMERIC(12, 2) NOT NULL DEFAULT 0,
  empr_pf_diff NUMERIC(12, 2) NOT NULL DEFAULT 0,
  empr_edli NUMERIC(12, 2) NOT NULL DEFAULT 0,
  empr_pf_admin NUMERIC(12, 2) NOT NULL DEFAULT 0,
  empr_esic NUMERIC(12, 2) NOT NULL DEFAULT 0,
  empr_lwf NUMERIC(12, 2) NOT NULL DEFAULT 0,

  bank_account_number TEXT,
  ifsc_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payroll_runs_company ON public.payroll_runs(company_id, wage_year DESC, wage_month DESC);
CREATE INDEX idx_payroll_items_run ON public.payroll_items(payroll_run_id);

-- Security Helper Functions
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.company_users WHERE user_id = auth.uid() AND role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.user_company_ids()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT company_id FROM public.company_users WHERE user_id = auth.uid() AND company_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.is_subscription_active(target_company_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.companies
    WHERE id = target_company_id AND sub_status IN ('trial', 'active') AND valid_until >= NOW()
  );
$$;

-- Super-Admin RPC to Link Client Login by Email
CREATE OR REPLACE FUNCTION public.assign_tenant_user_by_email(
  target_company_id UUID,
  user_email TEXT,
  assigned_role tenant_role DEFAULT 'company_admin',
  user_full_name TEXT DEFAULT NULL
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  found_user_id UUID;
  membership_id UUID;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Access denied: Super-Admin privileges required.';
  END IF;

  SELECT id INTO found_user_id FROM auth.users WHERE LOWER(email) = LOWER(TRIM(user_email)) LIMIT 1;

  IF found_user_id IS NULL THEN
    RAISE EXCEPTION 'No registered login found for email "%". Ask the client to sign up first.', user_email;
  END IF;

  INSERT INTO public.company_users (user_id, company_id, role, full_name)
  VALUES (found_user_id, target_company_id, assigned_role, user_full_name)
  ON CONFLICT (user_id, company_id)
  DO UPDATE SET role = EXCLUDED.role, full_name = COALESCE(EXCLUDED.full_name, public.company_users.full_name)
  RETURNING id INTO membership_id;

  RETURN membership_id;
END;
$$;

-- Enable RLS
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admin full companies" ON public.companies FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
CREATE POLICY "Tenant view own company" ON public.companies FOR SELECT USING (id IN (SELECT public.user_company_ids()));
CREATE POLICY "Tenant update own active company" ON public.companies FOR UPDATE USING (id IN (SELECT public.user_company_ids()) AND public.is_subscription_active(id));

CREATE POLICY "Super admin full company_users" ON public.company_users FOR ALL USING (public.is_super_admin());
CREATE POLICY "User view own membership" ON public.company_users FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Tenant read payroll_runs" ON public.payroll_runs FOR SELECT USING (public.is_super_admin() OR company_id IN (SELECT public.user_company_ids()));
CREATE POLICY "Tenant write active payroll_runs" ON public.payroll_runs FOR ALL USING (public.is_super_admin() OR (company_id IN (SELECT public.user_company_ids()) AND public.is_subscription_active(company_id))) WITH CHECK (public.is_super_admin() OR (company_id IN (SELECT public.user_company_ids()) AND public.is_subscription_active(company_id)));

CREATE POLICY "Tenant read payroll_items" ON public.payroll_items FOR SELECT USING (public.is_super_admin() OR company_id IN (SELECT public.user_company_ids()));
CREATE POLICY "Tenant write active payroll_items" ON public.payroll_items FOR ALL USING (public.is_super_admin() OR (company_id IN (SELECT public.user_company_ids()) AND public.is_subscription_active(company_id))) WITH CHECK (public.is_super_admin() OR (company_id IN (SELECT public.user_company_ids()) AND public.is_subscription_active(company_id)));

-- Seed OM MAHABALI (Sambhajinagar + Pantnagar)
INSERT INTO public.companies (
  company_name,
  address_line,
  sambhaji_nagar_address,
  pant_nagar_address,
  pf_wage_ceiling,
  sub_status,
  valid_until
) VALUES (
  'OM MAHABALI',
  'Chhatrapati Sambhajinagar, Maharashtra',
  'Chhatrapati Sambhajinagar, Maharashtra',
  'IIE SIDCUL, Pantnagar, Uttarakhand',
  25000,
  'active',
  NOW() + INTERVAL '365 days'
);