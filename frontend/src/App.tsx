import { Navigate, Route, Routes } from 'react-router'
import { AdminProvider } from './admin/AdminContext'
import AdminLayout from './admin/AdminLayout'
import Assignments from './admin/Assignments'
import Dashboard from './admin/Dashboard'
import Emails from './admin/Emails'
import Employees from './admin/Employees'
import EventSettings from './admin/EventSettings'
import Login from './admin/Login'
import { Poster } from './admin/Automation'
import { Account, Audit, Feedback, Users } from './admin/Misc'
import { Announcements, Gifts, Readiness } from './admin/Operations'
import Participants from './admin/Participants'
import Registrations from './admin/Registrations'
import { Confirm, FeedbackPage } from './employee/EmployeePages'
import Join from './employee/Join'
import MyPage, { OpenLink } from './employee/MyPage'
import Welcome from './employee/Welcome'

function AdminApp() {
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

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Welcome />} />
      <Route path="/register" element={<Join />} />
      <Route path="/santa" element={<MyPage />} />
      <Route path="/santa/open" element={<OpenLink />} />
      <Route path="/confirm" element={<Confirm />} />
      <Route path="/feedback" element={<FeedbackPage />} />
      <Route path="/admin/*" element={<AdminApp />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
