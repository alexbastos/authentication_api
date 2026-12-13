# Alarmes mínimos alinhados aos critérios de operação do plano geral.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "name" {
  type = string
}

variable "alarm_email" {
  type    = string
  default = null
}

variable "alb_arn_suffix" {
  type = string
}

variable "target_groups" {
  description = "serviço => target group arn_suffix"
  type        = map(string)
}

variable "latency_p95_seconds" {
  description = "serviço => limite p95 (s)"
  type        = map(number)
}

variable "rds_instances" {
  type = map(string)
}

variable "webhook_queue_name" {
  type    = string
  default = null
}

variable "webhook_dlq_name" {
  type    = string
  default = null
}

resource "aws_sns_topic" "alarms" {
  name = "${var.name}-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alarm_email != null ? 1 : 0
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

locals {
  actions = [aws_sns_topic.alarms.arn]
}

resource "aws_cloudwatch_metric_alarm" "tg_5xx" {
  for_each            = var.target_groups
  alarm_name          = "${var.name}-${each.key}-5xx"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 10
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions          = { LoadBalancer = var.alb_arn_suffix, TargetGroup = each.value }
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "tg_latency" {
  for_each            = var.target_groups
  alarm_name          = "${var.name}-${each.key}-latency-p95"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "TargetResponseTime"
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 3
  threshold           = lookup(var.latency_p95_seconds, each.key, 1)
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions          = { LoadBalancer = var.alb_arn_suffix, TargetGroup = each.value }
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "tg_unhealthy" {
  for_each            = var.target_groups
  alarm_name          = "${var.name}-${each.key}-unhealthy"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { LoadBalancer = var.alb_arn_suffix, TargetGroup = each.value }
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "rds_cpu" {
  for_each            = var.rds_instances
  alarm_name          = "${var.name}-${each.key}-rds-cpu"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { DBInstanceIdentifier = each.value }
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "rds_storage" {
  for_each            = var.rds_instances
  alarm_name          = "${var.name}-${each.key}-rds-free-storage"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 2147483648 # 2 GiB
  comparison_operator = "LessThanThreshold"
  dimensions          = { DBInstanceIdentifier = each.value }
  alarm_actions       = local.actions
}

# Pagamento confirmado sem processamento: mensagem na DLQ = alguém precisa olhar.
resource "aws_cloudwatch_metric_alarm" "dlq" {
  count               = var.webhook_dlq_name != null ? 1 : 0
  alarm_name          = "${var.name}-payment-webhook-dlq"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { QueueName = var.webhook_dlq_name }
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

# Webhook atrasado: mensagem mais antiga na fila há mais de 5 min.
resource "aws_cloudwatch_metric_alarm" "webhook_age" {
  count               = var.webhook_queue_name != null ? 1 : 0
  alarm_name          = "${var.name}-payment-webhook-age"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateAgeOfOldestMessage"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 300
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { QueueName = var.webhook_queue_name }
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

output "sns_topic_arn" {
  value = aws_sns_topic.alarms.arn
}
