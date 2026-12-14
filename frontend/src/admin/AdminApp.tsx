import { Navigate, Route, Routes } from 'react-router'
import { AdminProvider } from './AdminContext'
import AdminLayout from './AdminLayout'
import Assignments from './Assignments'
import SantaChatAdmin from './Chat'
import Insights from './Insights'
import Dashboard from './Dashboard'
import Emails from './Emails'
import Employees from './Employees'
import EventSettings from './EventSettings'
import Login from './Login'
import { Poster } from './Automation'
import { Account, Audit, Feedback, Users } from './Misc'
import { Announcements, Gifts, Readiness } from './Operations'
import Participants from './Participants'
import Registrations from './Registrations'

/** The HR portal. Loaded only when someone opens /admin, so employees' phones never download it. */
export default function AdminApp() {
  return (
    <AdminProvider>
      <Routes>
        <Route path="login" element={<Login />} />
        <Route path="poster" element={<Poster />} />
        <Route element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="readiness" element={<Readiness />} />
          <Route path="gifts" element={<Gifts />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="chat" element={<SantaChatAdmin />} />
          <Route path="insights" element={<Insights />} />
          <Route path="event" element={<EventSettings />} />
          <Route path="employees" element={<Employees />} />
          <Route path="registrations" element={<Registrations />} />
          <Route path="participants" element={<Participants />} />
          <Route path="assignments" element={<Assignments />} />
          <Route path="emails" element={<Emails />} />
          <Route path="feedback" element={<Feedback />} />
          <Route path="users" element={<Users />} />
          <Route path="audit" element={<Audit />} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Routes>
    </AdminProvider>
  )
}
