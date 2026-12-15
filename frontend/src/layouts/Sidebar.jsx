import { useRef, useState } from 'react'
import { Eye, LockKeyhole, Menu, X } from 'lucide-react'
import { ModuleIcon } from '../components/ModuleIcon.jsx'
import { NavLink } from 'react-router-dom'
import { Brand } from '../components/Brand.jsx'

export function Sidebar({ groups, home }) {
  const [open, setOpen] = useState(false)
  const toggle = useRef(null)
  const restricted = groups.some(group => group.items.some(item => !item.path))
  const previews = groups.some(group => group.items.some(item => item.preview))
  function closeMenu() {
    if (open) {
      setOpen(false)
      toggle.current?.focus()
    }
  }
  return <aside className="sidebar" onKeyDown={event => { if (event.key === 'Escape') closeMenu() }}>
    <div className="sidebar-header">
      <Brand />
      <button ref={toggle} type="button" className="module-toggle" aria-expanded={open}
        aria-controls="module-navigation" onClick={() => setOpen(value => !value)}>
        {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />} Modules
      </button>
    </div>
    <nav id="module-navigation" className={open ? 'is-open' : ''} aria-label="Main navigation">
      <NavLink to={home} end onClick={closeMenu}>
        <ModuleIcon /> Dashboard
      </NavLink>
      {restricted && <p className="module-key"><LockKeyhole size={14} aria-hidden="true" /> Restricted in this workspace</p>}
      {previews && <p className="module-key"><Eye size={15} aria-hidden="true" /> Read-only sample previews</p>}
      {groups.map(({ title, items }) => <section key={title} className="module-group">
        <h2>{title}</h2>
        {items.map(({ path, label, Icon, preview }) => path
          ? <NavLink key={label} to={path} end onClick={closeMenu}><ModuleIcon item={{ path, Icon }} />{label}
            {preview && <><Eye className="preview-icon" size={15} aria-hidden="true" /><span className="sr-only"> (sample preview)</span></>}
          </NavLink>
          : <span key={label} className="module-locked">
            <Icon size={18} aria-hidden="true" />{label}
            <LockKeyhole size={14} aria-hidden="true" /><span className="sr-only"> (restricted in this workspace)</span>
          </span>)}
      </section>)}
    </nav>
  </aside>
}
