# Serviço Fargate genérico. Com listener_arn => API atrás do ALB; sem => worker.
# Também gera uma task definition "one-off" para migrações (aws ecs run-task).

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

data "aws_region" "current" {}

locals {
  has_alb     = var.attach_to_alb
  all_secrets = merge(var.secrets, coalesce(var.migration_secrets, {}), merge([for s in var.sidecar_containers : s.secrets]...))
  secret_arns = distinct([for v in values(local.all_secrets) : regex("^(arn:[^:]+:secretsmanager:[^:]+:[^:]+:secret:[^:]+)", v)[0]])

  log_config = {
    logDriver = "awslogs"
    options = {
      awslogs-group         = aws_cloudwatch_log_group.this.name
      awslogs-region        = data.aws_region.current.region
      awslogs-stream-prefix = var.name
    }
  }

  base_container = {
    name             = var.name
    image            = var.image
    essential        = true
    environment      = [for k, v in var.environment : { name = k, value = v }]
    secrets          = [for k, v in var.secrets : { name = k, valueFrom = v }]
    logConfiguration = local.log_config
    linuxParameters = {
      initProcessEnabled = true
    }
  }
}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/ecs/${var.cluster_name}/${var.name}"
  retention_in_days = var.log_retention_days
}

# ─── IAM ─────────────────────────────────────────────────────────────────
data "aws_iam_policy_document" "assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "${var.cluster_name}-${var.name}-exec"
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# A execution role lê SOMENTE os segredos deste serviço.
resource "aws_iam_role_policy" "execution_secrets" {
  count = length(local.all_secrets) > 0 ? 1 : 0
  role  = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [for a in local.secret_arns : "${a}*"] }],
      length(var.secret_kms_key_arns) > 0 ? [{ Effect = "Allow", Action = ["kms:Decrypt"], Resource = var.secret_kms_key_arns }] : []
    )
  })
}

resource "aws_iam_role" "task" {
  name               = "${var.cluster_name}-${var.name}-task"
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

resource "aws_iam_role_policy" "task" {
  count  = var.attach_task_policy ? 1 : 0
  role   = aws_iam_role.task.id
  policy = var.task_policy_json
}

# ─── Rede ────────────────────────────────────────────────────────────────
# O security group é criado pela stack (evita ciclo: RDS/Redis precisam dele
# e o serviço precisa dos endpoints deles).
resource "aws_vpc_security_group_ingress_rule" "from_alb" {
  count                        = local.has_alb ? 1 : 0
  security_group_id            = var.security_group_id
  referenced_security_group_id = var.alb_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = var.container_port
  to_port                      = var.container_port
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = var.security_group_id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

# ─── Task definitions ────────────────────────────────────────────────────
resource "aws_ecs_task_definition" "this" {
  family                   = "${var.cluster_name}-${var.name}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = var.cpu_architecture
  }

  # Listas filtradas + "..." evitam o erro de tipos inconsistentes em condicionais de objeto.
  container_definitions = jsonencode(concat([merge(concat(
    [local.base_container],
    [for c in [var.command] : { command = c } if c != null],
    [for p in [var.container_port] : {
      portMappings = [{ containerPort = p, protocol = "tcp" }]
      healthCheck = {
        command     = ["CMD-SHELL", "wget -q --spider http://localhost:${p}${var.health_check_path} || exit 1"]
        interval    = 30
        timeout     = 5
        retries     = 3
        startPeriod = 30
      }
    } if local.has_alb],
    # Sidecars (ex.: Redis local no perfil econômico): o contêiner principal só inicia depois deles.
    [for _ in [1] : {
      dependsOn = [for s in var.sidecar_containers : {
        containerName = s.name
        condition     = s.health_check_command != null ? "HEALTHY" : "START"
      }]
    } if length(var.sidecar_containers) > 0]
    )...)], [for s in var.sidecar_containers : merge(
    {
      name             = s.name
      image            = s.image
      essential        = s.essential
      environment      = [for k, v in s.environment : { name = k, value = v }]
      secrets          = [for k, v in s.secrets : { name = k, valueFrom = v }]
      logConfiguration = local.log_config
    },
    s.command != null ? { command = s.command } : {},
    s.health_check_command != null ? {
      healthCheck = { command = s.health_check_command, interval = 10, timeout = 5, retries = 5, startPeriod = 5 }
    } : {}
  )]))
}

resource "aws_ecs_task_definition" "migrate" {
  count                    = var.migration_command != null ? 1 : 0
  family                   = "${var.cluster_name}-${var.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = var.cpu_architecture
  }

  container_definitions = jsonencode([merge(local.base_container, {
    name    = "${var.name}-migrate"
    image   = coalesce(var.migration_image, var.image)
    command = var.migration_command
    secrets = [for k, v in coalesce(var.migration_secrets, var.secrets) : { name = k, valueFrom = v }]
  })])
}

# ─── ALB ─────────────────────────────────────────────────────────────────
resource "aws_lb_target_group" "this" {
  count                = local.has_alb ? 1 : 0
  name                 = substr("${var.cluster_name}-${var.name}", 0, 32)
  port                 = var.container_port
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = var.vpc_id
  deregistration_delay = 30

  health_check {
    path                = var.health_check_path
    matcher             = "200"
    interval            = 15
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener_rule" "this" {
  count        = local.has_alb ? 1 : 0
  listener_arn = var.listener_arn
  priority     = var.listener_priority

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.this[0].arn
  }

  condition {
    path_pattern {
      values = var.path_patterns
    }
  }

  dynamic "condition" {
    for_each = length(var.host_headers) > 0 ? [1] : []
    content {
      host_header {
        values = var.host_headers
      }
    }
  }

  # Origem atrás do CloudFront: só encaminha requisições com o cabeçalho secreto que o CloudFront injeta.
  dynamic "condition" {
    for_each = var.required_http_header != null ? [1] : []
    content {
      http_header {
        http_header_name = var.required_http_header.name
        values           = [var.required_http_header.value]
      }
    }
  }
}

# ─── Serviço ─────────────────────────────────────────────────────────────
resource "aws_ecs_service" "this" {
  name            = var.name
  cluster         = var.cluster_arn
  task_definition = aws_ecs_task_definition.this.arn
  desired_count   = var.min_count
  # Estratégia de capacidade (ex.: Fargate Spot em homolog) substitui launch_type; as duas formas não coexistem.
  launch_type            = length(var.capacity_provider_strategy) == 0 ? "FARGATE" : null
  enable_execute_command = var.enable_execute_command
  propagate_tags         = "SERVICE"

  dynamic "capacity_provider_strategy" {
    for_each = var.capacity_provider_strategy
    content {
      capacity_provider = capacity_provider_strategy.value.capacity_provider
      weight            = capacity_provider_strategy.value.weight
      base              = capacity_provider_strategy.value.base
    }
  }

  network_configuration {
    subnets          = var.subnet_ids
    security_groups  = [var.security_group_id]
    assign_public_ip = var.assign_public_ip
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  dynamic "load_balancer" {
    for_each = local.has_alb ? [1] : []
    content {
      target_group_arn = aws_lb_target_group.this[0].arn
      container_name   = var.name
      container_port   = var.container_port
    }
  }

  health_check_grace_period_seconds = local.has_alb ? 60 : null

  lifecycle {
    # O pipeline de deploy troca a imagem; o Terraform não reverte desired_count do autoscaling.
    ignore_changes = [desired_count]
  }
}

resource "aws_appautoscaling_target" "this" {
  service_namespace  = "ecs"
  resource_id        = "service/${var.cluster_name}/${aws_ecs_service.this.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.min_count
  max_capacity       = var.max_count
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${var.name}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.this.service_namespace
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value       = var.cpu_target_percent
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

# Worker: escala pela profundidade da fila (ex.: webhooks).
resource "aws_appautoscaling_policy" "queue" {
  count              = var.scale_on_queue_name != null ? 1 : 0
  name               = "${var.name}-queue"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.this.service_namespace
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value       = var.queue_messages_per_task
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    customized_metric_specification {
      metric_name = "ApproximateNumberOfMessagesVisible"
      namespace   = "AWS/SQS"
      statistic   = "Average"
      dimensions {
        name  = "QueueName"
        value = var.scale_on_queue_name
      }
    }
  }
}
