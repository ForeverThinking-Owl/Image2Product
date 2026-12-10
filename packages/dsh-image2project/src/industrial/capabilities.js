// Read-only, offline capability discovery. No provider installation, credentials,
 // network access, subprocess execution or readiness claims from catalog metadata.
import fs from 'node:fs/promises'
const source = new URL('./catalog.json', import.meta.url)

export async function listIndustrialCapabilities(args = {}) {
  const catalog = JSON.parse(await fs.readFile(source, 'utf8'))
  const { capability, group, details = false, binding, provider_kind } = args
  const selected = catalog.capabilities
    .filter(c => (!capability || c.id === capability) && (!group || c.group === group))
    .map(c => ({ ...c, providers: c.providers.filter(p => (!binding || p.binding === binding) && (!provider_kind || p.provider_kind === provider_kind)) }))
    .filter(c => c.providers.length > 0)
  if ((capability || group || binding || provider_kind) && !selected.length) {
    return { ok: false, error: 'No matching capability. Call i2p_capabilities without filters for the inventory.' }
  }
  const expanded = details || !!capability
  return {
    ok: true,
    schema_version: catalog.schema_version,
    as_of: catalog.as_of,
    policy: catalog.policy,
    count: selected.length,
    groups: [...new Set(catalog.capabilities.map(c => c.group))],
    provider_kinds: Object.keys(catalog.policy.provider_kinds),
    capabilities: expanded ? selected : selected.map(c => ({
      id: c.id, group: c.group, role: c.role, authority: c.authority, priority: c.priority,
      providers: c.providers.map(p => ({
        id: p.id, label: p.label, transport: p.transport, binding: p.binding,
        availability: p.availability, provider_kind: p.provider_kind,
        execution_route: p.execution_route, tool_names: p.tool_names
      }))
    }))
  }
}
