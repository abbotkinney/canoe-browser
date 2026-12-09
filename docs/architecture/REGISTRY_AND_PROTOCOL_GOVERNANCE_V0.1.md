# Cross-Repository Registry and Protocol Governance v0.1

**Status:** proposed governance contract; no existing code assignment is changed.

## Central rule

Share names and semantics; do not collapse distinct numeric namespaces or wire formats. A number is meaningful only with its registry namespace and version. The same numeric value may legitimately appear in unrelated registries; it must never be assumed to mean the same operation across them.

## Registry families

| Registry family | Owner | Example | Meaning |
|---|---|---|---|
| Resource kinds | LWeb (pending definition) | community.board | What kind of resource is referenced |
| Generic resource operations | LWeb (pending definition) | describe/read/subscribe | Semantic operation on a resource |
| VCF message kinds | Canoe VCF proposal | ANNOUNCE/INQUIRE/LOCATE | Point/reference exchange messages |
| VCF locator types | Canoe VCF proposal | unassigned | Interpretation of locator values |
| RP-13 v1 opcodes | RP-13 v1 repository | existing assignments | Legacy v1 operations |
| RP-13E v2 profiles/opcodes | RP-13E | action profile IDs 0 and 1 in registry 1.1.0 | Extended profile behavior |
| Venice Bridge mesh frame types | Venice Bridge | T_BOARD | Mesh transport/application frame class |
| BeachBoard event kinds | Venice Bridge BeachBoard | Post/Vote/Reply/Resolve | Application payload semantics |

## Required fields for every registry entry

Every assigned or proposed entry MUST carry:
- namespace and registry version;
- numeric/string identifier and symbolic name;
- status: assigned, reserved, experimental, deprecated or retired;
- owning repository and maintainer/reviewer group;
- exact semantic definition and payload schema;
- version introduced and compatibility/deprecation rules;
- unknown-value behavior;
- canonical valid and invalid vectors;
- implementation status by runtime: PASS, FAIL or NOT RUN;
- source specification and change record.

An entry missing required fields is not normative.

## Change process

1. Open a proposal in the owning repository.
2. State the problem and why an existing operation cannot express it.
3. Identify affected wire profiles, adapters, registries and implementations.
4. Add byte-exact vectors before implementation.
5. Demonstrate old-reader behavior for unknown values and downgrade behavior.
6. Implement at least one reference parser/encoder.
7. Obtain independent review from someone who did not author the change.
8. For cross-runtime claims, run the same vectors in each runtime and retain output.
9. Mark the entry assigned only after required review and evidence.
10. Publish a versioned release or immutable commit; consumers pin that version.

## Normative authority

A Markdown filename, heading, RFC number or tone does not confer authority. Each specification must explicitly state status (idea/draft/proposed/accepted/deprecated/withdrawn), owner, version, scope/non-goals, authority relative to other documents, and approval/change-control process.

If documents conflict, the newest timestamp alone does not win. Follow the explicitly declared authority hierarchy. If none exists, treat the conflict as unresolved and do not implement either interpretation until owners reconcile it.

## Compatibility and reserved space

- Never recycle an assigned code without a versioned migration decision.
- Unknown codes follow their profile's defined behavior; never reinterpret an unknown code as a nearby legacy operation.
- Experimental assignments must be visibly marked and cannot be presented as interoperable.
- A 13-byte frame in one protocol is not automatically compatible with another 13-byte frame.
- Endianness is field-specific and stated in every schema.
- Keep transport message type, application event kind, resource operation and action profile as separate namespaces.

## Review governance

A protocol-changing PR requires an author, at least one independent reviewer, review anchored to exact head SHA, a recorded GitHub review object (not only a conversation comment), passing tests for the changed profile, an explicit compatibility statement and no self-approval counted as independent approval.

This document does not change branch protection or PR settings. It is proposed policy for maintainers to adopt.
