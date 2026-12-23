# Engineering by industry

The [desktop workflow](../README.md#start-a-design-project) binds observed features, proposed parts and interfaces to a revision. Start with the registered project actions. The host interprets images, proposes designs and explains unresolved decisions. Image2Product records design decisions, binds review evidence to each revision and verifies delivery files. Desktop engineering methods accept explicit numerical inputs locally.

## Design review

1. Preserve the source, selected subject and required features. Record the new product's purpose and acceptance criteria separately from the appearance observations.
2. Specify parts, local frames, contacts, connection directions, supported loads and manufacturing assumptions. Give every limit a source and a scope. A proposed dimension does not establish the original product's dimensions.
3. Check fit, support, clearance and motion using applicable methods. Compare alternatives against the same constraints. Recheck the edited model and its affected outputs before delivery.
4. Report failures, missing inputs and unsupported checks separately. A rendered model does not establish load capacity or production readiness.

## Current scope

Panel assemblies and supported profile solids can use the [project and geometry workflow](PROJECT-STRUCTURE.md). Preserve the distinction between panel-only checks and review of the complete construction. Use unsupported materials, flexible products and processes only for preliminary design reasoning unless verified tools and applicable evidence are available.

## Numerical contract

The interface check uses engineering.interface_envelope. The client resolves an ordered load path to a support and supplies the simultaneous nonnegative scalar demands for each joint. Use separate studies for mutually exclusive cases. Record each joint's effective capacity for its actual direction and use case. There are no built-in ratings.

For independent intervals [a,b] and [c,d], subtraction gives [a−d,b−c]. Compare the entire interval with the inclusive limits. The fit margin is the smaller distance to a boundary. The load reserve equals the declared capacity minus the simultaneous demand. Missing loads or capacity leave the load check incomplete. This scalar comparison cannot establish moment equilibrium, redistribution, stability, fatigue or dynamics. A passing check applies only within its stated scope.
