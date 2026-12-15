-- Supply the dedicated unprivileged login via psql -v reporting_role=...
GRANT USAGE ON SCHEMA public TO :"reporting_role";
GRANT SELECT ON public.report_registrations, public.report_appointments,
  public.report_collections TO :"reporting_role";
