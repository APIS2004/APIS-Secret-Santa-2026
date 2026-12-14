export type Role = 'super_admin' | 'hr_admin' | 'hr_viewer'

export interface AdminUser {
  id: number
  email: string
  name: string
  role: Role
  can_view_assignments: boolean
  is_active: boolean
  last_login_at: string | null
}

export interface EventT {
  id: number
  name: string
  event_date: string | null
  registration_start: string | null
  registration_end: string | null
  assignment_date: string | null
  gift_budget: string | null
  venue: string | null
  instructions: string | null
  eligible_locations: string
  active_statuses: string
  allow_mutual_pairs: boolean
  avoid_same_department: boolean
  require_separate_approver: boolean
  allowed_email_domains: string
  departments: string | null
  require_email_verification: boolean
  require_master_match: boolean
  assignment_release_at: string | null
  send_gift_reminder: boolean
  gift_reminder_days: number
  send_final_reminder: boolean
  send_event_day_email: boolean
  send_feedback_request: boolean
  automation_enabled: boolean
  automation_armed_at: string | null
  automation_error: string | null
  automation_plan: { key: string; label: string; at: string | null; at_ist: string; state: string; done_at: string | null; detail: string | null }[]
  schedule_problems: string[]
  status: string
  assignment_version: number
  assignments_approved_at: string | null
  assignments_approved_by: number | null
  participants_approved_at: string | null
  released_at: string | null
  santas_revealed_at: string | null
  can_reveal_santas: boolean
  event_time: string | null
  available_actions: string[]
  /** The one public registration address (from the server's PUBLIC_BASE_URL). */
  registration_url: string
}

export interface Employee {
  id: number
  employee_code: string
  name: string
  email: string | null
  department: string | null
  designation: string | null
  location: string | null
  reporting_manager: string | null
  employment_status: string | null
  email_source: 'master' | 'employee'
  eligible: boolean
  ineligible_reasons: string[]
  registration_status: string | null
}

export interface RegistrationRow {
  id: number
  employee_id: number
  employee_code: string
  name: string
  email: string | null
  department: string | null
  location: string | null
  status: string
  approved: boolean
  has_wishlist: boolean
  has_image: boolean
  source: string
  email_verified: boolean
  email_verified_at: string | null
  gift_preference: string | null
  interests: string | null
  avoid: string | null
  wishlist: string | null
  wishlist_links: string[]
  designation: string | null
  invited_at: string | null
  registered_at: string | null
  withdrawn_at: string | null
  ineligible_reasons: string[]
}

export interface ValidationReport {
  eligible_employees: number
  invited: number
  registered: number
  withdrawn: number
  unverified: { registration_id: number; employee_code: string; name: string }[]
  ineligible_registrations: { registration_id: number; employee_code: string; name: string; reasons: string[] }[]
  duplicate_emails: string[]
  final_participants: number
  minimum_required: number
  blocking: string[]
  ok: boolean
}

export interface AssignmentValidation {
  version: number
  count: number
  participants: number
  valid: boolean
  problems: string[]
  self_assignments?: number
  duplicate_recipients?: number
  approved_by?: number | null
  approved_at?: string | null
  status?: string
}

export interface EmailJob {
  id: number
  template: string
  to_email: string
  employee_id: number | null
  status: string
  attempts: number
  next_attempt_at: string
  last_error: string | null
  sent_at: string | null
  created_at: string
}

export interface Dashboard {
  event: EventT | null
  employees_total: number
  eligible: number
  invited: number
  registered: number
  pending: number
  withdrawn: number
  ineligible: number
  approved_participants: number
  participation_rate: number
  departments: { department: string; eligible: number; registered: number }[]
  registration_trend: { date: string; count: number }[]
  emails: { by_status: Record<string, number>; submitted: number; accepted: number; failed: number; pending: number; acceptance_rate: number }
  assignments: AssignmentValidation
  feedback: { responses: number; average_rating: number | null; exchanged: number; participate_next_year: number }
}
