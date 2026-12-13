module "alarms" {
  source         = "../modules/alarms"
  name           = local.name
  alarm_email    = var.alarm_email
  alb_arn_suffix = module.edge.alb_arn_suffix

  target_groups = merge(
    { auth-api = module.auth_api.target_group_arn_suffix },
    var.enable_billing ? { billing-api = module.billing_api[0].target_group_arn_suffix } : {}
  )

  # Metas do ADR-002 (ajustar quando aprovadas).
  latency_p95_seconds = { auth-api = 0.3, billing-api = 1.5 }

  rds_instances = merge(
    { auth = module.auth_db.instance_id },
    var.enable_billing ? { billing = module.billing_db[0].instance_id } : {}
  )

  webhook_queue_name = var.enable_billing ? module.billing_messaging[0].webhook_queue_name : null
  webhook_dlq_name   = var.enable_billing ? module.billing_messaging[0].webhook_dlq_name : null
}
