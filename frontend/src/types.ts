export interface AdminUser {
  id: number
  email: string
  name: string
  role: 'super_admin' | 'hr_admin' | 'hr_viewer'
  is_active: boolean
  last_login_at: string | null
}

export interface PublicForm {
  title: string
  open: boolean
  closes_at: string | null
  event_date: string | null
  gift_budget: string | null
  venue: string | null
  note: string | null
  departments: string[]
  email_domain: string | null
}

export interface FormSettings {
  title: string
  is_open: boolean
  accepting: boolean
  closes_at: string | null
  event_date: string | null
  gift_budget: string | null
  venue: string | null
  note: string | null
  departments: string[]
  email_domain: string
  form_url: string
}

export interface Entry {
  id: number
  employee_code: string
  name: string
  email: string
  phone: string | null
  department: string
  designation: string | null
  gift_wish: string
  interests: string | null
  avoid: string | null
  gift_link: string | null
  has_image: boolean
  created_at: string
  updated_at: string
}
