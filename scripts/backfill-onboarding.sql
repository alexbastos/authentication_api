-- Backfill de onboarding (E2).
-- Marca como concluído o onboarding de quem já pertence a uma organização ativa.
-- Idempotente: só toca linhas com onboarding_completed_at NULL; reexecutar não altera datas.
-- Ordem de deploy: migrate -> deploy da API -> este script -> queries de verificação (abaixo).

BEGIN;

UPDATE users u
SET onboarding_completed_at = now()
WHERE u.onboarding_completed_at IS NULL
  AND EXISTS (
    SELECT 1
    FROM organization_members m
    JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_id = u.id
      AND o.is_active
  );

COMMIT;

-- ============================================================================
-- VERIFICATION (read-only)
-- Execute separadamente, depois do COMMIT. Somente SELECT.
-- ============================================================================

-- Portão E2: deve retornar 0.
SELECT count(*) AS pending_with_active_org
FROM users u
WHERE u.onboarding_completed_at IS NULL
  AND EXISTS (
    SELECT 1
    FROM organization_members m
    JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_id = u.id
      AND o.is_active
  );

-- Informativo: usuários concluídos x pendentes.
SELECT
  count(*) FILTER (WHERE onboarding_completed_at IS NOT NULL) AS completed,
  count(*) FILTER (WHERE onboarding_completed_at IS NULL) AS pending
FROM users;
