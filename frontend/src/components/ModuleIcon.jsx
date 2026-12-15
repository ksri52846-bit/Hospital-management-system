import { LayoutDashboard } from 'lucide-react'

export function ModuleIcon({ item }) {
  const Icon = item?.Icon ?? LayoutDashboard
  return <span className="module-icon" aria-hidden="true">
    <Icon size={20} strokeWidth={1.65} />
  </span>
}
