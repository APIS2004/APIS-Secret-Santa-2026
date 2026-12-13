import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { Confirm, FeedbackPage } from './employee/EmployeePages'
import Join from './employee/Join'
import MyPage, { OpenLink } from './employee/MyPage'
import Welcome from './employee/Welcome'

const AdminApp = lazy(() => import('./admin/AdminApp'))

function Loading() {
  return <div className="grid min-h-screen place-items-center bg-paper" role="status" aria-label="Loading"><div className="skeleton h-2 w-40 rounded-full" /></div>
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
      <Route path="/admin/*" element={<Suspense fallback={<Loading />}><AdminApp /></Suspense>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
