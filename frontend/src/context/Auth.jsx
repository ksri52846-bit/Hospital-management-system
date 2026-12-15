import { createContext, useContext, useEffect, useState } from 'react'
import { errorMessage, login, logout, refresh, subscribe } from '../app/api.js'

const Auth = createContext(null)
export const useAuth = () => useContext(Auth)
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [expired, setExpired] = useState(false)
  const [startupError, setStartupError] = useState('')
  useEffect(() => {
    const unsubscribe = subscribe((identity, reason) => {
      setUser(identity)
      setExpired(reason === 'expired')
      if (identity) setStartupError('')
    })
    let mounted = true
    refresh().catch(error => {
      if (mounted && error.response?.status !== 401) setStartupError(errorMessage(error))
    }).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false; unsubscribe() }
  }, [])
  return <Auth.Provider value={{ user, loading, expired, startupError, login, logout }}>{children}</Auth.Provider>
}
