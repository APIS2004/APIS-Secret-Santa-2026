import { Navigate, Route, Routes } from 'react-router'
import { AdminProvider } from './admin/AdminContext'
import Login from './admin/Login'
import Portal from './admin/Portal'
import FormPage from './employee/FormPage'

function AdminApp() {
  return (
    <AdminProvider>
      <Routes>
        <Route path="login" element={<Login />} />
        <Route index element={<Portal />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </AdminProvider>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<FormPage />} />
      <Route path="/register" element={<FormPage />} />
      <Route path="/admin/*" element={<AdminApp />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
