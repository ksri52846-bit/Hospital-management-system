import { useEffect, useRef } from 'react'
export function Dialog({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current
    const previous = document.activeElement
    node.showModal()
    return () => { node.close(); previous?.focus() }
  }, [])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close() }}>
    <div className="heading"><h2 id="dialog-title">{title}</h2><button type="button" className="quiet" onClick={close} aria-label="Close dialog">×</button></div>{children}
  </dialog>
}
