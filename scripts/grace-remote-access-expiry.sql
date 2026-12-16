-- Miroir de la migration 0047_remote_access_expiry_grace (src/lib/db/migrations.ts).
update router_port_forwards set expires_at = now() + interval '7 days'
where status = 'active' and expires_at < now();
