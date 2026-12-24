import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { AppLauncher } from '@capacitor/app-launcher'
import { Capacitor } from '@capacitor/core'
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Bell, ChevronDown,
  CircleHelp, Clock3, Database, Download, ExternalLink, Eye,
  EyeOff, FileClock, Fingerprint, Globe2, History, Home, LogOut, Menu, Pencil,
  MoreHorizontal, Plus, Search, Settings, Shield, ShieldCheck, Smartphone, Users,
  Trash2, Wallet, X, Zap,
} from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './App.css'

type Profile = {
  id: string
  email: string | null
  phone_number: string | null
  role: 'user' | 'admin'
  blocked: boolean
  expires_at: string | null
  can_transfer: boolean
  created_at: string
}

type UserRow = Profile
type ActivityLog = { id: string; action: string; details: Record<string, unknown>; created_at: string; actor_id: string | null }
type DataPlan = { id: string; user_id: string; data_mb: number; price_mt: number; created_at: string; updated_at: string }
type Page = 'overview' | 'numbers' | 'transfer' | 'transactions' | 'admin' | 'settings'

const demoProfile: Profile = {
  id: 'preview-account',
  email: 'maria.mucavele@example.com',
  phone_number: '+258 84 123 4567',
  role: 'user',
  blocked: false,
  expires_at: new Date(Date.now() + 6 * 86400000 + 4 * 3600000).toISOString(),
  can_transfer: true,
  created_at: new Date().toISOString(),
}

const demoTransactions = [
  { id: 'VM-24018', label: 'Data bundle', detail: '1.5 GB · 84 123 4567', date: 'Today, 10:42', amount: '- 150 MT', state: 'Completed' },
  { id: 'VM-24017', label: 'Data received', detail: '2 GB · 86 987 6543', date: 'Yesterday, 16:08', amount: '+ 2 GB', state: 'Received' },
  { id: 'VM-24016', label: 'Data bundle', detail: '500 MB · 84 123 4567', date: '18 Jun, 09:14', amount: '- 50 MT', state: 'Completed' },
]

const daysOptions = [1, 7, 15, 30, 60, 90, 365]

function formatDate(value: string | null) {
  if (!value) return 'Not assigned'
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
}

function daysRemaining(value: string | null) {
  if (!value) return 0
  return Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86400000))
}

function initials(name: string | null | undefined) {
  return (name || 'VM').split(/[ @.]/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
}

function normalizeMozPhone(value: string) {
  const digits = value.replace(/\D/g, '')
  const number = digits.startsWith('00') ? digits.slice(2) : digits
  if (/^2588\d{8}$/.test(number)) return `+${number}`
  if (/^8\d{8}$/.test(number)) return `+258${number}`
  return null
}

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [page, setPage] = useState<Page>('overview')
  const [authLoading, setAuthLoading] = useState(Boolean(supabase))
  const [isPreview, setIsPreview] = useState(false)
  const [showSignup, setShowSignup] = useState(false)
  const [authError, setAuthError] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const [notice, setNotice] = useState('')
  const [phoneNumbers, setPhoneNumbers] = useState<string[]>([])
  const [numberInput, setNumberInput] = useState('')
  const [transactions, setTransactions] = useState<typeof demoTransactions>(demoTransactions)
  const [users, setUsers] = useState<UserRow[]>([])
  const [activityTarget, setActivityTarget] = useState<UserRow | null>(null)
  const [activityEntries, setActivityEntries] = useState<ActivityLog[]>([])
  const [adminSearch, setAdminSearch] = useState('')
  const [modal, setModal] = useState<'create-user' | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [balanceLoading, setBalanceLoading] = useState(false)
  const [balanceMb, setBalanceMb] = useState<number | null>(null)
  const [clock, setClock] = useState(0)
  const [ussdOpening, setUssdOpening] = useState(false)
  const [dataPlans, setDataPlans] = useState<DataPlan[]>([])
  const [planForm, setPlanForm] = useState({ dataMb: '', priceMt: '' })
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null)
  const [planBusy, setPlanBusy] = useState(false)
  const [formEmail, setFormEmail] = useState('')
  const [formPhone, setFormPhone] = useState('')
  const [formPassword, setFormPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  useEffect(() => {
    if (!supabase) {
      return
    }
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (active) setUser(data.session?.user ?? null)
    }).finally(() => {
      if (active) setAuthLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const firstTick = window.setTimeout(() => setClock(Date.now()), 0)
    const timer = window.setInterval(() => setClock(Date.now()), 60_000)
    return () => {
      window.clearTimeout(firstTick)
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!user || !supabase) {
      return
    }
    let active = true
    void supabase.from('profiles').select('*').eq('id', user.id).single().then(({ data, error }) => {
      if (!active) return
      if (error) {
        setNotice(`Couldn't load your account: ${error.message}`)
        return
      }
      setProfile(data as Profile)
      void supabase!.from('data_plans').select('*').eq('user_id', user.id).order('data_mb', { ascending: true }).then(({ data: plans, error: plansError }) => {
        if (!active) return
        if (plansError) setNotice(`Couldn't load your price table: ${plansError.message}`)
        else if (plans) setDataPlans(plans as DataPlan[])
      })
      void supabase!.from('linked_phone_numbers').select('phone_number').eq('user_id', user.id).then(({ data: numbers }) => {
        if (active && numbers) setPhoneNumbers(numbers.map((item) => item.phone_number))
      })
      void supabase!.from('transactions').select('id,description,phone_number,created_at,status,amount').eq('user_id', user.id).order('created_at', { ascending: false }).limit(10).then(({ data: rows }) => {
        if (active && rows?.length) {
          setTransactions(rows.map((row) => ({
            id: row.id.slice(0, 8).toUpperCase(),
            label: row.description,
            detail: row.phone_number || 'Vodacom Mozambique',
            date: new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.created_at)),
            amount: row.amount ? `${row.amount} MB` : '—',
            state: row.status,
          })))
        }
      })
    })
    return () => { active = false }
  }, [user, isPreview])

  useEffect(() => {
    if (profile?.role !== 'admin' || !supabase || isPreview) return
    void supabase.from('profiles').select('*').order('created_at', { ascending: false }).then(({ data, error }) => {
      if (error) setNotice(`Couldn't load users: ${error.message}`)
      else if (data) setUsers(data as UserRow[])
    })
  }, [profile?.role, isPreview])

  const daysLeft = profile?.expires_at ? Math.max(0, Math.ceil((new Date(profile.expires_at).getTime() - clock) / 86400000)) : 0
  const accessActive = Boolean(profile && !profile.blocked && daysLeft > 0)
  const expirySoon = accessActive && daysLeft <= 3
  const filteredUsers = useMemo(() => users.filter((item) => (item.phone_number || '').toLowerCase().includes(adminSearch.toLowerCase())), [users, adminSearch])

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthError('')
    if (!supabase) {
      setAuthError('Este APK ainda não está ligado ao Supabase. O registo e o início de sessão reais estão indisponíveis. Use a pré-visualização para explorar o app.')
      return
    }
    setActionBusy(true)
    try {
      if (showSignup) {
        const { error } = await supabase.auth.signUp({
          email: formEmail,
          password: formPassword,
          options: { data: { phone_number: formPhone.replace(/\s/g, '') } },
        })
        if (error) throw error
        setNotice('Account created. Check your email to confirm your address, then sign in.')
        setShowSignup(false)
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: formEmail, password: formPassword })
        if (error) throw error
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Authentication failed.')
    } finally {
      setActionBusy(false)
    }
  }

  async function signOut() {
    if (isPreview) {
      setIsPreview(false)
      setProfile(null)
      setUser(null)
      setDataPlans([])
      setPage('overview')
    } else if (supabase) {
      await supabase.auth.signOut()
      setProfile(null)
      setDataPlans([])
      setPage('overview')
    }
  }

  function startPreview(role: 'user' | 'admin' = 'user') {
    setIsPreview(true)
    setProfile(role === 'admin'
      ? { ...demoProfile, id: 'preview-admin', email: 'admin.preview@example.com', phone_number: '+258 84 000 0000', role: 'admin' }
      : demoProfile)
    setPhoneNumbers([demoProfile.phone_number!])
    setDataPlans([])
    setUsers(role === 'admin' ? [
      { ...demoProfile, id: 'preview-1', email: 'amina.matsinhe@example.com', phone_number: '+258 84 234 5678' },
      { ...demoProfile, id: 'preview-2', email: 'paulo.cossa@example.com', phone_number: '+258 86 345 6789', expires_at: new Date(Date.now() - 86400000).toISOString() },
      { ...demoProfile, id: 'preview-3', email: 'lina.macamo@example.com', phone_number: '+258 87 456 7890', blocked: true },
    ] : [])
    setPage(role === 'admin' ? 'admin' : 'overview')
    setNotice('')
  }

  async function addPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!accessActive) return setNotice('Access is expired or blocked. Contact an administrator to restore access.')
    if (isPreview) {
      setPhoneNumbers((items) => [...items, numberInput])
      setNumberInput('')
      setNotice('Demo number added in this preview session only.')
      return
    }
    if (!supabase) return
    const { error } = await supabase.rpc('add_my_phone_number', { p_phone_number: numberInput.replace(/\s/g, '') })
    if (error) setNotice(error.message)
    else {
      setPhoneNumbers((items) => [...items, numberInput.replace(/\s/g, '')])
      setNumberInput('')
      setNotice('Vodacom number linked.')
    }
  }

  async function saveDataPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!accessActive) {
      setNotice('Active account access is required to manage your price table.')
      return
    }
    const dataMb = Number(planForm.dataMb)
    const priceMt = Number(planForm.priceMt)
    if (!Number.isSafeInteger(dataMb) || dataMb <= 0 || !Number.isFinite(priceMt) || priceMt < 0 || !planForm.priceMt.trim()) {
      setNotice('Enter a positive whole-number data size and a valid price in meticais.')
      return
    }
    setPlanBusy(true)
    try {
      if (isPreview) {
        const id = editingPlanId || `preview-plan-${Date.now()}`
        setDataPlans((plans) => editingPlanId
          ? plans.map((plan) => plan.id === editingPlanId ? { ...plan, data_mb: dataMb, price_mt: priceMt } : plan)
          : [...plans, { id, user_id: 'preview-account', data_mb: dataMb, price_mt: priceMt, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }].sort((a, b) => a.data_mb - b.data_mb))
        setNotice('Price saved in this preview only.')
      } else if (supabase && user) {
        const request = editingPlanId
          ? supabase.from('data_plans').update({ data_mb: dataMb, price_mt: priceMt }).eq('id', editingPlanId).eq('user_id', user.id)
          : supabase.from('data_plans').insert({ user_id: user.id, data_mb: dataMb, price_mt: priceMt })
        const { data, error } = await request.select('*').single()
        if (error) throw error
        setDataPlans((plans) => editingPlanId
          ? plans.map((plan) => plan.id === editingPlanId ? data as DataPlan : plan)
          : [...plans, data as DataPlan].sort((a, b) => a.data_mb - b.data_mb))
        setNotice(editingPlanId ? 'Price updated.' : 'Price added to your table.')
      }
      setPlanForm({ dataMb: '', priceMt: '' })
      setEditingPlanId(null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save this price.')
    } finally {
      setPlanBusy(false)
    }
  }

  function editDataPlan(plan: DataPlan) {
    setEditingPlanId(plan.id)
    setPlanForm({ dataMb: String(plan.data_mb), priceMt: String(plan.price_mt) })
  }

  async function deleteDataPlan(plan: DataPlan) {
    if (!accessActive) {
      setNotice('Active account access is required to manage your price table.')
      return
    }
    if (!window.confirm(`Remove ${plan.data_mb} MB from your price table?`)) return
    if (isPreview) {
      setDataPlans((plans) => plans.filter((item) => item.id !== plan.id))
      setNotice('Price removed from this preview.')
      return
    }
    if (!supabase || !user) return
    const { error } = await supabase.from('data_plans').delete().eq('id', plan.id).eq('user_id', user.id)
    if (error) {
      setNotice(`Could not remove price: ${error.message}`)
      return
    }
    setDataPlans((plans) => plans.filter((item) => item.id !== plan.id))
    if (editingPlanId === plan.id) {
      setEditingPlanId(null)
      setPlanForm({ dataMb: '', priceMt: '' })
    }
    setNotice('Price removed from your table.')
  }

  async function openUssdMenu(recipient: string, dataMb: number) {
    if (!accessActive || !profile?.can_transfer) {
      setNotice('This account is not permitted to open data transfers. Contact an administrator.')
      return
    }
    setUssdOpening(true)
    try {
      const dialUri = 'tel:*162%23'
      if (Capacitor.isNativePlatform()) {
        await AppLauncher.openUrl({ url: dialUri })
      } else if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
        window.location.assign(dialUri)
      } else {
        throw new Error('Open this page in the Android app or a phone browser to launch *162#.')
      }
      setNotice(`Marcador aberto. No menu *162#, escolha a opção 7, selecione ${dataMb} MB, introduza ${recipient} e confirme com a Vodacom.`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open the phone dialer.')
    } finally {
      setUssdOpening(false)
    }
  }

  async function refreshBalance() {
    if (!accessActive) {
      setNotice('Active account access is required to check a balance.')
      return
    }
    if (isPreview || !supabase) {
      setNotice('DEMO MODE: live data balance is unavailable because no authorized Vodacom integration is connected.')
      return
    }
    if (!profile?.phone_number) {
      setNotice('Link a primary Vodacom number before checking its balance.')
      return
    }
    setBalanceLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vodacom-balance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ phone_number: profile.phone_number.replace(/\s/g, '') }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Live balance is unavailable.')
      if (!Number.isSafeInteger(result.balance_mb) || result.balance_mb < 0) throw new Error('Vodacom integration returned an invalid balance.')
      setBalanceMb(result.balance_mb)
      setNotice('Live balance updated.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Live balance is unavailable.')
    } finally {
      setBalanceLoading(false)
    }
  }

  async function adminAction(action: string, payload: Record<string, unknown> = {}): Promise<string | null> {
    if (isPreview) {
      const message = 'Demo admin controls are preview-only and do not change any accounts.'
      setNotice(message)
      return message
    }
    if (!supabase) {
      const message = 'Supabase is not configured.'
      setNotice(message)
      return message
    }
    setActionBusy(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ action, ...payload }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Admin action failed.')
      setUsers(result.users ?? users)
      setNotice(result.message || 'Account updated.')
      if (result.users) setUsers(result.users)
      return null
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Admin action failed.'
      setNotice(message)
      return message
    } finally {
      setActionBusy(false)
    }
  }

  async function openUserActivity(target: UserRow) {
    setActivityTarget(target)
    setActivityEntries([])
    if (isPreview) {
      setActivityEntries([
        { id: 'preview-log-1', action: 'access_granted', details: { days: 30 }, created_at: new Date().toISOString(), actor_id: 'preview-admin' },
        { id: 'preview-log-2', action: 'phone_number_added', details: { phone_number: target.phone_number || '—' }, created_at: new Date(Date.now() - 86400000).toISOString(), actor_id: target.id },
      ])
      return
    }
    if (!supabase) return
    const { data, error } = await supabase.from('activity_logs').select('*').eq('subject_user_id', target.id).order('created_at', { ascending: false }).limit(20)
    if (error) {
      setActivityTarget(null)
      setNotice(`Couldn't load user activity: ${error.message}`)
      return
    }
    setActivityEntries((data ?? []) as ActivityLog[])
  }

  if (authLoading || ((user || isPreview) && clock === 0)) return <div className="loading-screen"><div className="brand-mark">V</div><span>Loading your workspace…</span></div>
  if (!user && !isPreview) {
    return (
      <div className="auth-page min-h-screen bg-white">
        <div className="auth-visual">
          <div className="auth-brand"><div className="brand-mark">V</div><span>vodamega<span className="brand-light"> manager</span></span></div>
          <div className="visual-copy">
            <div className="eyebrow"><span className="live-dot" /> MADE FOR MOZAMBIQUE</div>
            <h1>Your connections.<br />All in <span>one place.</span></h1>
            <p>A simpler way to manage your Vodacom numbers, data and account access.</p>
            <div className="visual-card">
              <div className="visual-card-top"><span>YOUR DIGITAL LIFE</span><ArrowUpRight size={17} /></div>
              <div className="signal-art"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
              <div className="visual-card-bottom"><span>Connected to what matters.</span><span className="card-wave">〰</span></div>
            </div>
          </div>
          <div className="auth-foot"><span>© 2026 VODAMEGA MANAGER</span><span>MOZAMBIQUE · MZ</span></div>
        </div>
        <main className="auth-main">
          <div className="auth-mobile-brand"><div className="brand-mark">V</div><span>vodamega manager</span></div>
          <form className="auth-form" onSubmit={handleAuth}>
            <div className="auth-heading">
              <div className="eyebrow muted-eyebrow">YOUR ACCOUNT, CONNECTED</div>
              <h2>{showSignup ? 'Create your account' : 'Welcome back'}</h2>
              <p>{showSignup ? 'Join VodaMega Manager to keep everything in sync.' : 'Sign in to pick up right where you left off.'}</p>
            </div>
            {notice && <div className="notice-banner auth-notice">{notice}<button className="icon-button" type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
            {showSignup && <label className="field-label">Vodacom phone number<input required value={formPhone} onChange={(e) => setFormPhone(e.target.value)} placeholder="+258 84 000 0000" autoComplete="tel" /></label>}
            <label className="field-label">Email address<input required type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
            <label className="field-label">Password<div className="password-wrap"><input required type={showPassword ? 'text' : 'password'} value={formPassword} onChange={(e) => setFormPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} autoComplete={showSignup ? 'new-password' : 'current-password'} /><button className="icon-button" type="button" aria-label="Toggle password visibility" onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            {authError && <p className="form-error">{authError}</p>}
            <button className="button button-primary auth-submit" disabled={actionBusy || !supabase} type="submit">{actionBusy ? 'Please wait…' : !supabase ? 'Conta indisponível' : showSignup ? 'Create account' : 'Sign in'}<ArrowUpRight size={16} /></button>
            <p className="auth-switch">{showSignup ? 'Already have an account?' : 'New to VodaMega?'} <button type="button" onClick={() => { setShowSignup((value) => !value); setAuthError('') }}>{showSignup ? 'Sign in' : 'Create account'}</button></p>
            {!isSupabaseConfigured && <div className="config-note"><Database size={16} /><span>MODO DE DEMONSTRAÇÃO · Este APK ainda não está ligado ao Supabase. Não é possível criar uma conta real nem iniciar sessão. Use a pré-visualização para explorar o app.</span></div>}
            <div className="auth-divider"><span>OR EXPLORE</span></div>
            <button className="button button-secondary preview-button" type="button" onClick={() => startPreview('user')}>Preview dashboard <ArrowUpRight size={15} /></button>
            <button className="admin-preview-link" type="button" onClick={() => startPreview('admin')}>Preview admin workspace <ShieldCheck size={14} /></button>
          </form>
          <div className="auth-legal"><Shield size={14} /> Your account is protected with secure authentication.</div>
        </main>
      </div>
    )
  }

  const isAdmin = profile?.role === 'admin' && accessActive
  const visiblePage: Page = page === 'admin' && !isAdmin ? 'overview' : page
  const navItems: { key: Page; label: string; icon: typeof Home }[] = [
    { key: 'overview', label: 'Overview', icon: Home },
    { key: 'numbers', label: 'Phone numbers', icon: Smartphone },
    { key: 'transfer', label: 'Data transfer', icon: ArrowLeftRight },
    { key: 'transactions', label: 'Transactions', icon: History },
  ]

  return (
    <div className="app-shell min-h-screen bg-slate-50">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><div className="brand-mark">V</div><div>vodamega<span>MANAGER</span></div><button className="mobile-close icon-button" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={19} /></button></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map(({ key, label, icon: Icon }) => <button key={key} className={`nav-link ${visiblePage === key ? 'nav-active' : ''}`} onClick={() => { setPage(key); setMobileNav(false) }}><Icon size={18} /><span>{label}</span>{key === 'transfer' && <span className="nav-beta">NEW</span>}</button>)}
          {isAdmin && <><div className="workspace-label admin-nav-label">ADMINISTRATION</div><button className={`nav-link ${visiblePage === 'admin' ? 'nav-active' : ''}`} onClick={() => { setPage('admin'); setMobileNav(false) }}><Users size={18} /><span>User management</span></button></>}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-help"><div className="help-icon"><CircleHelp size={17} /></div><div><strong>Need a hand?</strong><span>We're here for you.</span></div><ExternalLink size={14} /></div>
        <button className={`nav-link sidebar-settings ${visiblePage === 'settings' ? 'nav-active' : ''}`} onClick={() => setPage('settings')}><Settings size={18} /><span>Settings</span></button>
        <div className="sidebar-account"><div className="avatar">{initials(profile?.email)}</div><div className="account-name"><strong>{profile?.email?.split('@')[0] || 'My account'}</strong><span>{isAdmin ? 'Administrator' : 'Personal account'}</span></div><button className="icon-button" onClick={signOut} aria-label="Sign out"><LogOut size={16} /></button></div>
      </aside>
      {mobileNav && <button className="nav-backdrop" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
      <main className="main-content">
        <header className="topbar">
          <button className="mobile-menu icon-button" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{visiblePage === 'admin' ? 'User management' : navItems.find((item) => item.key === visiblePage)?.label || 'Settings'}</strong></div>
          <div className="topbar-actions"><div className="environment-badge"><span />{isPreview ? 'PREVIEW' : isSupabaseConfigured ? 'DEMO MODE' : 'DEMO MODE'}</div><button className="notification-button icon-button" aria-label="Notifications" onClick={() => setNotice(expirySoon ? `Your access expires in ${daysLeft} days. Contact an administrator to extend it.` : 'You’re all caught up.')}><Bell size={18} />{expirySoon && <i />}</button><div className="topbar-divider" /><div className="topbar-user">{initials(profile?.email)}<ChevronDown size={14} /></div></div>
        </header>
        <div className="content-wrap">
          {isPreview && <div className="demo-banner"><span><Zap size={15} /> PREVIEW SESSION</span><p>Sample account data only. USSD opens your phone; any real transfer requires your confirmation with the operator.</p><button onClick={signOut}>Exit preview</button></div>}
          {!isPreview && <div className="demo-banner slim"><span><Zap size={15} /> DEMO MODE</span><p>Live balance is unavailable. USSD transfer is handled by the operator and requires your confirmation.</p></div>}
          {notice && <div className="notice-banner"><span>{notice}</span><button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={16} /></button></div>}
          {expirySoon && <div className="expiry-alert"><Clock3 size={17} /><span><strong>Your access expires soon.</strong> You have {daysLeft} {daysLeft === 1 ? 'day' : 'days'} remaining. Contact your administrator to extend access.</span><button onClick={() => setPage('settings')}>View access <ArrowUpRight size={14} /></button></div>}
          {profile?.blocked && <div className="expiry-alert blocked-alert"><Shield size={17} /><span><strong>Account access is suspended.</strong> Contact your administrator for assistance.</span></div>}

          {visiblePage === 'overview' && <Overview profile={profile} active={accessActive} daysLeft={daysLeft} numbers={phoneNumbers} transactions={transactions} balanceMb={balanceMb} balanceLoading={balanceLoading} refreshBalance={refreshBalance} setPage={setPage} />}
          {visiblePage === 'numbers' && <NumbersPage numbers={phoneNumbers} active={accessActive} value={numberInput} setValue={setNumberInput} onAdd={addPhone} />}
          {visiblePage === 'transfer' && <TransferPage active={accessActive} permitted={Boolean(profile?.can_transfer)} opening={ussdOpening} onOpen={openUssdMenu} plans={dataPlans} planForm={planForm} setPlanForm={setPlanForm} editingPlanId={editingPlanId} busy={planBusy} onSave={saveDataPlan} onEdit={editDataPlan} onDelete={deleteDataPlan} onCancelEdit={() => { setEditingPlanId(null); setPlanForm({ dataMb: '', priceMt: '' }) }} />}
          {visiblePage === 'transactions' && <TransactionsPage transactions={transactions} />}
          {visiblePage === 'admin' && isAdmin && <AdminPage users={filteredUsers} query={adminSearch} setQuery={setAdminSearch} openCreate={() => setModal('create-user')} onAction={(action, payload) => { void adminAction(action, payload) }} onActivity={openUserActivity} busy={actionBusy} isPreview={isPreview} />}
          {visiblePage === 'settings' && <SettingsPage profile={profile} active={accessActive} daysLeft={daysLeft} onSignOut={signOut} />}
        </div>
        <footer className="app-footer"><span>VODAMEGA MANAGER <b>·</b> MOZAMBIQUE</span><span>SECURE ACCOUNT MANAGEMENT <ShieldCheck size={13} /></span></footer>
      </main>
      {modal === 'create-user' && <CreateUserModal close={() => setModal(null)} busy={actionBusy} onCreate={async (payload) => { const error = await adminAction('create', payload); if (error) throw new Error(error); setModal(null) }} />}
      {activityTarget && <UserActivityModal user={activityTarget} entries={activityEntries} close={() => setActivityTarget(null)} />}
    </div>
  )
}

function Overview({ profile, active, daysLeft, numbers, transactions, balanceMb, balanceLoading, refreshBalance, setPage }: { profile: Profile | null; active: boolean; daysLeft: number; numbers: string[]; transactions: typeof demoTransactions; balanceMb: number | null; balanceLoading: boolean; refreshBalance: () => void; setPage: (page: Page) => void }) {
  return <section className="page-section">
    <div className="page-heading"><div><div className="eyebrow muted-eyebrow">YOUR DIGITAL LIFE, SIMPLIFIED</div><h1>Good day, {profile?.email?.split('@')[0] || 'there'} <span className="wave">✦</span></h1><p>Here's what's happening with your account today.</p></div><button className="button button-primary" onClick={() => setPage('transfer')}><ArrowLeftRight size={16} /> Transfer data</button></div>
    <div className="account-strip"><div className="strip-icon"><Smartphone size={19} /></div><div><span>PRIMARY VODACOM NUMBER</span><strong>{profile?.phone_number || 'No number linked'}</strong></div><span className={`status-pill ${active ? 'status-active' : 'status-expired'}`}><i />{active ? 'ACCESS ACTIVE' : 'ACCESS EXPIRED'}</span><button onClick={() => setPage('numbers')}>Manage numbers <ArrowUpRight size={14} /></button></div>
    <div className="metric-grid">
      <div className="metric-card balance-card"><div className="metric-head"><span>DATA BALANCE</span><div className="metric-icon red-icon"><Database size={17} /></div></div><div className="metric-value balance-unavailable">{balanceMb === null ? '—' : (balanceMb / 1024).toFixed(2)} <span>GB</span></div><div className="metric-foot"><span className={balanceMb === null ? 'neutral-dot' : 'green-dot'} />{balanceMb === null ? 'Live balance unavailable in demo mode' : 'Balance confirmed by provider'}</div><button className="metric-action" disabled={balanceLoading} onClick={refreshBalance}>{balanceLoading ? 'Checking balance…' : 'Check live balance'} <ArrowUpRight size={14} /></button></div>
      <div className="metric-card"><div className="metric-head"><span>ACCOUNT ACCESS</span><div className="metric-icon green-icon"><ShieldCheck size={17} /></div></div><div className="metric-value">{active ? 'Active' : 'Inactive'}</div><div className="metric-foot"><span className={active ? 'green-dot' : 'red-dot'} />{active ? `Access ends ${formatDate(profile?.expires_at ?? null)}` : 'Renewal required'}</div><div className="metric-line"><div className="metric-line-fill" style={{ width: `${active ? Math.max(8, Math.min(100, daysLeft / 30 * 100)) : 3}%` }} /></div></div>
      <div className="metric-card"><div className="metric-head"><span>LINKED NUMBERS</span><div className="metric-icon dark-icon"><Smartphone size={17} /></div></div><div className="metric-value">{numbers.length.toString().padStart(2, '0')} <span>numbers</span></div><div className="metric-foot"><span className="green-dot" />Vodacom Mozambique</div><button className="metric-action" onClick={() => setPage('numbers')}>View numbers <ArrowUpRight size={14} /></button></div>
    </div>
    <div className="dashboard-grid">
      <div className="panel recent-panel"><div className="panel-heading"><div><h2>Recent activity</h2><p>Your latest account activity</p></div><button className="text-button" onClick={() => setPage('transactions')}>View all <ArrowUpRight size={14} /></button></div>
        <div className="activity-list">{transactions.slice(0, 3).map((tx, index) => <div className="activity-row" key={tx.id}><div className={`activity-icon ${index === 1 ? 'received-icon' : ''}`}>{index === 1 ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</div><div className="activity-info"><strong>{tx.label}</strong><span>{tx.detail}</span></div><div className="activity-date">{tx.date}</div><div className="activity-amount">{tx.amount}<small>{tx.state}</small></div></div>)}</div>
        <div className="activity-demo-note"><Zap size={13} /> Sample activity shown for interface preview. Live transactions require an authorized Vodacom integration.</div>
      </div>
      <div className="panel access-panel"><div className="panel-heading"><div><h2>Access overview</h2><p>Your account subscription</p></div><div className="access-shield"><Fingerprint size={19} /></div></div>
        <div className="countdown-wrap"><div className="countdown-number">{daysLeft.toString().padStart(2, '0')}<span>days</span></div><div className="countdown-label"><span>TIME REMAINING</span><strong>{active ? 'Your account is active' : 'Access has expired'}</strong></div></div>
        <div className="access-details"><div><span>Access until</span><strong>{formatDate(profile?.expires_at ?? null)}</strong></div><div><span>Account status</span><strong className={active ? 'text-green' : 'text-red'}><i />{active ? 'Active' : 'Expired'}</strong></div></div>
        <div className="access-security"><ShieldCheck size={15} /><span>Access permissions managed securely</span></div>
      </div>
    </div>
    <div className="quick-actions"><div><div className="quick-icon"><Wallet size={19} /></div><div><strong>Move data with ease</strong><span>Send available data to another Vodacom number.</span></div></div><button className="button button-outline" onClick={() => setPage('transfer')}>Start a transfer <ArrowUpRight size={15} /></button></div>
  </section>
}

function NumbersPage({ numbers, active, value, setValue, onAdd }: { numbers: string[]; active: boolean; value: string; setValue: (value: string) => void; onAdd: (event: FormEvent<HTMLFormElement>) => void }) {
  return <section className="page-section"><div className="page-heading"><div><div className="eyebrow muted-eyebrow">CONNECTED DEVICES</div><h1>Phone numbers</h1><p>Manage the Vodacom numbers connected to your account.</p></div><div className="count-chip"><Smartphone size={15} />{numbers.length} linked</div></div>
    <div className="panel numbers-panel"><div className="panel-heading"><div><h2>Your linked numbers</h2><p>Only numbers you own or are authorized to manage.</p></div><span className="small-status"><i />{active ? 'ACCOUNT ACTIVE' : 'ACCESS REQUIRED'}</span></div>
      {numbers.length ? <div className="number-list">{numbers.map((number, index) => <div className="number-row" key={`${number}-${index}`}><div className="number-device"><Smartphone size={20} /></div><div className="number-details"><strong>{number}</strong><span>{index === 0 ? 'Primary number' : 'Additional number'} · Vodacom MZ</span></div>{index === 0 && <span className="primary-tag">PRIMARY</span>}<button className="icon-button" aria-label={`More options for ${number}`}><MoreHorizontal size={19} /></button></div>)}</div> : <div className="empty-state"><Smartphone size={26} /><strong>No phone numbers linked yet</strong><span>Add your Vodacom number to get started.</span></div>}
      <form className="add-number-form" onSubmit={onAdd}><label className="field-label">Add a number<input required type="tel" value={value} onChange={(e) => setValue(e.target.value)} placeholder="+258 84 000 0000" pattern="\+?258[\s-]?(8[24-7])[\s-]?\d{3}[\s-]?\d{4}" title="Enter a Mozambique mobile number, e.g. +258 84 123 4567" /></label><button className="button button-primary" disabled={!active || !value.trim()}><Plus size={16} /> Link number</button></form>
      {!active && <div className="inline-hint"><Shield size={14} /> Active account access is required to manage phone numbers.</div>}
    </div>
    <div className="integration-note"><div><Globe2 size={18} /></div><div><strong>Vodacom Mozambique integration</strong><span>Number ownership and live balances require an authorized Vodacom service. This workspace is currently in DEMO MODE.</span></div><span className="demo-tag">NOT CONNECTED</span></div>
  </section>
}

function TransferPage({ active, permitted, opening, onOpen, plans, planForm, setPlanForm, editingPlanId, busy, onSave, onEdit, onDelete, onCancelEdit }: {
  active: boolean
  permitted: boolean
  opening: boolean
  onOpen: (recipient: string, dataMb: number) => void
  plans: DataPlan[]
  planForm: { dataMb: string; priceMt: string }
  setPlanForm: (value: { dataMb: string; priceMt: string }) => void
  editingPlanId: string | null
  busy: boolean
  onSave: (event: FormEvent<HTMLFormElement>) => void
  onEdit: (plan: DataPlan) => void
  onDelete: (plan: DataPlan) => void
  onCancelEdit: () => void
}) {
  const [recipientInput, setRecipientInput] = useState('')
  const [dataMbInput, setDataMbInput] = useState('')
  const [copyFeedback, setCopyFeedback] = useState('')
  const allowed = active && permitted
  const recipient = normalizeMozPhone(recipientInput)
  const dataMb = Number(dataMbInput)
  const selectedPlan = plans.find((plan) => plan.data_mb === dataMb)

  async function copyRecipientNumber() {
    if (!recipient) {
      setCopyFeedback('Introduza um número moçambicano válido primeiro.')
      return
    }
    if (!navigator.clipboard?.writeText) {
      setCopyFeedback(`Não foi possível copiar. O número é ${recipient}.`)
      return
    }
    try {
      await navigator.clipboard.writeText(recipient)
      setCopyFeedback('Número copiado. Cole-o quando o menu USSD pedir o destinatário.')
    } catch {
      setCopyFeedback(`Não foi possível copiar. O número é ${recipient}; introduza-o manualmente.`)
    }
  }

  return <section className="page-section"><div className="page-heading"><div><div className="eyebrow muted-eyebrow">PARTILHE A LIGAÇÃO</div><h1>Transferência de dados</h1><p>Prepare os dados aqui e conclua a operação no menu USSD da Vodacom.</p></div><span className="demo-tag"><i /> MODO DEMO</span></div>
    <div className="transfer-layout">
      <div className="panel transfer-form ussd-panel"><div className="panel-heading"><div><h2>Abrir serviços Vodacom</h2><p>A aplicação não envia a transferência automaticamente.</p></div><div className="transfer-form-icon"><Smartphone size={18} /></div></div>
        <div className="ussd-code">*162#</div>
        <div className="transfer-inputs">
          <div className="recipient-entry"><label className="field-label">Número que vai receber<input required type="tel" value={recipientInput} onChange={(event) => { setRecipientInput(event.target.value); setCopyFeedback('') }} placeholder="+258 84 000 0000" autoComplete="tel" /></label><button className="button button-outline copy-number-button" type="button" disabled={!recipient} onClick={() => void copyRecipientNumber()}>Copiar número</button></div>
          <label className="field-label">Quantidade de dados<div className="amount-input"><input required min="1" step="1" type="number" value={dataMbInput} onChange={(event) => setDataMbInput(event.target.value)} placeholder="Ex.: 500" /><span>MB</span></div></label>
        </div>
        {plans.length > 0 && <label className="field-label saved-plan-select">Escolher da minha tabela<select value={selectedPlan ? dataMbInput : ''} onChange={(event) => setDataMbInput(event.target.value)}><option value="">Selecionar pacote guardado</option>{plans.map((plan) => <option key={plan.id} value={plan.data_mb}>{plan.data_mb.toLocaleString()} MB · {plan.price_mt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT</option>)}</select></label>}
        {selectedPlan && <div className="selected-plan-note">Preço que registou: <strong>{selectedPlan.price_mt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT</strong></div>}
        {copyFeedback && <div className="recipient-copy-feedback" role="status">{copyFeedback}</div>}
        <ol className="ussd-steps"><li><span>1</span><div><strong>Abra o marcador e inicie a chamada</strong><small>Toque no botão abaixo; confirme a chamada no telemóvel.</small></div></li><li><span>2</span><div><strong>Escolha a opção 7 — Serviços</strong><small>Siga as instruções apresentadas pela Vodacom.</small></div></li><li><span>3</span><div><strong>Escolha {dataMb > 0 ? `${dataMb} MB` : 'a quantidade'}, introduza o destinatário e confirme</strong><small>Se copiou o número acima, cole-o quando o menu pedir.</small></div></li></ol>
        <button className="button button-primary transfer-submit" disabled={!allowed || opening || !recipient || !Number.isSafeInteger(dataMb) || dataMb <= 0} onClick={() => recipient && dataMb > 0 && onOpen(recipient, dataMb)}>{opening ? 'A abrir o marcador…' : 'Abrir marcador com *162#'}<ArrowUpRight size={15} /></button>
        {(!recipientInput.trim() || (recipientInput.trim() && !recipient)) && <div className="inline-hint"><Smartphone size={14} />Introduza um número moçambicano válido, por exemplo +258 84 123 4567.</div>}
        {!allowed && <div className="inline-hint"><Shield size={14} />{!active ? 'É necessária uma conta com acesso ativo.' : 'A permissão de transferência está desativada nesta conta.'}</div>}
        <div className="transfer-info"><CircleHelp size={15} /><span>O menu e as opções dependem da Vodacom. Esta aplicação não consegue avançar automaticamente no USSD nem confirmar a transferência.</span></div>
      </div>
      <aside className="transfer-aside"><div className="transfer-illustration"><div className="transfer-circle"><Smartphone size={30} /></div><div className="transfer-route"><span /><span /><span /><ArrowUpRight size={16} /></div><div className="transfer-circle destination"><Smartphone size={30} /></div></div><div className="aside-copy"><div className="eyebrow muted-eyebrow">IMPORTANTE</div><h3>Você confirma no telemóvel</h3><p>O app abre apenas o marcador. O número e a quantidade ficam visíveis nesta página para consultar durante os passos da Vodacom.</p><div className="demo-mode-block"><span><Zap size={14} /> MODO DEMO</span><strong>Nenhuma transferência é feita ou declarada como concluída.</strong></div></div></aside>
    </div>
    <div className="panel plans-panel"><div className="panel-heading"><div><h2>A minha tabela de dados e preços</h2><p>A sua lista pessoal dos megabytes e preços disponíveis.</p></div><span className="small-status"><Database size={13} /> PESSOAL</span></div>
      <form className="plan-form" onSubmit={onSave}>
        <label className="field-label">Quantidade de dados<div className="amount-input"><input required min="1" step="1" type="number" value={planForm.dataMb} onChange={(e) => setPlanForm({ ...planForm, dataMb: e.target.value })} placeholder="Ex.: 500" /><span>MB</span></div></label>
        <label className="field-label">O seu preço<div className="amount-input"><input required min="0" step="0.01" type="number" value={planForm.priceMt} onChange={(e) => setPlanForm({ ...planForm, priceMt: e.target.value })} placeholder="Ex.: 50" /><span>MT</span></div></label>
        <div className="plan-form-actions"><button className="button button-primary" disabled={!active || busy}>{busy ? 'A guardar…' : editingPlanId ? 'Guardar alterações' : 'Adicionar à tabela'}<Plus size={15} /></button>{editingPlanId && <button className="button button-outline" type="button" onClick={onCancelEdit}>Cancelar</button>}</div>
      </form>
      {plans.length ? <div className="plan-list">{plans.map((plan) => <div className="plan-row" key={plan.id}><div className="plan-data"><Database size={16} /><strong>{plan.data_mb.toLocaleString()} MB</strong></div><strong className="plan-price">{plan.price_mt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT</strong><div className="plan-actions"><button className="icon-button" aria-label={`Editar preço de ${plan.data_mb} MB`} onClick={() => onEdit(plan)}><Pencil size={15} /></button><button className="icon-button danger-icon" aria-label={`Remover preço de ${plan.data_mb} MB`} onClick={() => onDelete(plan)}><Trash2 size={15} /></button></div></div>)}</div> : <div className="empty-state plan-empty"><Database size={24} /><strong>A tabela está vazia</strong><span>Adicione os megabytes e preços disponíveis no seu próprio SIM.</span></div>}
      {!active && <div className="inline-hint"><Shield size={14} />É necessário ter acesso ativo para gerir a tabela de preços.</div>}
      <div className="activity-demo-note"><Zap size={13} /> Os preços são uma referência pessoal e não alteram o menu nem o saldo da Vodacom.</div>
    </div>
  </section>
}

function TransactionsPage({ transactions }: { transactions: typeof demoTransactions }) {
  return <section className="page-section"><div className="page-heading"><div><div className="eyebrow muted-eyebrow">YOUR ACCOUNT HISTORY</div><h1>Transactions</h1><p>Review activity connected to your account.</p></div><button className="button button-outline" onClick={() => window.print()}><Download size={15} /> Export list</button></div>
    <div className="panel transactions-panel"><div className="panel-heading"><div><h2>Recent transactions</h2><p>Latest activity from your account</p></div><button className="filter-button"><FileClock size={15} /> Last 30 days <ChevronDown size={14} /></button></div>
      <div className="table-scroll"><table><thead><tr><th>TRANSACTION</th><th>REFERENCE</th><th>DATE & TIME</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>{transactions.map((tx, index) => <tr key={tx.id}><td><div className="table-title"><div className={`activity-icon ${index === 1 ? 'received-icon' : ''}`}>{index === 1 ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}</div><div><strong>{tx.label}</strong><span>{tx.detail}</span></div></div></td><td className="ref-cell">{tx.id}</td><td>{tx.date}</td><td className={tx.amount.startsWith('+') ? 'text-green' : ''}>{tx.amount}</td><td><span className={`table-status ${tx.state === 'Completed' || tx.state === 'Received' ? 'status-complete' : ''}`}><i />{tx.state}</span></td></tr>)}</tbody></table></div>
      <div className="activity-demo-note"><Zap size={13} /> Demo entries are examples only. Actual Vodacom transactions appear when an authorized integration is enabled.</div>
    </div>
  </section>
}

function AdminPage({ users, query, setQuery, openCreate, onAction, onActivity, busy, isPreview }: { users: UserRow[]; query: string; setQuery: (value: string) => void; openCreate: () => void; onAction: (action: string, payload?: Record<string, unknown>) => void; onActivity: (user: UserRow) => void; busy: boolean; isPreview: boolean }) {
  return <section className="page-section"><div className="page-heading"><div><div className="eyebrow muted-eyebrow">ADMINISTRATION</div><h1>User management</h1><p>Manage account access, permissions and subscription periods.</p></div><button className="button button-primary" onClick={openCreate}><Plus size={16} /> Create user</button></div>
    <div className="admin-stat-grid"><div className="admin-stat"><span>REGISTERED USERS</span><strong>{users.length.toString().padStart(2, '0')}</strong><Users size={17} /></div><div className="admin-stat"><span>ACTIVE ACCESS</span><strong>{users.filter((item) => !item.blocked && daysRemaining(item.expires_at) > 0).length.toString().padStart(2, '0')}</strong><ShieldCheck size={17} /></div><div className="admin-stat"><span>NEEDS ATTENTION</span><strong>{users.filter((item) => item.blocked || daysRemaining(item.expires_at) === 0).length.toString().padStart(2, '0')}</strong><Activity size={17} /></div></div>
    <div className="panel admin-table-panel"><div className="admin-table-heading"><div><h2>All users <span>{users.length}</span></h2><p>Search by Vodacom phone number</p></div><label className="search-field"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search number…" /><kbd>⌘ K</kbd></label></div>
      <div className="table-scroll"><table className="admin-table"><thead><tr><th>USER</th><th>PHONE NUMBER</th><th>ACCESS UNTIL</th><th>PERMISSIONS</th><th>STATUS</th><th aria-label="Actions" /></tr></thead><tbody>{users.map((item) => { const active = !item.blocked && daysRemaining(item.expires_at) > 0; return <tr key={item.id}><td><div className="user-cell"><div className="avatar">{initials(item.email)}</div><div><strong>{item.email || 'Unknown user'}</strong><span>Joined {formatDate(item.created_at)}</span></div></div></td><td>{item.phone_number || '—'}</td><td>{formatDate(item.expires_at)}<span className="table-subtext">{daysRemaining(item.expires_at)} days left</span></td><td><label className="permission-toggle"><input type="checkbox" checked={item.can_transfer} disabled={busy || isPreview} onChange={(e) => onAction('permission', { user_id: item.id, can_transfer: e.target.checked })} /><span />Transfer</label></td><td><span className={`table-status ${active ? 'status-complete' : 'status-blocked'}`}><i />{item.blocked ? 'Blocked' : active ? 'Active' : 'Expired'}</span></td><td><div className="action-menu"><button title="View user activity" className="icon-button" onClick={() => onActivity(item)}><History size={15} /></button>{daysRemaining(item.expires_at) === 0 && <select aria-label={`Assign access for ${item.email}`} defaultValue="" disabled={busy || isPreview} onChange={(e) => { if (e.target.value) onAction('grant', { user_id: item.id, days: Number(e.target.value) }); e.target.value = '' }}><option value="">Grant access</option>{daysOptions.map((days) => <option key={days} value={days}>{days} days</option>)}</select>}<button title={item.blocked ? 'Unblock account' : 'Block account'} className={`icon-button ${item.blocked ? 'unblock-action' : ''}`} disabled={busy || isPreview} onClick={() => onAction('block', { user_id: item.id, blocked: !item.blocked })}>{item.blocked ? <ShieldCheck size={16} /> : <Shield size={16} />}</button><button title="Delete account" className="icon-button delete-action" disabled={busy || isPreview} onClick={() => { if (window.confirm(`Permanently delete ${item.email}?`)) onAction('delete', { user_id: item.id }) }}><X size={17} /></button></div></td></tr> })}</tbody></table></div>
      {!users.length && <div className="empty-state"><Users size={25} /><strong>No registered users yet</strong><span>Create your first user account to get started.</span></div>}
      <div className="admin-table-footer"><span>ACCESS OPTIONS: <b>1 · 7 · 15 · 30 · 60 · 90 · 365 DAYS</b></span><span><ShieldCheck size={13} /> SERVER-AUTHORIZED ACTIONS ONLY</span></div>
    </div>
    <div className="admin-note"><Shield size={16} /><div><strong>Protected administrator workspace</strong><span>Every action is verified by a secure Supabase Edge Function. Admin privileges and subscription dates cannot be changed from the browser.</span></div></div>
  </section>
}

function CreateUserModal({ close, busy, onCreate }: { close: () => void; busy: boolean; onCreate: (payload: Record<string, unknown>) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [days, setDays] = useState(30)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      await onCreate({ email, phone_number: phone.replace(/\s/g, ''), password, days })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create user.')
    }
  }
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}><form className="modal-card" onSubmit={submit}><div className="modal-head"><div><div className="eyebrow muted-eyebrow">ADMINISTRATION</div><h2>Create a user</h2></div><button className="icon-button" type="button" onClick={close} aria-label="Close"><X size={19} /></button></div><p className="modal-description">Create a secure login and assign initial access.</p><label className="field-label">Email address<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="user@example.com" /></label><label className="field-label">Vodacom number<input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+258 84 000 0000" /></label><label className="field-label">Temporary password<input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 8 characters" /></label><label className="field-label">Initial access period<select value={days} onChange={(e) => setDays(Number(e.target.value))}>{daysOptions.map((option) => <option key={option} value={option}>{option} days</option>)}</select></label>{error && <div className="form-error">{error}</div>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={close}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create user'}<Plus size={15} /></button></div></form></div>
}

function UserActivityModal({ user, entries, close }: { user: UserRow; entries: ActivityLog[]; close: () => void }) {
  const labels: Record<string, string> = {
    access_granted: 'Account access granted',
    account_blocked: 'Account blocked',
    account_unblocked: 'Account unblocked',
    transfer_permission_changed: 'Transfer permission changed',
    phone_number_added: 'Phone number linked',
    user_created: 'User account created',
  }
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}><section className="modal-card activity-modal"><div className="modal-head"><div><div className="eyebrow muted-eyebrow">ACCOUNT HISTORY</div><h2>User activity</h2></div><button className="icon-button" type="button" onClick={close} aria-label="Close"><X size={19} /></button></div><p className="modal-description">{user.email} · {user.phone_number || 'No number linked'}</p><div className="user-activity-list">{entries.map((entry) => <div className="user-activity-row" key={entry.id}><div className="activity-icon"><Activity size={15} /></div><div><strong>{labels[entry.action] || entry.action.replaceAll('_', ' ')}</strong><span>{new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.created_at))}</span></div><small>{entry.details.days ? `${entry.details.days} days` : entry.details.enabled === false ? 'Disabled' : ''}</small></div>)}</div>{!entries.length && <div className="empty-state"><Activity size={24} /><strong>No activity recorded</strong><span>Account actions and linked-number changes appear here.</span></div>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={close}>Close</button></div></section></div>
}

function SettingsPage({ profile, active, daysLeft, onSignOut }: { profile: Profile | null; active: boolean; daysLeft: number; onSignOut: () => void }) {
  return <section className="page-section"><div className="page-heading"><div><div className="eyebrow muted-eyebrow">YOUR PREFERENCES</div><h1>Account settings</h1><p>Review your profile and account access.</p></div></div><div className="settings-grid"><div className="panel settings-card"><div className="settings-title"><div className="settings-icon"><Fingerprint size={19} /></div><div><h2>Profile information</h2><p>Your account details</p></div></div><div className="settings-item"><span>Email address</span><strong>{profile?.email || '—'}</strong></div><div className="settings-item"><span>Primary number</span><strong>{profile?.phone_number || 'Not linked'}</strong></div><div className="settings-item"><span>Account role</span><strong>{profile?.role === 'admin' ? 'Administrator' : 'Standard user'}</strong></div></div><div className="panel settings-card"><div className="settings-title"><div className="settings-icon"><Clock3 size={19} /></div><div><h2>Access & security</h2><p>Subscription and access status</p></div></div><div className="settings-item"><span>Current status</span><strong className={active ? 'text-green' : 'text-red'}>{active ? 'Active' : 'Expired or blocked'}</strong></div><div className="settings-item"><span>Access until</span><strong>{formatDate(profile?.expires_at ?? null)}</strong></div><div className="settings-item"><span>Days remaining</span><strong>{daysLeft}</strong></div><button className="button button-outline settings-logout" onClick={onSignOut}><LogOut size={15} /> Sign out</button></div></div><div className="integration-note"><div><ShieldCheck size={18} /></div><div><strong>Access managed by your administrator</strong><span>Only an authorized administrator can extend or modify your subscription. Contact your account administrator for help.</span></div></div></section>
}

export default App
