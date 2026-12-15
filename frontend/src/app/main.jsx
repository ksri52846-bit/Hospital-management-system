import { createRoot } from 'react-dom/client'
import { BillingPage } from '../modules/billing/BillingPage.jsx'
import { ReportsPage } from '../modules/reports/ReportsPage.jsx'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../context/Auth.jsx'
import { NotificationsProvider } from '../context/Notifications.jsx'
import { Workspace } from '../layouts/Workspace.jsx'
import { AuthPage } from '../modules/authentication/AuthPage.jsx'
import { PortalDashboard } from '../modules/authentication/PortalHome.jsx'
import { dashboard, portals } from '../modules/authentication/portals.js'
import { UsersPage } from '../modules/users/UsersPage.jsx'
import { SchedulingPage } from '../modules/scheduling/SchedulingPage.jsx'
import { ClinicalPage } from '../modules/clinical/ClinicalPage.jsx'
import { PharmacyPage } from '../modules/pharmacy/PharmacyPage.jsx'
import { WardNursingPage } from '../modules/ward-nursing/WardNursingPage.jsx'
import { TheatreEmergencyPage } from '../modules/theatre-emergency/TheatreEmergencyPage.jsx'
import './styles.css'
import './hospital.css'

function moduleRoutes() {
  return [
    <Route key="bills" path="bills" element={<BillingPage />} />,
    <Route key="reports" path="reports" element={<ReportsPage />} />,
    <Route key="medical-records" path="medical-records" element={<ClinicalPage key="records" records />} />,
    <Route key="lab-orders" path="lab-orders" element={<ClinicalPage key="lab-orders" />} />,
    ...[['surgeries', 'emergency-cases', TheatreEmergencyPage], ['wards', 'nurses', WardNursingPage], ['prescriptions', 'medicines', PharmacyPage],
      ['patients', 'doctors', 'appointments', SchedulingPage]].flatMap(group => {
      const Page = group.at(-1)
      return group.slice(0, -1).map(resource =>
        <Route key={resource} path={resource} element={<Page key={resource} resource={resource} />} />)
    }),
  ]
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter><NotificationsProvider><AuthProvider><Routes>
    <Route index element={<Navigate to="/login" replace />} />
    <Route path="/login" element={<AuthPage key="login" mode="login" />} />
    <Route path="/register" element={<Navigate to="/login" replace />} />
    <Route path="/forgot-password" element={<AuthPage key="forgot" mode="forgot" />} />
    <Route path="/reset-password" element={<AuthPage key="reset" mode="reset" />} />
    {portals.map(portal => <Route key={portal.id} path={portal.id} element={<Workspace portal={portal} />}>
      <Route index element={<Navigate to={portal.home} replace />} />
      <Route path="dashboard" element={<PortalDashboard title={portal.label} />} />
      {moduleRoutes()}
    </Route>)}
    <Route element={<Workspace />}>
      <Route path="workspace" element={<UsersPage />} />
      <Route path="admin">
        <Route index element={<Navigate to={dashboard} replace />} />
        <Route path="dashboard" element={<PortalDashboard />} />
        {moduleRoutes()}
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/login" replace />} />
  </Routes></AuthProvider></NotificationsProvider></BrowserRouter>,
)
