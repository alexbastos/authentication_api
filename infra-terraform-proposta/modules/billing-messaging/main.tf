# Mensageria do serviço de cobrança:
#   webhook (ALB -> billing-api) grava evento e publica na fila -> billing-worker processa
#   billing-worker publica subscription.* no barramento -> APIs dos produtos invalidam cache

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

variable "name" {
  type = string
}

variable "max_receive_count" {
  type    = number
  default = 5
}

variable "visibility_timeout_seconds" {
  type    = number
  default = 120
}

resource "aws_sqs_queue" "webhook_dlq" {
  name                      = "${var.name}-payment-webhooks-dlq"
  message_retention_seconds = 1209600 # 14 dias para reprocessamento manual
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "webhook" {
  name                       = "${var.name}-payment-webhooks"
  visibility_timeout_seconds = var.visibility_timeout_seconds
  message_retention_seconds  = 345600 # 4 dias
  receive_wait_time_seconds  = 20
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.webhook_dlq.arn
    maxReceiveCount     = var.max_receive_count
  })
}

resource "aws_sqs_queue_redrive_allow_policy" "dlq" {
  queue_url = aws_sqs_queue.webhook_dlq.id
  redrive_allow_policy = jsonencode({
    redrivePermission = "byQueue"
    sourceQueueArns   = [aws_sqs_queue.webhook.arn]
  })
}

resource "aws_cloudwatch_event_bus" "commerce" {
  name = "${var.name}-commerce"
}

# Arquivo de eventos para replay (ex.: produto ficou fora e precisa reconstruir cache).
resource "aws_cloudwatch_event_archive" "commerce" {
  name             = "${var.name}-commerce"
  event_source_arn = aws_cloudwatch_event_bus.commerce.arn
  retention_days   = 30
}

output "webhook_queue_arn" {
  value = aws_sqs_queue.webhook.arn
}

output "webhook_queue_url" {
  value = aws_sqs_queue.webhook.id
}

output "webhook_queue_name" {
  value = aws_sqs_queue.webhook.name
}

output "webhook_dlq_name" {
  value = aws_sqs_queue.webhook_dlq.name
}

output "event_bus_name" {
  value = aws_cloudwatch_event_bus.commerce.name
}

output "event_bus_arn" {
  value = aws_cloudwatch_event_bus.commerce.arn
}
