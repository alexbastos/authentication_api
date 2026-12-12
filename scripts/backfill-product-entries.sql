-- Backfill de entrada no produto (E3).
-- Registra a entrada ACTIVE no produto informado para cada organização ativa que ainda não tem entrada nele.
-- Uso: psql "$DATABASE_URL" -v product_id=vetorthoplan -f scripts/backfill-product-entries.sql
-- Idempotente: ON CONFLICT DO NOTHING; reexecutar não cria nem altera linhas. Organizações inativas não são tocadas.
-- Ordem de deploy: migrate -> deploy da API (AUTH_PRODUCTS, PRODUCT_ENTRY_ENFORCEMENT=observe) -> este script -> queries de verificação (abaixo).

BEGIN;

INSERT INTO organization_products (id, organization_id, product_id, status, created_by, created_at)
SELECT gen_random_uuid()::text, o.id, :'product_id', 'ACTIVE', o.owner_user_id, now()
FROM organizations o
WHERE o.is_active
ON CONFLICT (organization_id, product_id) DO NOTHING;

COMMIT;

-- ============================================================================
-- VERIFICATION (read-only)
-- Execute separadamente, depois do COMMIT. Somente SELECT.
-- ============================================================================

-- Portão E3: deve retornar 0 (organizações ativas sem entrada no produto).
SELECT count(*) AS active_orgs_without_entry
FROM organizations o
WHERE o.is_active
  AND NOT EXISTS (
    SELECT 1
    FROM organization_products p
    WHERE p.organization_id = o.id
      AND p.product_id = :'product_id'
  );

-- Portão E3: deve retornar 0 (convites pendentes duplicados por organização + e-mail).
SELECT count(*) AS duplicate_pending_invitations
FROM (
  SELECT organization_id, lower(email)
  FROM org_invitations
  WHERE accepted_at IS NULL
    AND revoked_at IS NULL
  GROUP BY organization_id, lower(email)
  HAVING count(*) > 1
) d;

-- Informativo: entradas por produto e situação.
SELECT product_id, status, count(*) AS entries
FROM organization_products
GROUP BY product_id, status
ORDER BY product_id, status;
