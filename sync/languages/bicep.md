# Bicep standards

The rules for this project's Bicep, the templates that make its cloud resources on Azure, beside the generic ones. Each rule sharpens a rule in [code-standards.md](../code-standards.md) or [performance-standards.md](../performance-standards.md), which it names, and a finding cites the Bicep rule. It never loosens the rule it sharpens.

Each review pass reads only its own section here, and only for the files `review.languages.bicep` matches.

## Structure

- **BICEP-LINT.** Sharpens CS-FMT. The check builds every template with `bicep build` or `az bicep build`, with the linter's warnings as errors in `bicepconfig.json`. A rule turned off for a line says why.
- **BICEP-MOD.** Sharpens CS-MOD. A module makes the resources of one job, and an environment's differences are parameters in its own `.bicepparam` file, never a copy of the template.
- **BICEP-PARAM.** Sharpens CS-TYPES. A parameter has a type, and a description when its name does not say it all. A fixed set of values is `@allowed`, and names come from a prefix parameter, never typed in each resource.
- **BICEP-API.** Sharpens CS-DEAD. A resource's API version is a stable one, not `-preview`, unless the decisions log says why. An old version is moved on when the linter flags it.

## Security

- **BICEP-SECRET.** Sharpens SEC-SECRET. A parameter that holds a secret is `@secure()`, and has no default. No secret is an output, and none sits in a `.bicepparam` file in the repo: it is read from Key Vault.
- **BICEP-IDENTITY.** Sharpens SEC-MIN. A service reaches another by its managed identity and a role assignment, not by an access key or a connection string that holds one. A role is the narrowest built-in one, assigned at the narrowest scope.
- **BICEP-NET.** Sharpens SEC-NET. Public network access is off unless the decisions log opens it. HTTPS only, TLS 1.2 at least, and a storage account allows no public blob access.
- **BICEP-LOG.** Sharpens SEC-STORE. A resource that holds or reaches user data sends its audit logs to the project's log workspace, and those logs keep no secret.

## Performance

- **BICEP-SCALE.** Sharpens PERF-BOUND. A size, a scale limit, or a retention period is a parameter per environment, with a ceiling set. Nothing scales without a maximum.

## This project's

Rules this project adds for its Bicep. One here never repeats a kit rule's ID.

<!-- wf:local bicep -->

## Sources

- Microsoft's [Bicep best practices](https://learn.microsoft.com/azure/azure-resource-manager/bicep/best-practices), [the linter](https://learn.microsoft.com/azure/azure-resource-manager/bicep/linter), [parameter files](https://learn.microsoft.com/azure/azure-resource-manager/bicep/parameter-files), and [secure parameters](https://learn.microsoft.com/azure/azure-resource-manager/bicep/scenarios-secrets).
- Microsoft on [managed identities](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview) and [Azure RBAC best practices](https://learn.microsoft.com/azure/role-based-access-control/best-practices).
