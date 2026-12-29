import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export async function logAudit(
  adminClient: SupabaseClient,
  actorId: string | null,
  actorEmail: string | null,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
): Promise<void> {
  await adminClient.from('audit_logs').insert({
    actor_id: actorId,
    actor_email: actorEmail ?? 'system',
    action,
    target_type: targetType,
    target_id: targetId,
    details,
  });
}
