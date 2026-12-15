import { createContext, useContext, useState } from 'react'
const Notifications = createContext(null)
export const useNotify = () => useContext(Notifications)
export function NotificationsProvider({ children }) {
  const [message, notify] = useState('')
  return <Notifications.Provider value={notify}>
    {children}<div className={message ? 'toast' : 'sr-only'} role="status">
      {message}{message && <button type="button" onClick={() => notify('')} aria-label="Dismiss notification">×</button>}
    </div>
  </Notifications.Provider>
}
