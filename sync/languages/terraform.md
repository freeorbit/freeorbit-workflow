# Terraform standards

The rules for this project's Terraform, the configuration that makes its cloud resources, written for AWS, beside the generic ones. Each rule sharpens a rule in [code-standards.md](../code-standards.md), [performance-standards.md](../performance-standards.md), or [data-standards.md](../data-standards.md), which it names, and a finding cites the Terraform rule. It never loosens the rule it sharpens.

Each review pass reads only its own section here, and only for the files `review.languages.terraform` matches.

## Structure

- **TF-FMT.** Sharpens CS-FMT. The check runs `terraform fmt -check -recursive`, and `terraform validate` after `terraform init -backend=false` in each root configuration. Where the project runs `tflint` with the AWS ruleset, a rule turned off for a block says why.
- **TF-MOD.** Sharpens CS-MOD. A root configuration is one environment or one stack, with its own state. When a second environment needs the same resources, they move into a module both call, never a copied folder. A module makes the resources of one job, and its outputs are only what its callers read.
- **TF-VAR.** Sharpens CS-TYPES. Every variable has a `type` and a `description`, and an object is typed field by field, never `any`. A value with a fixed set or format has a `validation` block. An environment's values are in its own `.tfvars` file, and an output has a `description` unless its name says it all.
- **TF-NAME.** Sharpens CS-NAME. Names come from one prefix, such as `local.name` from the project and the environment, never typed into each resource. The provider's `default_tags` set the project, the environment, and `ManagedBy`, and a resource adds only its own tags, such as `Name`.
- **TF-ENV.** Sharpens CS-STATE. No account ID, region, or ARN of the project's own is typed into a resource: it comes from a variable, a data source such as `aws_caller_identity` or `aws_region`, or the resource that owns it. The AWS provider sets `allowed_account_ids`, so a wrong profile fails before it changes anything.
- **TF-MOVE.** Sharpens DATA-MIGRATE. Like resources are `for_each` over a map or a set, so each keeps its address as others come and go; `count` only turns one on or off. A rename is a `moved` block, adoption an `import` block, and a move between root configurations `removed` then `import`, never a hand-run `terraform state` command.
- **TF-KEEP.** Sharpens DATA-MIGRATE. A resource that holds data, such as a database, a bucket, a file system, or a KMS key, has `deletion_protection` or `prevent_destroy`, and a database keeps a final snapshot. Neither survives deleting the block, so one leaves through a `removed` block with `destroy = false`. A change that replaces or destroys one names its decision.

## Security

A project may list a policy scanner in `review.scans.every`, such as `checkov -d infra --framework terraform --compact --quiet > "$SCAN/checkov.txt"`. The pass reads its output as leads, and each finding cites the rule below that it breaks, not the scanner's check. A finding about a secret names its file and line, never the value.

- **TF-SECRET.** Sharpens SEC-SECRET. No secret is in a `.tf`, `.tfvars`, or `.tfbackend` file, or a variable's default. Where AWS can keep one, it does, such as RDS's `manage_master_user_password`. Otherwise Terraform makes or passes it on as `ephemeral`, or through a write-only argument, such as `password_wo` with its `password_wo_version`, so it never reaches the state.
- **TF-IMDS.** Sharpens SEC-SECRET. An EC2 instance or launch template requires IMDSv2, `http_tokens = "required"`, so the keys of its role are not one forged request away.
- **TF-STATE.** Sharpens SEC-STORE. The state is remote, in an S3 backend with `encrypt = true` and its own lock, `use_lockfile = true`, not the deprecated DynamoDB table. Its bucket keeps old versions, and is otherwise held to TF-S3 and TF-TLS. No `.tfstate`, plan file, or `.terraform/` folder is committed, and `.gitignore` says so.
- **TF-READ.** Sharpens SEC-SECRET. The state holds every `sensitive` value in plain text, so only the roles that plan and apply read its bucket, and reads are logged. State holding a secret uses a customer-managed key, `kms_key_id`, whose policy names those roles. No output carries a secret, and other stacks read SSM parameters, not `terraform_remote_state`, which hands over everything.
- **TF-PIN.** Sharpens SEC-SUPPLY. A root configuration bounds `required_version` and each provider's `version`, such as `~> 6.0`, and commits `.terraform.lock.hcl` with the hashes of every platform the team and CI use. A shared module sets minimums only, `>=`. The lock file holds no module: a registry module has an exact `version`, a git module a full commit hash.
- **TF-IAM.** Sharpens SEC-MIN. A policy names its actions and resources. `Resource = "*"` is only for an action with no resource-level permission, with a comment that says so. A wildcard action, such as `s3:*`, or a broad managed policy, such as `AdministratorAccess` on a deploy role, is a decision, named in a comment. `iam:PassRole` names its roles.
- **TF-POLICY.** Sharpens SEC-ACCESS. A trust or resource policy, such as a bucket's, a queue's, a key's, or an `aws_lambda_permission`, names its principals. A `"*"` principal has a condition that narrows it to the account or the organization, and a service principal one on `aws:SourceArn` or `aws:SourceAccount`. An OIDC role's `sub` names one repository's branch or environment.
- **TF-NET.** Sharpens SEC-NET. A security group allows `0.0.0.0/0` or `::/0` in only to a resource meant for the internet, with a description that says so. Each rule is its own resource, such as `aws_vpc_security_group_ingress_rule`. A database, a cache, or a task is in private subnets, with no public address and `publicly_accessible = false`.
- **TF-PUBLIC.** Sharpens SEC-ACCESS. A function URL has `authorization_type = "AWS_IAM"`, and an API route an authorizer, unless a decision makes it public. No snapshot, AMI, or image is shared with every account.
- **TF-TLS.** Sharpens SEC-NET. Traffic is encrypted in transit. A bucket's or an EFS file system's policy refuses `aws:SecureTransport = false`, and an ECS volume on EFS sets `transit_encryption = "ENABLED"`. A database forces TLS, with `rds.force_ssl` or MySQL's `require_secure_transport`, a cache sets `transit_encryption_enabled`, and a load balancer listens on HTTPS with a current TLS policy.
- **TF-REST.** Sharpens SEC-STORE. Everything that stores data is encrypted at rest: S3, RDS, EBS, EFS, SQS, SNS, and backups. Data about users uses a customer-managed KMS key, with rotation on and a key policy that names who may use it.
- **TF-S3.** Sharpens SEC-STORE. Every bucket has an `aws_s3_bucket_public_access_block` with all four settings true, and `BucketOwnerEnforced` ownership, so no ACL grants access. A site or files served to the public go through CloudFront with origin access control, never a public bucket policy, unless the decisions log says why.
- **TF-LOG.** Sharpens SEC-STORE. A resource that holds or reaches user data records who touched it: CloudTrail for the account, and the service's own logs where it has them, such as S3 access logs, load balancer logs, or VPC flow logs. No log holds a secret.

## Performance

These rules are about cost as much as speed: an unbounded resource is an unbounded bill.

- **TF-SIZE.** Sharpens PERF-BOUND. An instance class, a task's CPU and memory, and a disk's size, IOPS, and throughput are variables per environment, sized from a measure or a decision, on ARM (Graviton) where the code runs there. A volume or a database's storage is `gp3` unless a measure needs provisioned IOPS. Multi-AZ is a decision, not a default.
- **TF-SCALE.** Sharpens PERF-BOUND. Nothing scales without a ceiling: an autoscaling group's `max_size`, an `aws_appautoscaling_target`'s `max_capacity`, a function's `reserved_concurrent_executions`, an on-demand DynamoDB table's `on_demand_throughput`, and storage that grows on its own, `max_allocated_storage`. Scaling follows a measure of the load, and the account has a budget alarm, such as `aws_budgets_budget`.
- **TF-EXPIRE.** Sharpens PERF-BOUND. Everything that grows expires: a bucket has lifecycle rules for old versions, unfinished multipart uploads, and objects past their use; an image repository keeps a count of images; a log group has a retention; and a snapshot or backup has a retention period.
- **TF-INGEST.** Sharpens PERF-BOUND. Logs are billed by the GB taken in. Flow logs and access logs go to S3 unless CloudWatch queries them, one trail records management events, and CloudTrail data events name their buckets or functions. A bucket encrypted with a KMS key sets `bucket_key_enabled = true`, so each request is no KMS call.
- **TF-NAT.** Sharpens PERF-IPC. A NAT gateway charges by the hour and the GB. Private subnets reach S3 and DynamoDB in their region through the free gateway endpoints, whose `route_table_ids` cover every private route table. An interface endpoint, a NAT gateway per zone, or traffic across zones or regions that grows with the data is a costed decision.
- **TF-IP.** Sharpens PERF-BOUND. Every public IPv4 address is charged by the hour, used or not. A subnet sets `map_public_ip_on_launch` only when what it launches needs an address, and no Elastic IP is left unattached; TF-NET says which resources may face the internet.

## This project's

Rules this project adds for its Terraform. One here never repeats a kit rule's ID.

<!-- wf:local terraform -->

## Sources

- HashiCorp's [style guide](https://developer.hashicorp.com/terraform/language/style), [S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3), [dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock), [refactoring with moved blocks](https://developer.hashicorp.com/terraform/language/modules/develop/refactoring), and [sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data).
- AWS's [best practices for the Terraform AWS provider](https://docs.aws.amazon.com/prescriptive-guidance/latest/terraform-aws-provider-best-practices/introduction.html), [IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html), [S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html), and [gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html).
- [TFLint's AWS ruleset](https://github.com/terraform-linters/tflint-ruleset-aws) and [Checkov](https://www.checkov.io/).
